'use strict';

/**
 * 自动化任务 Runner
 *
 * 目前只有一个任务：作品简介刮削。
 * - 按设置里的排序取下一本「未刮全」的作品；
 * - 已完成（当前启用源都 found/empty）或冷却中的作品由 SQL 自动跳过；
 * - 每次处理一本，逐源调用 description-scraper，完成后写状态与运行记录；
 * - 通过全局 WS 的 type=automation 广播快照，逐源进度仍走 scrape-progress。
 */

const DEFAULT_SETTINGS = {
    enabled: false,
    sortBy: 'create_time',
    direction: 'asc',
    batchSize: 1,
    cooldownMinutes: 1,
    intervalSeconds: 20,
    idleCheckSeconds: 300,
};

const SORT_KEYS = new Set(['id', 'addtime', 'create_time', 'random']);
const STATUS_RANK = { running: 0, cooling: 1, idle: 2, paused: 3, blocked: 4 };

function asInt(v, fallback, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.floor(n)));
}

function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
        enabled: !!src.enabled,
        sortBy: SORT_KEYS.has(String(src.sortBy)) ? String(src.sortBy) : DEFAULT_SETTINGS.sortBy,
        direction: String(src.direction).toLowerCase() === 'desc' ? 'desc' : 'asc',
        batchSize: asInt(src.batchSize, DEFAULT_SETTINGS.batchSize, 1, 5),
        cooldownMinutes: [1, 5, 10].includes(Number(src.cooldownMinutes))
            ? Number(src.cooldownMinutes)
            : DEFAULT_SETTINGS.cooldownMinutes,
        intervalSeconds: asInt(src.intervalSeconds, DEFAULT_SETTINGS.intervalSeconds, 5, 3600),
        idleCheckSeconds: asInt(src.idleCheckSeconds, DEFAULT_SETTINGS.idleCheckSeconds, 30, 3600),
    };
}

function nowSec() {
    return Math.floor(Date.now() / 1000);
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function dayStartSec() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return Math.floor(d.getTime() / 1000);
}

function createAutomationRunner({ config, store, descriptionScraper, sendMessage, rewriteComicMediaUrls }) {
    let timer = null;
    let busy = false;
    let stopped = false;
    let status = 'paused';
    let current = null;
    let nextCheckAt = 0;
    let lastError = '';
    let runCount = 0;
    let cachedStats = { at: 0, sourceKey: '', data: null };

    const emit = (payload) => {
        if (typeof sendMessage !== 'function') return;
        try {
            sendMessage(payload);
        } catch { /* WS 断开不影响任务 */ }
    };

    const getConfig = () => (typeof config.get === 'function' ? config.get() : config);

    const readSettings = () => normalizeSettings(getConfig()?.automationTask);

    const enabledSources = () => descriptionScraper.enabledSources();

    const sourceKey = () => enabledSources().map((s) => s.id).join('|');

    const sourceLabels = () => descriptionScraper.sourceSummary().list || [];

    const toComic = (row) => {
        if (!row) return null;
        try {
            const dto = store.dbRowToJson(row);
            const mapped = typeof rewriteComicMediaUrls === 'function' ? rewriteComicMediaUrls(dto) : dto;
            return {
                id: Number(mapped.id),
                name: String(mapped.name || ''),
                cover: mapped.cover || '',
                addtime: mapped.addtime || '',
                create_time: Number(mapped.create_time) || 0,
                update_time: Number(mapped.update_time) || 0,
            };
        } catch {
            return {
                id: Number(row.id),
                name: String(row.name || ''),
                cover: '',
                addtime: row.addtime || '',
                create_time: Number(row.create_time) || 0,
                update_time: Number(row.update_time) || 0,
            };
        }
    };

    const checkedStatus = (row) => {
        if (!row) return 'none';
        const st = String(row.checked_status || '');
        if (['found', 'empty', 'error'].includes(st)) return st;
        // 迁移前写入的老简介没有 checked_status，有正文按 found 处理，避免重复抓
        return String(row.content || '').trim() ? 'found' : 'none';
    };

    const sourceStateOf = (source, checks) => {
        const row = (checks || []).find((x) => String(x.source) === String(source.id) && x.source !== 'manual');
        const st = checkedStatus(row);
        const map = {
            found: { state: 'done', code: '200', message: '已找到简介' },
            empty: { state: 'done', code: '404', message: '没有匹配简介' },
            error: { state: 'error', code: '失败', message: '上次网络异常' },
            none: { state: 'wait', code: '', message: '等待刮削' },
        };
        return {
            id: source.id,
            label: descriptionScraper.shortSourceLabel(source.id),
            ...(map[st] || map.none),
            checked: st !== 'none',
            checked_status: st,
            codeValue: row?.code || '',
        };
    };

    const currentSources = () => {
        if (!current) return [];
        return current.sources || [];
    };

    const serializeCurrent = () => {
        if (!current) return null;
        const sources = currentSources();
        const done = sources.filter((s) => s.state === 'done').length;
        return {
            comic: current.comic,
            startedAt: current.startedAt,
            ordinal: current.ordinal,
            index: current.index || 0,
            total: sources.length,
            done,
            percent: sources.length ? Math.round((done / sources.length) * 100) : 0,
            sources,
            skipped: current.skipped || 0,
        };
    };

    const getStats = async (force = false) => {
        const key = sourceKey();
        const now = Date.now();
        if (!force && cachedStats.data && cachedStats.sourceKey === key && now - cachedStats.at < 15000) {
            return cachedStats.data;
        }
        const data = await store.comicAutomation.stats({
            sourceKey: key,
            sourceIds: enabledSources().map((s) => s.id),
            dayStart: dayStartSec(),
            now: nowSec(),
        });
        cachedStats = { at: now, sourceKey: key, data };
        return data;
    };

    const invalidateStats = () => {
        cachedStats = { at: 0, sourceKey: '', data: null };
    };

    const getQueue = async (limit = 3) => {
        const settings = readSettings();
        const excludeId = Number(current?.comic?.id) || 0;
        const rows = await store.comicAutomation.nextTargets({
            sourceKey: sourceKey(),
            sourceIds: enabledSources().map((s) => s.id),
            sortBy: settings.sortBy,
            direction: settings.direction,
            limit: limit + (excludeId ? 1 : 0),
        });
        return rows
            .filter((row) => Number(row.id) !== excludeId)
            .slice(0, limit)
            .map(toComic)
            .filter(Boolean);
    };

    const mapRun = (row) => ({
        id: Number(row.id),
        comicId: Number(row.comic_id),
        name: String(row.name || ''),
        startedAt: Number(row.started_at) || 0,
        finishedAt: Number(row.finished_at) || 0,
        duration: Math.max(0, (Number(row.finished_at) || 0) - (Number(row.started_at) || 0)),
        outcome: String(row.outcome || ''),
        total: Number(row.source_total) || 0,
        found: Number(row.found_count) || 0,
        empty: Number(row.empty_count) || 0,
        error: Number(row.error_count) || 0,
        sources: (() => {
            try {
                const d = JSON.parse(String(row.detail || '{}'));
                return Array.isArray(d.sources) ? d.sources : [];
            } catch {
                return [];
            }
        })(),
    });

    const buildSnapshot = async ({ includeQueue = false } = {}) => {
        const settings = readSettings();
        const stats = await getStats();
        const sources = sourceLabels();
        let queue = [];
        let recentRuns = [];
        let avgDuration = 0;
        try {
            if (includeQueue) queue = await getQueue(3);
            recentRuns = (await store.comicAutomation.listRuns(4)).map(mapRun);
            avgDuration = await store.comicAutomation.averageDuration(50);
        } catch (e) {
            lastError = String(e?.message || e);
        }
        const snapshot = {
            settings,
            status,
            current: serializeCurrent(),
            counts: stats,
            sources: { total: sources.length ? sources.length : 0, enabled: sources.length, list: sources },
            recentRuns,
            avgDuration,
            nextCheckAt,
            lastError,
            updatedAt: nowSec(),
        };
        // 不带队列的进度快照不能塞空数组，否则前端会把已有的「接下来」清空
        if (includeQueue) snapshot.queue = queue;
        return snapshot;
    };

    const broadcast = async ({ includeQueue = false } = {}) => {
        try {
            const snapshot = await buildSnapshot({ includeQueue });
            emit({ type: 'automation', event: 'snapshot', snapshot });
        } catch (e) {
            // 快照失败不阻断任务，下一次事件会补
            console.error('[automation] snapshot failed', e?.message || e);
        }
    };

    const schedule = (seconds) => {
        if (stopped) return;
        if (timer) clearTimeout(timer);
        const delay = Math.max(1, Number(seconds) || 1) * 1000;
        nextCheckAt = Math.floor((Date.now() + delay) / 1000);
        timer = setTimeout(() => {
            timer = null;
            tick().catch((e) => {
                lastError = String(e?.message || e);
                console.error('[automation] tick failed', e);
                schedule(readSettings().intervalSeconds);
            });
        }, delay);
    };

    const markState = async (comicId, key, checks, settings, startedAt, outcomeOverride = null) => {
        const total = enabledSources().length;
        let found = 0;
        let empty = 0;
        let error = 0;
        for (const source of enabledSources()) {
            const st = checkedStatus((checks || []).find((x) => String(x.source) === String(source.id)));
            if (st === 'found') found += 1;
            else if (st === 'empty') empty += 1;
            else if (st === 'error') error += 1;
        }
        // 全红（一个来源都没抓到简介）不算「完成」：可能是源临时故障 / 标题归一升级后能重新命中，
        // 按用户要求仍纳入计划重跑。但要守住「至少一个源抓到东西才算完」，否则会无限追空书。
        const complete = total > 0 && found + empty === total && found > 0;
        const outcome = outcomeOverride || (complete ? 'complete' : (found + empty > 0 ? 'partial' : 'error'));
        const now = nowSec();
        const cooldownUntil = complete ? null : now + settings.cooldownMinutes * 60;
        await store.comicAutomation.upsertState({
            comic_id: comicId,
            source_key: key,
            is_complete: complete ? 1 : 0,
            source_total: total,
            found_count: found,
            empty_count: empty,
            error_count: error,
            last_attempt_at: now,
            last_complete_at: complete ? now : null,
            cooldown_until: cooldownUntil,
            updated_at: now,
        });
        if (outcome) {
            await store.comicAutomation.addRun({
                comic_id: comicId,
                source_key: key,
                started_at: startedAt || now,
                finished_at: now,
                outcome,
                source_total: total,
                found_count: found,
                empty_count: empty,
                error_count: error,
                detail: JSON.stringify({
                    sources: enabledSources().map((s) => {
                        const row = (checks || []).find((x) => String(x.source) === String(s.id));
                        return {
                            id: s.id,
                            label: descriptionScraper.shortSourceLabel(s.id),
                            status: checkedStatus(row),
                            code: row?.code || '',
                            message: row?.checked_message || '',
                        };
                    }),
                }),
            });
            runCount += 1;
            if (runCount % 100 === 0) await store.comicAutomation.pruneRuns(2000);
        }
        invalidateStats();
        return { complete, found, empty, error, outcome, cooldownUntil };
    };

    const processOne = async (target, settings, key) => {
        const enabled = enabledSources();
        let checks = [];
        try {
            checks = await store.comicDescription.list(Number(target.id));
        } catch (e) {
            lastError = String(e?.message || e);
        }
        const sources = enabled.map((s) => sourceStateOf(s, checks));
        current = {
            comic: toComic(target),
            startedAt: nowSec(),
            ordinal: (await getStats()).complete + 1,
            index: sources.findIndex((s) => s.state === 'wait') + 1,
            sources,
            skipped: sources.filter((s) => s.checked).length,
        };
        status = 'running';
        await broadcast();
        if (!current.comic) {
            current = null;
            return;
        }

        const startedAt = current.startedAt;
        // 如果当前启用源都已 200（典型是刚关掉一个源，剩下都抓到过简介），直接补状态，不发网络请求。
        // 全都没抓到（全 404 / 全红）不进早退：会继续重跑，给标题归一/源恢复留机会。
        if (sources.length && sources.every((s) => s.state === 'done') && sources.some((s) => s.checked_status === 'found')) {
            await markState(target.id, key, checks, settings, startedAt, 'complete');
            current = null;
            return;
        }

        try {
            await descriptionScraper.runForComic(target, {
                skipChecked: true,
                onEvent: (evt) => {
                    if (!current || evt?.comicId !== Number(target.id)) return;
                    const src = current.sources.find((x) => x.id === evt.source);
                    if (evt.phase === 'start' && src) {
                        src.state = 'running';
                        src.code = '';
                        src.message = evt.mode === 'resolve' ? '正在解析品番' : '正在刮削';
                        const pos = current.sources.indexOf(src) + 1;
                        current.index = pos;
                    } else if (evt.phase === 'done' && src) {
                        const st = evt.log?.status;
                        src.state = st === 'success' ? 'done' : (st === 'error' ? 'error' : 'done');
                        src.code = st === 'success' ? '200' : (st === 'empty' ? '404' : '失败');
                        src.message = String(evt.log?.message || '');
                        src.duration = Math.max(1, nowSec() - startedAt);
                    }
                    emit({
                        type: 'automation',
                        event: 'progress',
                        snapshot: {
                            status,
                            current: serializeCurrent(),
                            counts: cachedStats.data || null,
                        },
                    });
                },
            });

            try {
                checks = await store.comicDescription.list(Number(target.id));
            } catch (e) {
                lastError = String(e?.message || e);
            }
            current.sources = enabled.map((s) => {
                const row = (checks || []).find((x) => String(x.source) === String(s.id));
                const st = checkedStatus(row);
                const item = sourceStateOf(s, checks);
                if (st === 'found') item.code = '200';
                else if (st === 'empty') item.code = '404';
                else if (st === 'error') item.code = '失败';
                item.message = row?.checked_message || item.message;
                return item;
            });
            const result = await markState(target.id, key, checks, settings, startedAt);
            current.done = current.sources.filter((s) => s.state === 'done').length;
            current.percent = current.sources.length
                ? Math.round((current.done / current.sources.length) * 100) : 0;
            await broadcast();
            return result;
        } finally {
            current = null;
        }
    };

    const tick = async () => {
        if (stopped) return;
        if (busy) return;
        const settings = readSettings();
        if (!settings.enabled) {
            status = 'paused';
            nextCheckAt = 0;
            await broadcast();
            return;
        }
        const enabled = enabledSources();
        if (!enabled.length) {
            status = 'blocked';
            lastError = '没有启用的简介源，自动化任务已暂停';
            schedule(60);
            await broadcast();
            return;
        }

        busy = true;
        try {
            const key = enabled.map((s) => s.id).join('|');
            const targets = await store.comicAutomation.nextTargets({
                sourceKey: key,
                sourceIds: enabled.map((s) => s.id),
                sortBy: settings.sortBy,
                direction: settings.direction,
                limit: settings.batchSize,
            });
            if (!targets.length) {
                invalidateStats();
                const stats = await getStats(true);
                if (stats.pending === 0) {
                    status = 'idle';
                    schedule(settings.idleCheckSeconds);
                } else if (stats.cooling > 0) {
                    status = 'cooling';
                    const wait = stats.nextCooldownAt
                        ? Math.max(5, stats.nextCooldownAt - nowSec() + 2)
                        : settings.intervalSeconds;
                    schedule(Math.min(wait, settings.idleCheckSeconds));
                } else {
                    status = 'idle';
                    schedule(settings.intervalSeconds);
                }
                lastError = '';
                await broadcast({ includeQueue: false });
                return;
            }

            status = 'running';
            for (let i = 0; i < targets.length; i += 1) {
                if (!readSettings().enabled) break;
                // 同一轮取多本时也按「每本间隔」停一下，避免连续请求把源打挂
                if (i > 0) await delay(settings.intervalSeconds * 1000);
                if (!readSettings().enabled) break;
                await processOne(targets[i], settings, key);
            }
            if (readSettings().enabled) {
                status = 'running';
                schedule(settings.intervalSeconds);
                // 一本结束后顺手刷新队列/最近完成；只在这个节点做较重的查询
                await broadcast({ includeQueue: true });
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
            busy = false;
        }
    };

    const start = () => {
        stopped = false;
        if (!readSettings().enabled) {
            status = 'paused';
        }
        schedule(1);
    };

    const stop = () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        timer = null;
        nextCheckAt = 0;
    };

    const refresh = () => {
        invalidateStats();
        if (timer) clearTimeout(timer);
        timer = null;
        schedule(1);
    };

    const updateSettings = async (patch) => {
        const next = normalizeSettings({ ...readSettings(), ...(patch && typeof patch === 'object' ? patch : {}) });
        config.setValue('automationTask', next);
        invalidateStats();
        if (!next.enabled) status = 'paused';
        refresh();
        await broadcast();
        return next;
    };

    const setEnabled = async (enabled) => {
        const next = await updateSettings({ enabled: !!enabled });
        return next;
    };

    const runNow = () => {
        if (busy) return false;
        refresh();
        return true;
    };

    const snapshot = async (options = {}) => buildSnapshot({ includeQueue: options.includeQueue !== false });

    return {
        start,
        stop,
        refresh,
        updateSettings,
        setEnabled,
        runNow,
        snapshot,
        readSettings,
        sourceKey,
        isBusy: () => busy,
        getStatus: () => status,
        getCurrent: () => (current ? serializeCurrent() : null),
    };
}

module.exports = {
    createAutomationRunner,
    normalizeSettings,
    DEFAULT_SETTINGS,
};
