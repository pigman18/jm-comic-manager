'use strict';

/**
 * 作品入库 Runner
 *
 * 一个任务由若干「块」组成，每块是一种抓取方式：
 *   search   关键字搜索   /search           有 total → 页码游标
 *   latest   最新发布     /latest           无 total → 时间水位线
 *   serial   每日连载     /serialization    固定集合 → 每轮重扫
 *   week     每周必看     /week/filter      期数游标 → 从最旧一期追到最新
 *   category 分类浏览     /categories/filter 有 total → 页码游标
 *
 * 设计要点：
 * - 入库只「发现并新增」：新书 INSERT，老书一行不动，绝不覆盖完整元数据；
 * - 每轮最多抓 page_limit 页，跑完歇 intervalSeconds 再从断点续；
 * - 块之间串行执行，不并发写库；
 * - 通过 WS type=ingest 广播快照，前端任务面板据此渲染。
 */

const DEFAULT_SETTINGS = {
    enabled: false,
    intervalSeconds: 20,
    idleCheckSeconds: 300,
};

const BLOCK_TYPES = new Set(['search', 'latest', 'serial', 'week', 'category']);
const PAGE_SIZE = 80;

function asInt(v, fallback, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.floor(n)));
}

function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
        enabled: !!src.enabled,
        intervalSeconds: asInt(src.intervalSeconds, DEFAULT_SETTINGS.intervalSeconds, 5, 3600),
        idleCheckSeconds: asInt(src.idleCheckSeconds, DEFAULT_SETTINGS.idleCheckSeconds, 30, 3600),
    };
}

function normalizeBlockParams(type, params) {
    const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    const t = String(type || '');
    if (t === 'search') {
        return {
            keyword: String(p.keyword || '').trim(),
            sort: ['mr', 'tf', 'mp', 'tr', 'mv'].includes(String(p.sort)) ? String(p.sort) : 'mr',
        };
    }
    if (t === 'latest') return {};
    if (t === 'serial') {
        const day = asInt(p.day, 1, 0, 7);
        return {day};
    }
    // 每周必看不用选期数：从最旧一期开始自动追，进度存 watermark_at
    if (t === 'week') return {};
    if (t === 'category') {
        return {
            category: String(p.category || '').trim(),
            sub: String(p.sub || '').trim(),
            time: ['a', 't', 'w', 'm'].includes(String(p.time)) ? String(p.time) : 'a',
            sort: ['mr', 'mv', 'mp', 'tr', 'md', 'tf'].includes(String(p.sort)) ? String(p.sort) : 'mv',
        };
    }
    return {};
}

function nowSec() {
    return Math.floor(Date.now() / 1000);
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function toMs(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 0;
    // 有的接口给秒、有的给毫秒；统一成秒
    return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

function createIngestRunner({config, store, crawler, sendMessage, rewriteComicMediaUrls}) {
    let timer = null;
    let busy = false;
    let stopped = false;
    let status = 'paused';
    let current = null;         // { block, page, totalPages, scanned, inserted, skipped, startedAt }
    let nextCheckAt = 0;
    let lastError = '';
    let runCount = 0;

    const emit = (payload) => {
        if (typeof sendMessage !== 'function') return;
        try { sendMessage(payload); } catch { /* WS 断开不影响任务 */ }
    };

    const getConfig = () => (typeof config.get === 'function' ? config.get() : config);
    const readSettings = () => normalizeSettings(getConfig()?.ingestTask);

    const blockLabel = (block) => {
        const p = block.params || {};
        switch (block.type) {
            case 'search': return `关键字「${p.keyword || '未填写'}」`;
            case 'latest': return '最新发布';
            case 'serial': {
                const days = ['已完结', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
                return `每日连载 · ${days[Number(p.day) || 0] || '周一'}`;
            }
            case 'week': return '每周必看 · 自动追到最新';
            case 'category': return `分类浏览 · ${p.category || '全部'}${p.sub ? '_' + p.sub : ''}`;
            default: return '未知块';
        }
    };

    const blockCursorText = (block) => {
        switch (block.type) {
            case 'search':
            case 'category':
                return `断点 页 ${Number(block.cursor_page) || 1}`;
            case 'latest':
                return block.watermark_at ? `水位 ${block.watermark_at}` : '首次抓取';
            case 'serial':
                return block.last_sweep_at ? '按集合重扫' : '首次抓取';
            case 'week': {
                // watermark_at = 已追到的期 id；cursor_page = 该期的显示期号
                if (!block.watermark_at) return '从最早一期开始';
                const issue = Number(block.cursor_page) > 0 ? Number(block.cursor_page) : Number(block.watermark_at);
                return block.last_sweep_at ? `已追到最新 · 第 ${issue} 期` : `第 ${issue} 期`;
            }
            default:
                return '';
        }
    };

    const toComic = (item) => {
        const id = Number(item?.id ?? item?.aid);
        if (!Number.isFinite(id) || id < 1) return null;
        return {
            id,
            name: String(item.name || item.title || ''),
            cover: String(item.image || item.cover || ''),
            author: Array.isArray(item.author) ? item.author : (item.author ? [String(item.author)] : []),
            update_at: toMs(item.update_at ?? item.addtime),
        };
    };

    // 单页请求给个硬上限：JM 主站偶发挂起（Cloudflare / 限流），
    // 不让它把一个块卡死（busy 一直占用、后续轮次全部跳过）。超了就当作这一页失败，写条 error 运行记录，断点让下一轮续翻。
    const requestTimeoutMs = Math.max(5000, Math.min(120000, Number(getConfig()?.timeout) || 30000));
    const withTimeout = (promise) => new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error(`请求超时（${Math.round(requestTimeoutMs / 1000)}s）`));
        }, requestTimeoutMs);
        promise.then((v) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(v);
        }, (e) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(e);
        });
    });

    /** 每块的列表抓取：返回 {items:[comic], totalPages, pageSize} */
    const fetchPage = async (block, page) => {
        const p = block.params || {};
        switch (block.type) {
            case 'search': {
                const r = await crawler.search.byKeyword(p.keyword, page, p.sort || 'mr');
                const total = Number(r?.total) || 0;
                return {
                    items: (r?.content || []).map(toComic).filter(Boolean),
                    totalPages: total ? Math.ceil(total / PAGE_SIZE) : 0,
                };
            }
            case 'latest': {
                const r = await crawler.rank.latest(page);
                const list = Array.isArray(r) ? r : [];
                return {items: list.map(toComic).filter(Boolean), totalPages: 0};
            }
            case 'serial': {
                const r = await crawler.rank.serialization(Number(p.day) || 0, page);
                const list = Array.isArray(r?.list) ? r.list : [];
                return {items: list.map(toComic).filter(Boolean), totalPages: 0};
            }
            case 'category': {
                const r = await crawler.rank.categoriesFilter(page, p.time || 'a', p.category || '', p.sort || 'mv', p.sub || '');
                const total = Number(r?.total) || 0;
                const content = r?.content || r?.list || [];
                return {
                    items: content.map(toComic).filter(Boolean),
                    totalPages: total ? Math.ceil(total / PAGE_SIZE) : 0,
                };
            }
            default:
                return {items: [], totalPages: 0};
        }
    };

    /** 每周必看：全部期（升序，最旧在前）。id 用于游标推进，issue 用于界面显示。 */
    const fetchWeekPeriods = async () => {
        const info = await crawler.rank.weekInfo();
        const cats = Array.isArray(info?.categories) ? info.categories : [];
        const byId = new Map();
        for (const c of cats) {
            const id = Number(c?.id);
            if (!Number.isFinite(id) || id <= 0 || byId.has(id)) continue;
            const issue = Number(c?.issue);
            byId.set(id, {id, issue: Number.isFinite(issue) && issue > 0 ? issue : 0});
        }
        return [...byId.values()].sort((a, b) => a.id - b.id);
    };

    /** 每周必看：抓某一期（一次返回整期榜单） */
    const fetchWeekPage = async (periodId) => {
        const r = await crawler.rank.weekly(periodId, null);
        const list = Array.isArray(r?.list) ? r.list : [];
        return {items: list.map(toComic).filter(Boolean), totalPages: 0};
    };

    /** 入库一批 items，返回 {inserted, skipped} */
    const ingestItems = async (items) => {
        if (!items || !items.length) return {inserted: 0, skipped: 0};
        try {
            return await store.comicIngest.insertBatchIfMissing(items);
        } catch {
            return {inserted: 0, skipped: items.length};
        }
    };

    const serializeCurrent = () => {
        if (!current) return null;
        const b = current.block;
        return {
            blockId: Number(b.id),
            type: b.type,
            label: blockLabel(b),
            page: current.page,
            totalPages: current.totalPages || 0,
            scanned: current.scanned,
            inserted: current.inserted,
            skipped: current.skipped,
            startedAt: current.startedAt,
        };
    };

    const buildSnapshot = async ({includeRuns = false} = {}) => {
        const settings = readSettings();
        let blocks = [];
        let runs = [];
        try {
            blocks = await store.comicIngest.listBlocks();
            if (includeRuns) runs = await store.comicIngest.listRuns(20);
        } catch (e) {
            lastError = String(e?.message || e);
        }
        const enabled = blocks.filter((b) => b.enabled);
        const snapshot = {
            settings,
            status,
            current: serializeCurrent(),
            blocks: blocks.map((b) => ({
                id: Number(b.id),
                type: b.type,
                label: blockLabel(b),
                params: b.params,
                enabled: !!b.enabled,
                pageLimit: Number(b.page_limit) || 2,
                enrich: !!b.enrich,
                cursor: blockCursorText(b),
                cursorPage: Number(b.cursor_page) || 1,
                watermarkAt: Number(b.watermark_at) || 0,
                totalFound: Number(b.total_found) || 0,
                totalInserted: Number(b.total_inserted) || 0,
                lastRunAt: Number(b.last_run_at) || 0,
                lastError: String(b.last_error || ''),
            })),
            counts: {
                blocks: blocks.length,
                enabledBlocks: enabled.length,
                totalInserted: blocks.reduce((s, b) => s + (Number(b.total_inserted) || 0), 0),
            },
            nextCheckAt,
            lastError,
            updatedAt: nowSec(),
        };
        if (includeRuns) snapshot.runs = runs.map(mapRun);
        return snapshot;
    };

    const mapRun = (row) => ({
        id: Number(row.id),
        blockId: Number(row.block_id),
        blockType: String(row.block_type || ''),
        startedAt: Number(row.started_at) || 0,
        finishedAt: Number(row.finished_at) || 0,
        pages: Number(row.pages) || 0,
        scanned: Number(row.scanned) || 0,
        inserted: Number(row.inserted) || 0,
        skipped: Number(row.skipped) || 0,
        failed: Number(row.failed) || 0,
        outcome: String(row.outcome || ''),
        message: String(row.message || ''),
        cursorAfter: String(row.cursor_after || ''),
    });

    const broadcast = async ({includeRuns = false} = {}) => {
        try {
            const snapshot = await buildSnapshot({includeRuns});
            emit({type: 'ingest', event: 'snapshot', snapshot});
        } catch (e) {
            console.error('[ingest] snapshot failed', e?.message || e);
        }
    };

    const schedule = (seconds) => {
        if (stopped) return;
        if (timer) clearTimeout(timer);
        const wait = Math.max(1, Number(seconds) || 1) * 1000;
        nextCheckAt = Math.floor((Date.now() + wait) / 1000);
        timer = setTimeout(() => {
            timer = null;
            tick().catch((e) => {
                lastError = String(e?.message || e);
                console.error('[ingest] tick failed', e);
                schedule(readSettings().intervalSeconds);
            });
        }, wait);
    };

    /**
     * 跑一个块的一轮：按类型决定抓几页、从哪开始。
     * 返回本轮统计，并已写回游标与运行记录。
     */
    const runBlock = async (block, {force = false} = {}) => {
        const settings = readSettings();
        const limit = Math.max(1, Number(block.page_limit) || 2);
        const startedAt = nowSec();
        const type = block.type;
        let scanned = 0;
        let inserted = 0;
        let skipped = 0;
        let failed = 0;
        let pagesDone = 0;
        let cursorAfter = '';

        // 每周必看：从最旧一期开始按 id 递增追；watermark_at 存已追到的期 id，
        // cursor_page 存该期的显示期号（issue），last_sweep_at 表示已经追到最新。
        let weekTargets = [];
        let weekLastId = 0;
        const weekCursor = Number(block.watermark_at) || 0;
        if (type === 'week') {
            try {
                const periods = await withTimeout(fetchWeekPeriods());
                weekLastId = periods.length ? periods[periods.length - 1].id : 0;
                weekTargets = periods.filter((p) => p.id > weekCursor).slice(0, limit);
            } catch (e) {
                failed += 1;
                lastError = String(e?.message || e);
            }
            // 已追到最新：只记一下状态，不写运行记录，避免每轮刷屏；等新一期出现再继续
            if (!failed && !weekTargets.length) {
                const caughtAt = nowSec();
                await store.comicIngest.saveCursor(block.id, {lastSweepAt: caughtAt, lastRunAt: caughtAt, lastError: ''});
                return {scanned: 0, inserted: 0, skipped: 0, failed: 0, outcome: 'empty'};
            }
        }

        // 决定本轮页码范围
        let pageStart = 1;
        let pageEnd = limit;
        if (type === 'search' || type === 'category') {
            pageStart = Math.max(1, Number(block.cursor_page) || 1);
            pageEnd = pageStart + limit - 1;
        } else if (type === 'serial') {
            pageStart = 1;
            pageEnd = limit;
        } else if (type === 'week') {
            pageStart = 1;
            pageEnd = weekTargets.length;
        }

        let maxUpdateAt = Number(block.watermark_at) || 0;
        // latest 的停止边界用「本轮开始前的水位」判断：首次抓取没有水位，
        // 应该抓满页数上限作为初始种子，而不是抓完第 1 页就停。
        const runWatermark = maxUpdateAt;
        let stopLatest = false;
        let totalPagesSeen = 0;
        let lastWeekPeriod = 0;
        let lastWeekIssue = 0;

        for (let page = pageStart; page <= pageEnd; page += 1) {
            if (!force && !readSettings().enabled) break;
            let result;
            try {
                if (type === 'week') {
                    result = await withTimeout(fetchWeekPage(weekTargets[page - 1].id));
                } else {
                    result = await withTimeout(fetchPage(block, page));
                }
            } catch (e) {
                failed += 1;
                lastError = String(e?.message || e);
                break;
            }
            const items = result.items || [];
            if (type === 'week') {
                lastWeekPeriod = weekTargets[page - 1].id;
                lastWeekIssue = weekTargets[page - 1].issue;
            }
            if (result.totalPages) totalPagesSeen = Math.max(totalPagesSeen, result.totalPages);

            // latest：遇到比本轮开始前水位更旧的条目就停止（说明已抓到上次的边界）
            let pageItems = items;
            if (type === 'latest' && runWatermark > 0) {
                pageItems = items.filter((it) => it.update_at >= runWatermark);
                if (pageItems.length < items.length) stopLatest = true;
            }

            current = {
                block, page,
                totalPages: type === 'week' ? weekTargets.length : (result.totalPages || 0),
                scanned, inserted, skipped, startedAt,
            };
            await broadcast();

            const r = await ingestItems(pageItems);
            inserted += r.inserted;
            skipped += r.skipped;
            scanned += pageItems.length;
            pagesDone += 1;

            if (type === 'latest') {
                for (const it of items) {
                    if (it.update_at > maxUpdateAt) maxUpdateAt = it.update_at;
                }
                if (stopLatest) break;
            }

            // week 一期为空也要继续追下一期；其他类型空页视为到底
            if (items.length === 0 && type !== 'week') break;

            // search/category：翻到底或超过总页数后，下一轮回到第 1 页重新扫
            if ((type === 'search' || type === 'category') && totalPagesSeen && page >= totalPagesSeen) {
                break;
            }
        }

        // 计算下一轮游标
        let nextCursorPage = Number(block.cursor_page) || 1;
        let nextWatermark = Number(block.watermark_at) || 0;
        let nextSweep = Number(block.last_sweep_at) || 0;
        const finishedAt = nowSec();

        if (type === 'search' || type === 'category') {
            const reachedEnd = totalPagesSeen > 0 && pageEnd >= totalPagesSeen;
            nextCursorPage = reachedEnd ? 1 : (pagesDone ? pageStart + pagesDone : pageStart);
            cursorAfter = `页 ${nextCursorPage}`;
        } else if (type === 'latest') {
            nextWatermark = maxUpdateAt;
            cursorAfter = nextWatermark ? `水位 ${nextWatermark}` : '';
        } else if (type === 'week') {
            nextWatermark = lastWeekPeriod || weekCursor;
            if (lastWeekIssue) nextCursorPage = lastWeekIssue;
            // 本轮追到了当前最新一期才标「已追到最新」，之后新一期出现会继续
            nextSweep = weekLastId && nextWatermark >= weekLastId ? finishedAt : 0;
            cursorAfter = nextWatermark ? `第 ${lastWeekIssue || Number(block.cursor_page) || nextWatermark} 期` : '';
        } else {
            nextSweep = finishedAt;
            cursorAfter = '集合重扫';
        }

        const outcome = failed > 0 ? 'error' : (inserted > 0 ? 'success' : 'empty');

        await store.comicIngest.saveCursor(block.id, {
            cursorPage: nextCursorPage,
            watermarkAt: nextWatermark,
            lastSweepAt: nextSweep,
            totalFound: (Number(block.total_found) || 0) + scanned,
            totalInserted: (Number(block.total_inserted) || 0) + inserted,
            lastRunAt: finishedAt,
            lastError: failed > 0 ? lastError : '',
        });
        await store.comicIngest.addRun({
            block_id: block.id,
            block_type: type,
            started_at: startedAt,
            finished_at: finishedAt,
            pages: pagesDone,
            scanned, inserted, skipped, failed,
            outcome,
            message: failed > 0 ? lastError : '',
            cursor_after: cursorAfter,
        });
        runCount += 1;
        if (runCount % 100 === 0) await store.comicIngest.pruneRuns(2000);

        return {scanned, inserted, skipped, failed, outcome};
    };

    const tick = async ({force = false} = {}) => {
        if (stopped) return;
        if (busy) return;
        const settings = readSettings();
        if (!settings.enabled && !force) {
            status = 'paused';
            nextCheckAt = 0;
            await broadcast();
            return;
        }

        busy = true;
        try {
            const blocks = (await store.comicIngest.listBlocks()).filter((b) => b.enabled);
            if (!blocks.length) {
                status = 'idle';
                lastError = '';
                schedule(settings.idleCheckSeconds);
                await broadcast({includeRuns: false});
                return;
            }

            status = 'running';
            for (const block of blocks) {
                if (!force && !readSettings().enabled) break;
                current = null;
                await runBlock(block, {force});
                if (!force && !readSettings().enabled) break;
                // 手动触发是「一次性跑完所有块」，不插入常规轮次之间的间隔
                if (!force) await delay(settings.intervalSeconds * 1000);
            }
            current = null;
            if (readSettings().enabled) {
                status = 'running';
                schedule(settings.intervalSeconds);
                await broadcast({includeRuns: true});
            } else {
                status = 'paused';
                nextCheckAt = 0;
                await broadcast();
            }
        } catch (e) {
            lastError = String(e?.message || e);
            status = 'cooling';
            schedule(readSettings().intervalSeconds);
            await broadcast();
        } finally {
            current = null;
            busy = false;
        }
    };

    const start = () => {
        stopped = false;
        if (!readSettings().enabled) status = 'paused';
        schedule(1);
    };

    const stop = () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        timer = null;
        nextCheckAt = 0;
    };

    const refresh = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        schedule(1);
    };

    const updateSettings = async (patch) => {
        const next = normalizeSettings({...readSettings(), ...(patch && typeof patch === 'object' ? patch : {})});
        config.setValue('ingestTask', next);
        if (!next.enabled) status = 'paused';
        refresh();
        await broadcast();
        return next;
    };

    const setEnabled = async (enabled) => updateSettings({enabled: !!enabled});

    const runNow = async () => {
        if (busy) return false;
        if (timer) { clearTimeout(timer); timer = null; }
        // 手动触发：后台跑一轮后立刻返回，避免 HTTP 请求等到整轮跑完
        // （即使任务开关是关的，手动点也应该真的跑，否则按钮看起来没反应）
        tick({force: true}).catch((e) => {
            lastError = String(e?.message || e);
            console.error('[ingest] manual tick failed', e);
        });
        return true;
    };

    // ── 块的增删改 ────────────────────────────────────────────────
    const listBlocks = async () => {
        const rows = await store.comicIngest.listBlocks();
        return rows.map((b) => ({
            id: Number(b.id), type: b.type, params: b.params, enabled: !!b.enabled,
            pageLimit: Number(b.page_limit) || 2, enrich: !!b.enrich,
            label: blockLabel(b), cursor: blockCursorText(b),
        }));
    };

    const createBlock = async (input) => {
        const type = String(input?.type || '');
        if (!BLOCK_TYPES.has(type)) throw new Error(`未知块类型：${type}`);
        const params = normalizeBlockParams(type, input?.params);
        const block = await store.comicIngest.createBlock({
            type,
            params,
            enabled: input?.enabled !== false ? 1 : 0,
            pageLimit: asInt(input?.pageLimit, 2, 1, 50),
            enrich: input?.enrich ? 1 : 0,
        });
        await broadcast();
        return block;
    };

    const updateBlock = async (id, input) => {
        const existing = await store.comicIngest.getBlock(id);
        if (!existing) throw new Error('块不存在');
        const fields = {};
        if (input?.type && BLOCK_TYPES.has(String(input.type))) fields.type = String(input.type);
        if (input?.params) fields.params = normalizeBlockParams(fields.type || existing.type, input.params);
        if (typeof input?.enabled === 'boolean') fields.enabled = input.enabled ? 1 : 0;
        if (input?.pageLimit != null) fields.page_limit = asInt(input.pageLimit, existing.page_limit, 1, 50);
        if (input?.enrich != null) fields.enrich = input.enrich ? 1 : 0;
        if (input?.sortOrder != null) fields.sort_order = asInt(input.sortOrder, existing.sort_order, 0, 9999);
        await store.comicIngest.updateBlock(id, fields);
        await broadcast();
        return await store.comicIngest.getBlock(id);
    };

    const deleteBlock = async (id) => {
        await store.comicIngest.deleteBlock(id);
        await broadcast();
    };

    const snapshot = async (options = {}) => buildSnapshot({includeRuns: options.includeRuns !== false});

    return {
        start, stop, refresh, updateSettings, setEnabled, runNow,
        snapshot, readSettings, isBusy: () => busy, getStatus: () => status,
        listBlocks, createBlock, updateBlock, deleteBlock,
        // 测试用：同步跑一轮，便于断言游标推进
        _tick: (opts) => tick(opts),
    };}

module.exports = {
    createIngestRunner,
    normalizeSettings,
    normalizeBlockParams,
    DEFAULT_SETTINGS,
    BLOCK_TYPES,
};
