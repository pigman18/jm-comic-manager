'use strict';

/**
 * 单本作品简介刮削服务
 *
 * 详情页「立即刮削」和自动化任务共用这一份逻辑：
 * 按启用源顺序搜索 / 按品番直取，写 comic_description 与 comic_scrape_log，
 * 并通过 onEvent 发 scrape-progress（全局 WS 由调用方转发）。
 *
 * 自动化调用时传 skipChecked=true：已存 found / empty 的源不再请求，
 * 之前保存的 200 / 404 直接复用；error 仍保留在队列里，冷却后重试。
 */

const scraperRegistry = require('../scrapers');
const {prepareSearchTitle, matchTitle, normalizeTitle, betterCandidate} = require('../scrapers/normalize');

function authorList(comic) {
    const raw = comic?.author;
    if (Array.isArray(raw)) return raw.map((item) => String(item || '').trim()).filter(Boolean);
    if (typeof raw === 'string' && raw.trim()) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed.map((item) => String(item || '').trim()).filter(Boolean);
        } catch { /* 作者字段不是 JSON */ }
        return [raw.trim()];
    }
    return [];
}

const CODE_RE = /^d_\d+$/;

/**
 * 从完整检索词里取一个更短的兜底检索词：优先最长连续假名段，否则取前若干字符。
 * 站内搜索对过长/过精确的标题常常直接 0 结果，用短词再搜一次能救回一部分。
 */
function shortQueryOf(query) {
    const q = String(query || '').trim();
    if (!q) return '';
    const runs = q.match(/[぀-ゟ゠-ヿ]{4,}/g);
    if (runs && runs.length) {
        return runs.sort((a, b) => b.length - a.length)[0].slice(0, 12);
    }
    return q.replace(/\s+/g, '').slice(0, 8);
}

function createDescriptionScraper({config, store, log = () => {}}) {
    const readScraperConfig = () => {
        const raw = typeof config.get === 'function' ? config.get().scraperSources : config.scraperSources;
        return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    };

    const sourceLabel = (id) => {
        const s = scraperRegistry.listSources().find((x) => x.id === id);
        return s ? s.label : id;
    };

    /** 列表/日志里去掉括号里的站点别名，避免窄列被截断 */
    const shortSourceLabel = (id) => {
        const label = sourceLabel(id);
        const short = String(label).replace(/（[^）]*）/g, '').trim();
        return short || label;
    };

    /** 当前启用的简介源，顺序即详情 tab / 自动化源进度顺序 */
    const enabledSources = () => {
        const saved = readScraperConfig();
        return scraperRegistry.listSources().filter((s) => (saved[s.id] || {}).enabled !== false);
    };

    /** 详情接口用的源汇总：关闭的源不画 tab、也不显示记录 */
    const sourceSummary = () => {
        const list = scraperRegistry.listSources();
        const enabled = enabledSources();
        return {
            total: list.length,
            enabled: enabled.length,
            list: enabled.map((s) => ({
                id: s.id,
                label: shortSourceLabel(s.id),
                enabled: true,
            })),
        };
    };

    /** 已启用来源的已查数，避免关掉的源还算在 progress 里 */
    const checkedCount = (sources, checks) => {
        const ids = new Set((sources.list || []).map((s) => s.id));
        return (checks || []).filter((c) =>
            ids.has(c.source) && ['found', 'empty', 'error'].includes(String(c.checked_status || ''))
        ).length;
    };

    /** 当前启用源的 id 集合，供详情简介过滤 */
    const enabledIds = () => new Set(enabledSources().map((s) => s.id));

    const runForComic = async (comic, options = {}) => {
        const opts = typeof options === 'function' ? {onEvent: options} : (options || {});
        const notify = typeof opts.onEvent === 'function' ? opts.onEvent : () => {};
        const skipChecked = !!opts.skipChecked;

        const appConfig = typeof config.get === 'function' ? config.get() : config;
        scraperRegistry.setRuntimeProxy(appConfig?.proxy || '');

        const saved = readScraperConfig();
        const rawName = String(comic.name || '').trim();
        const authors = authorList(comic);
        const titleJa = prepareSearchTitle(rawName, authors);
        const matchLocal = (candidate) => matchTitle(rawName, candidate, authors);
        const logs = [];
        const codes = [];
        let existingChecks = [];
        const checkedOk = new Set();

        const rememberCode = (code) => {
            const c = String(code || '').trim();
            if (!CODE_RE.test(c) || codes.includes(c)) return;
            codes.push(c);
        };

        if (skipChecked) {
            try {
                existingChecks = await store.comicDescription.list(Number(comic.id));
            } catch (e) {
                log({level: 'warn', msg: `自动化读取已查状态失败: ${e.message || e}`});
            }
            for (const row of existingChecks) {
                // 只跳过已经「找到」的源；empty/404 的源本轮重跑(重搜)，给标题归一升级/源恢复留机会
                if (String(row.checked_status || '') === 'found') checkedOk.add(String(row.source));
                if (row.code) rememberCode(row.code);
            }
        }

        const findCandidate = async (sourceId) => {
            // 只搜抽出的作品名。短于 4 字的检索词会命中一大片无关结果。
            if (normalizeTitle(titleJa).length < 4) return {best: null, searched: 0, lastUrl: '', reason: 'short'};
            // 先按完整作品名搜；若站内返回 0 条（标题太长/太精确导致搜不出），再用短词兜底重搜一次。
            // 兜底查询仍走 matchLocal 严格验证，不会把不相干的书当成命中。
            const queries = [titleJa];
            const short = shortQueryOf(titleJa);
            if (short && short !== titleJa) queries.push(short);
            let searched = 0;
            let lastUrl = '';
            let best = null;
            for (const q of queries) {
                const r = await scraperRegistry.searchByTitle(sourceId, q);
                lastUrl = r?.url || lastUrl;
                const results = r?.results || [];
                searched += results.length;
                for (const cand of results) {
                    if (!cand || !cand.url) continue;
                    const m = matchLocal(cand.title || '');
                    if (!m || m.score < 0.88) continue;
                    const next = {score: m.score, title: cand.title || ''};
                    const current = best ? {score: best.score, title: best.cand.title || ''} : null;
                    if (betterCandidate(titleJa, current, next)) best = {...m, cand};
                }
                if (best) break;
                // 完整查询若已有结果（只是都没对上），短词兜底意义不大且增加误命中面，就此打住；
                // 只有完整查询「一条都没搜到」时才值得用短词再试。
                if (results.length > 0) break;
            }
            return {best, searched, lastUrl};
        };

        /**
         * 从一页解析结果里取出对得上当前作品的正文。
         * 有作品块时只认标题匹配的那一块，避免把同页另一部的简介写进来。
         */
        const takeSynopsis = (record, searchScore, searchMethod) => {
            const works = Array.isArray(record?.works) ? record.works : [];
            if (works.length) {
                let best = null;
                for (const work of works) {
                    const text = String(work?.synopsis || '').trim();
                    const m = matchLocal(work?.title || '');
                    if (m && m.score >= 0.88) rememberCode(work.code);
                    if (!text || !m || m.score < 0.88) continue;
                    if (!best || m.score > best.score) best = {work, m, text};
                }
                if (!best) return null;
                return {
                    synopsis: best.text,
                    code: best.work.code || record.code || '',
                    url: record.url || '',
                    lang: record.lang || 'ja',
                    quality: record.synopsisType || 'full',
                    score: best.m.score,
                    method: best.m.method,
                };
            }
            const synopsis = String(record?.synopsis || '').trim();
            if (!synopsis) return null;
            const pageMatch = matchLocal(record?.title || '');
            if (pageMatch && pageMatch.score >= 0.88) rememberCode(record.code);
            return {
                synopsis,
                code: record.code || '',
                url: record.url || '',
                lang: record.lang || 'ja',
                quality: record.synopsisType || 'full',
                score: pageMatch?.score || searchScore,
                method: pageMatch?.method || searchMethod || '',
            };
        };

        // 顺序跟详情 tab 一致：先 hitomi，再わくてか，再ツマグイ。品番在开跑前由映射源备好。
        const queue = enabledSources().map((source) => {
            const search = source.capabilities?.search;
            const canSearch = (search === 'title' || search === 'circle')
                && typeof scraperRegistry.getSource(source.id).searchByTitle === 'function';
            if (canSearch) return {source, mode: 'search'};
            if (source.capabilities?.byCode && typeof scraperRegistry.getSource(source.id).byCode === 'function') {
                return {source, mode: 'code'};
            }
            return null;
        }).filter(Boolean).filter((item) => !checkedOk.has(item.source.id));
        const total = queue.length;

        const pushLog = async (source, index, started, status, msg, extra = {}) => {
            const row = {
                comic_id: Number(comic.id),
                source: source.id,
                status,
                message: msg,
                code: extra.code || '',
                url: extra.url || '',
                detail: extra.detail || '',
                started_at: started,
                finished_at: Math.floor(Date.now() / 1000),
            };
            await store.comicScrapeLog.add(row);
            const logRow = {...row, source_name: shortSourceLabel(source.id)};
            logs.push(logRow);
            notify({
                type: 'scrape-progress',
                comicId: Number(comic.id),
                phase: 'done',
                source: source.id,
                sourceName: logRow.source_name,
                index,
                total,
                log: logRow,
                // 带上本轮已完成的全部记录。页面用这一份覆盖，不靠逐条追加，避免前一条被后一条冲掉
                logs: logs.slice(),
            });
        };

        const scrapeSearch = async (source, index) => {
            const started = Math.floor(Date.now() / 1000);
            try {
                const {best, searched, lastUrl, reason} = await findCandidate(source.id);
                if (best?.cand?.code) rememberCode(best.cand.code);
                if (!best) {
                    const emptyMsg = reason === 'short'
                        ? '标题太短，未检索'
                        : (searched ? `站内搜索 ${searched} 条，没有匹配的标题` : '站内搜索没有结果');
                    await store.comicDescription.markChecked(comic.id, source.id, 'empty', emptyMsg);
                    return await pushLog(source, index, started, 'empty', emptyMsg, {url: lastUrl});
                }
                const record = await scraperRegistry.scrapeUrl(source.id, best.cand.url);
                const taken = takeSynopsis(record, best.score, best.method);
                if (!taken) {
                    await store.comicDescription.markChecked(comic.id, source.id, 'empty', '页面没有简介正文');
                    return await pushLog(source, index, started, 'empty', '页面没有可用的简介',
                        {code: record?.code, url: record?.url || best.cand.url});
                }
                rememberCode(taken.code);
                await store.comicDescription.upsert({
                    comic_id: Number(comic.id),
                    source: source.id,
                    source_name: shortSourceLabel(source.id),
                    code: taken.code || '',
                    url: taken.url || best.cand.url,
                    content: taken.synopsis,
                    lang: taken.lang || 'ja',
                    quality: taken.quality || 'full',
                    fetched_at: Math.floor(Date.now() / 1000),
                    checked_status: 'found',
                    checked_message: `匹配 ${taken.score}（${taken.method}）`,
                });
                return await pushLog(source, index, started, 'success',
                    `匹配 ${taken.score}，写入 ${taken.synopsis.length} 字`,
                    {code: taken.code, url: taken.url});
            } catch (e) {
                await store.comicDescription.markChecked(comic.id, source.id, 'error', String(e?.message || e));
                return await pushLog(source, index, started, 'error', String(e?.message || e),
                    {detail: String(e?.stack || '').slice(0, 800)});
            }
        };

        const scrapeByKnownCode = async (source, index) => {
            const started = Math.floor(Date.now() / 1000);
            if (!codes.length) {
                await store.comicDescription.markChecked(comic.id, source.id, 'empty', '其他源没有给出品番');
                return await pushLog(source, index, started, 'empty', '其他源没有给出品番，未做站内搜索');
            }
            let lastError = null;
            let sawPage = false;
            for (const code of codes) {
                try {
                    const record = await scraperRegistry.scrapeByCode(source.id, code);
                    if (record) sawPage = true;
                    const taken = takeSynopsis(record);
                    if (!taken) continue;
                    const pageMatch = matchLocal(record?.title || '');
                    const blockMatched = !!taken.method && taken.score >= 0.88;
                    if (!blockMatched && (!pageMatch || pageMatch.score < 0.88)) continue;
                    await store.comicDescription.upsert({
                        comic_id: Number(comic.id),
                        source: source.id,
                        source_name: shortSourceLabel(source.id),
                        code: taken.code || code,
                        url: taken.url || record.url || '',
                        content: taken.synopsis,
                        lang: taken.lang || 'ja',
                        quality: taken.quality || 'full',
                        fetched_at: Math.floor(Date.now() / 1000),
                        checked_status: 'found',
                        checked_message: `品番 ${code}`,
                    });
                    return await pushLog(source, index, started, 'success',
                        `品番 ${code}，写入 ${taken.synopsis.length} 字`,
                        {code: taken.code || code, url: taken.url || record.url});
                } catch (e) {
                    lastError = e;
                }
            }
            if (!sawPage && lastError) {
                await store.comicDescription.markChecked(comic.id, source.id, 'error', String(lastError?.message || lastError));
                return await pushLog(source, index, started, 'error', String(lastError?.message || lastError),
                    {code: codes[0], detail: String(lastError?.stack || '').slice(0, 800)});
            }
            await store.comicDescription.markChecked(comic.id, source.id, 'empty', '品番页面和当前标题对不上');
            return await pushLog(source, index, started, 'empty', '品番页面和当前标题对不上', {code: codes[0]});
        };

        const resolveCodes = async () => {
            if (codes.length) return;
            // 多个映射源并行找品番：串行时每个源都要等上一个搜完+抓完，最坏时长是总和；
            // 并行后只取最慢的一个。任何一个源先拿到品番，后面的源就不再发请求。
            await Promise.allSettled(scraperRegistry.listResolvers().map(async (resolver) => {
                if (codes.length) return;
                try {
                    const {best} = await findCandidate(resolver.id);
                    if (!best) return;
                    if (best.cand.code) rememberCode(best.cand.code);
                    if (codes.length) return;
                    const record = await scraperRegistry.scrapeUrl(resolver.id, best.cand.url);
                    rememberCode(record?.code);
                    const works = Array.isArray(record?.works) ? record.works : [];
                    for (const work of works) {
                        const m = matchLocal(work?.title || '');
                        if (m && m.score >= 0.88) rememberCode(work.code);
                    }
                } catch {
                    // 映射源失败不影响后面的简介源
                }
            }));
        };

        if (!queue.length) {
            notify({
                type: 'scrape-progress',
                comicId: Number(comic.id),
                phase: 'finished',
                index: 0,
                total: 0,
                logs: [],
            });
            return logs;
        }

        // 各源并行刮削，最后整体等待。分两阶段是因为「按品番取」的源依赖搜索结果给出的品番：
        //   阶段一：所有「按标题搜」的源并发跑，顺带 rememberCode 收集品番；
        //   阶段二：所有「按品番取」的源并发跑（此时 codes 已由阶段一补全）。
        // 每个源开始/结束各自发一条 scrape-progress，页面按 source 更新对应行。
        const runSource = async (item, index) => {
            const {source, mode} = item;
            notify({
                type: 'scrape-progress',
                comicId: Number(comic.id),
                phase: 'start',
                source: source.id,
                sourceName: shortSourceLabel(source.id),
                index,
                total,
                mode,
                logs: logs.slice(),
            });
            const run = mode === 'code' ? scrapeByKnownCode : scrapeSearch;
            await run(source, index).catch(() => null);
        };

        const searchItems = queue
            .map((item, i) => ({item, index: i + 1}))
            .filter(({item}) => item.mode !== 'code');
        const codeItems = queue
            .map((item, i) => ({item, index: i + 1}))
            .filter(({item}) => item.mode === 'code');

        // 品番检索要几十秒。先把进度停在第一个按品番拉取的源上，避免页面停在 0/3、三行都写「等待」。
        // 品番解析与按标题搜索互不依赖，同时启动：串行会把两段时长相加，并行后只取更慢的一边。
        const codeAt = queue.findIndex((item) => item.mode === 'code');
        let resolvePromise = null;
        if (codeAt >= 0) {
            const resolving = queue[codeAt].source;
            notify({
                type: 'scrape-progress',
                comicId: Number(comic.id),
                phase: 'start',
                source: resolving.id,
                sourceName: shortSourceLabel(resolving.id),
                index: codeAt + 1,
                total,
                mode: 'resolve',
                logs: logs.slice(),
            });
            resolvePromise = resolveCodes();
        }

        await Promise.allSettled([
            ...searchItems.map(({item, index}) => runSource(item, index)),
            ...(resolvePromise ? [resolvePromise] : []),
        ]);
        await Promise.allSettled(codeItems.map(({item, index}) => runSource(item, index)));

        notify({
            type: 'scrape-progress',
            comicId: Number(comic.id),
            phase: 'finished',
            index: total,
            total,
            logs: logs.slice(),
        });
        return logs;
    };

    return {
        readScraperConfig,
        sourceLabel,
        shortSourceLabel,
        enabledSources,
        enabledIds,
        sourceSummary,
        checkedCount,
        runForComic,
    };
}

module.exports = {
    createDescriptionScraper,
};
