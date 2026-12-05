'use strict'

const fs = require('node:fs');
const path = require('node:path');
const toast = require('powertoast');

const { PHASE, STATE, STEP } = require('./protocol');
const {saveB64Image} = require('../util/app');
const {harmonizeImage} = require('../util/image');
const {activeApiHost} = require('../util/http');
const {writeToFileSync, mkdirSyncIfNotExists} = require('../util/file');

const STATUSES = [
    { status: 'downloading', label: '下载中', icon: 'CloudDownloadOutline', color: '#1BA784' },
    { status: 'paused',      label: '已暂停', icon: 'PauseCircleOutline',  color: '#FFC300' },
    { status: 'completed',   label: '已完成', icon: 'CheckmarkCircleOutline', color: '#18a058' },
    { status: 'waiting',     label: '等待中', icon: 'TimeOutline',        color: '#909399' },
    { status: 'error',       label: '错误',   icon: 'CloseCircleOutline', color: '#d03050' },
];

/** 根据 step / stepState 生成复合状态描述 */
function stepStatusLabel(step, stepState, stepLabels, payload) {
    if (!step) return null;
    const stepName = (stepLabels && stepLabels[step]) || step.replace(/_/g, ' ');
    if (stepState === 'start') return { label: `${stepName}`, icon: 'CloudDownloadOutline', color: '#4fc1e9' };
    if (stepState === 'running') return { label: `${stepName}`, icon: 'CloudDownloadOutline', color: '#1BA784' };
    if (stepState === 'success') return { label: `${stepName}完成`, icon: 'CheckmarkCircleOutline', color: '#18a058' };
    if (stepState === 'error') {
        if (payload?.error && payload?.error?.message) {
            return { label: `${payload.error.message}`, icon: 'CloseCircleOutline', color: '#d03050' };
        }
        return { label: `${stepName}失败`, icon: 'CloseCircleOutline', color: '#d03050' };
    }
    return null;
}


function createTaskManager(manifest, ctx, store, crawler, message, config) {
    const stepLabels = manifest.themeDetail?.step || {};
    const dataDir = config.dataDir || path.join(manifest.workspace, 'data');
    const tasksFile = path.join(dataDir, 'tasks.json');

    let tasks = [];
    let serverRef = null;

    function setServer(server) { serverRef = server; }

    function broadcast(msg) {
        if (serverRef && typeof serverRef.sendMessage === 'function') {
            serverRef.sendMessage(msg);
        }
    }

    function loadTasks() {
        try {
            if (fs.existsSync(tasksFile)) {
                tasks = JSON.parse(fs.readFileSync(tasksFile, 'utf-8'));
                tasks = tasks.filter(t => t.status !== 'removed');
                tasks.forEach(t => {
                    if (t.status === 'downloading') { t.status = 'paused'; t.speed = 0; t.downloadedSize = 0; t.progress = 0; }
                });
                console.log(`[taskManager] 加载 ${tasks.length} 个任务`);
            }
        } catch (e) {
            console.error('[taskManager] 加载失败:', e.message);
            tasks = [];
        }
    }

    let _saveTimer = null;
    function saveTasks() {
        if (_saveTimer) clearTimeout(_saveTimer);
        _saveTimer = setTimeout(() => {
            _saveTimer = null;
            _writeTasks();
        }, 200);
    }
    function flushTasks() {
        if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
        _writeTasks();
    }
    function _writeTasks() {
        const dir = path.dirname(tasksFile);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        const active = tasks.filter(t => t.status !== 'removed').map(t => {
            const { ...rest } = t;
            return rest;
        });
        fs.writeFileSync(tasksFile, JSON.stringify(active, null, 2), 'utf-8');
    }

    function findTaskById(id) { return tasks.find(t => t.id === id); }

    function findTaskByNumber(number) { return tasks.find(t => t.number === number); }

    message.dispatchers.taskManager = (payload) => {
        if (!payload || payload.number == null) return;
        // 只处理下载阶段消息，忽略 login / fetch_info_html 等内阶段
        if (payload.phase !== PHASE.FETCH_COMIC) return;

        const task = findTaskByNumber(Number(payload.number));
        if (!task) return;

        task.payload = payload;
        if (payload.step != null) task.step = payload.step;
        if (payload.stepState != null) task.stepState = payload.stepState;

        const stepStatus = stepStatusLabel(task.step, task.stepState, stepLabels, payload);

        const st = payload.state;
        if (st === STATE.START) {
            broadcast({
                type: 'started',
                id: task.id,
                task: { status: 'downloading', step: task.step, stepState: task.stepState, stepStatus, name: task.name },
            });
        } else if (st === STATE.RUNNING) {
            if (task.status === 'completed') return;
            task.status = 'downloading';
            if (payload.step === 'download') {
                const complete = Number(payload.complete) || 0;
                const total = Number(payload.total) || 0;
                if (total > 0) {
                    task.progress = Math.min(1, complete / total);
                    task.downloadedSize = complete;
                    task.totalSize = total;
                    _updateSpeed(task, complete);
                }
            }
            broadcast({
                type: 'progress',
                id: task.id,
                task: {
                    progress: task.progress,
                    downloadedSize: task.downloadedSize,
                    totalSize: task.totalSize,
                    speed: task.speed,
                    status: 'downloading',
                    step: task.step,
                    stepState: task.stepState,
                    stepStatus,
                    name: task.name,
                },
            });
        }
    };

    let runningCount = 0;
    const _lastProgress = {};
    const abortControllers = new Map();

    /** 同时下载数（可在设置页调整，运行时读取） */
    function maxConcurrent() {
        return Math.min(20, Math.max(1, Number(config.maxConcurrentDownloads) || 5));
    }

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function _updateSpeed(task, complete) {
        const elapsed = Date.now() - task.addedDate;
        const avgSpeed = elapsed > 0 ? Math.round(complete / (elapsed / 1000)) : 0;
        task.speed = task.speed > 0 ? Math.round((avgSpeed + task.speed) / 2) : avgSpeed;
    }

    async function addTask(number, labels, opts = {}) {
        number = Number(number);
        const existing = findTaskByNumber(number);
        if (existing) {
            if (existing.status !== 'removed') return { ok: false, message: '该漫画已在任务列表中' };
            tasks = tasks.filter(t => t.number !== number);
        }

        const task = {
            id: number,
            number,
            name: opts.displayTitle || `#${number}`,
            url: '',
            status: 'waiting',
            progress: 0,
            speed: 0,
            downloadedSize: 0,
            totalSize: 0,
            labels: labels || [],
            error: null,
            step: null,
            stepState: null,
            coverBase64: opts.coverBase64 || null,
            displayTitle: opts.displayTitle || null,
            episodeNumber: opts.episodeNumber || null,
            withMeta: opts.withMeta !== false,
            addedDate: Date.now(),
            completedDate: null,
            dbSaved: null,
            infoSaved: null,
            ingestError: null,
            payload: null,
        };

        tasks.push(task);
        saveTasks();
        broadcast({ type: 'added', task: { ...task, stepStatus: stepStatusLabel(task.step, task.stepState, stepLabels, task.payload) } });
        processQueue();
        return { ok: true, id: task.id, task };
    }

    function processQueue() {
        while (runningCount < maxConcurrent()) {
            const task = tasks.find(t => t.status === 'waiting');
            if (!task) break;
            runningCount++;
            runTask(task);
        }
    }

    async function runTask(task) {
        const ac = new AbortController();
        abortControllers.set(task.id, ac);
        const signal = ac.signal;

        task.status = 'downloading';
        saveTasks();
        broadcast({ type: 'started', id: task.id, task: { status: 'downloading', stepStatus: stepStatusLabel(task.step, task.stepState, stepLabels, task.payload) } });

        // 有 withMeta 时用元信息补充标签，无 displayTitle 时再补 name / cover
        let prefetchedMeta = null;
        if (task.withMeta) {
            try {
                const meta = await crawler.comic.getMeta(task.number);
                prefetchedMeta = meta || null;
                if (meta && meta.name) {
                    const fields = {};
                    if (!task.displayTitle) {
                        fields.name = `JM${task.number}: ${meta.name}`;
                    }
                    // 把 name 和 tags 追加到标签
                    fields.labels = [meta.name, ...(meta.tags || [])];
                    if (!task.coverBase64) {
                        try {
                            let apiHost = activeApiHost(config);
                            const coverUrl = meta.cover || (apiHost ? `${apiHost}/media/albums/${task.id}.jpg` : '');
                            const resp = await crawler.httpClient.get(coverUrl, { responseType: 'arraybuffer', timeout: 5000 });
                            if (resp && resp.data) {
                                const buf = Buffer.from(resp.data);
                                const mime = resp.headers['content-type'] || 'image/jpeg';
                                fields.coverBase64 = `data:${mime};base64,${buf.toString('base64')}`;
                            }
                        } catch (_) {}
                    }
                    updateTask(task.id, fields);
                }
            } catch (_) {}
        }

        try {
            await startDownload(task, signal, prefetchedMeta);
        } finally {
            abortControllers.delete(task.id);
        }
        runningCount--;
        processQueue();
    }

    function updateTask(id, fields) {
        const task = findTaskById(id);
        if (!task) return { ok: false, message: '任务不存在' };
        const updated = {};
        for (const key of Object.keys(fields)) {
            if (key === 'id' || key === 'number') continue;
            const val = fields[key];
            if (val !== undefined) {
                task[key] = val;
                updated[key] = val;
            }
        }
        saveTasks();
        if (Object.keys(updated).length > 0) {
            broadcast({ type: 'progress', id: task.id, task: { ...updated, stepStatus: stepStatusLabel(task.step, task.stepState, stepLabels, task.payload) } });
        }
        return { ok: true };
    }

    /**
     * 下载完成后把元数据写入本地库与 info/*.json。
     * 下载引擎在 withMeta 时已经拉过一次元数据，这里优先复用，避免重复请求。
     * 入库失败不回滚已完成的 ZIP，只在任务上标记错误，便于用户在任务详情里看到。
     */
    async function persistDownloadedComic(task, result, prefetchedMeta, completedAtMs = Date.now()) {
        if (!task.withMeta) return;
        try {
            const meta = prefetchedMeta || result?.meta || await crawler.comic.getMeta(task.number);
            if (!meta || meta.id == null) {
                throw new Error('下载完成但未获取到元数据，无法写入本地库');
            }
            await store.comicMeta.saveOrUpdate(store.jsonRowToDb(meta));
            await store.comicMeta.setDownloadedAt(Number(meta.id), Math.floor(completedAtMs / 1000));
            const row = await store.comicMeta.get(Number(meta.id));
            if (!row) {
                throw new Error('元数据写入后未能从本地库读回');
            }
            const infoDir = path.join(dataDir, 'info');
            mkdirSyncIfNotExists(infoDir);
            writeToFileSync(
                path.join(infoDir, `${row.id}.json`),
                JSON.stringify(store.dbRowToJson(row), null, 2),
            );
            task.dbSaved = true;
            task.infoSaved = true;
            task.ingestError = null;
        } catch (e) {
            task.dbSaved = false;
            task.infoSaved = false;
            task.ingestError = e.message || String(e);
            console.error(`[taskManager] JM${task.number} 下载完成入库失败:`, task.ingestError);
        }
    }

    async function startDownload(task, signal = null, prefetchedMeta = null) {
        // 失败自动重试：整体失败后按指数退避重试（下载引擎内部已有 5 次快速重试，
        // 这里是更粗粒度的"任务级"重试，用于跨较长时间的瞬时故障）
        const maxRetries = Math.min(10, Math.max(0, Number(config.maxRetries) || 0));
        const baseDelay = Math.max(500, Number(config.retryBackoffMs) || 3000);
        let attempt = 0;

        while (true) {
            try {
                const result = await crawler.comic.downloadArchive(task.number, task.withMeta, signal);
                const completedAt = Date.now();
                await persistDownloadedComic(task, result, prefetchedMeta, completedAt);
                task.status = 'completed';
                task.progress = 1;
                task.completedDate = completedAt;
                task.retryCount = 0;
                if (result) {
                    task.downloadedSize = Number(result.complete) || task.totalSize || 0;
                    task.totalSize = Number(result.total) || task.totalSize || 0;
                }
                saveTasks();
                broadcast({
                    type: 'completed',
                    id: task.id,
                    number: task.number,
                    dbSaved: task.dbSaved,
                    infoSaved: task.infoSaved,
                    ingestError: task.ingestError || null,
                });
                let appIcon = (manifest.icon && 'Microsoft.Windows.Shell.RunDialog' === manifest.appId) ? saveB64Image(manifest.icon, 'icon.ico') : null;
                let comicIcon = null;
                if (task.coverBase64) {
                    if (config.harmony) {
                        comicIcon = null;
                    } else {
                        comicIcon = saveB64Image(task.coverBase64, task.id + '.png');
                    }
                }
                if (config.toast) {
                    await toast({
                        appID: manifest.appId,
                        title: '\u2705 \u4E0B\u8F7D\u5B8C\u6210',
                        message: config.harmony ? `JM${task.number}` : (task.name || `JM${task.number}`),
                        icon: appIcon,
                        headerImg: comicIcon,
                    });
                }
                return;
            } catch (e) {
                // 被暂停/删除/取消：不再重试
                if (task.status === 'paused' || task.status === 'removed' || signal?.aborted) return;

                // 资源不存在（404：无效链接 / 未兑换 / 元数据不存在）重试无意义，直接失败
                const notFound = Number(e?.status) === 404;

                if (!notFound && attempt < maxRetries) {
                    attempt += 1;
                    task.status = 'downloading';
                    task.error = null;
                    task.retryCount = attempt;
                    task.retryMax = maxRetries;
                    saveTasks();
                    broadcast({
                        type: 'progress',
                        id: task.id,
                        task: {
                            status: 'downloading',
                            retryCount: attempt,
                            retryMax: maxRetries,
                            stepStatus: { label: `重试中 ${attempt}/${maxRetries}`, icon: 'RefreshOutline', color: '#f59e0b' },
                        },
                    });
                    await sleep(baseDelay * Math.pow(2, attempt - 1));
                    if (task.status !== 'downloading' || signal?.aborted) return;
                    continue;
                }

                task.status = 'error';
                task.error = e.message || String(e);
                task.retryCount = 0;
                saveTasks();
                broadcast({ type: 'error', id: task.id, error: task.error });
                return;
            }
        }
    }

    function removeTask(id, deleteFiles) {
        const idx = tasks.findIndex(t => t.id === id);
        if (idx === -1) return;
        const ac = abortControllers.get(id);
        if (ac) {
            ac.abort();
            abortControllers.delete(id);
        }
        const task = tasks[idx];
        task.status = 'removed';
        if (deleteFiles) {
            const comicDir = path.join(dataDir, 'comic');
            const zipPath = path.join(comicDir, `${task.number}.zip`);
            try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch (_) {}
        }
        // 同步落盘：删除与「重试退避中的任务」存在竞态，防抖写入可能把它又写回去
        flushTasks();
        broadcast({ type: 'removed', id });
    }

    function startTask(id) {
        const task = findTaskById(id);
        if (!task || (task.status !== 'paused' && task.status !== 'error')) return;
        task.status = 'waiting';
        task.error = null;
        task.progress = 0;
        task.speed = 0;
        task.downloadedSize = 0;
        task.totalSize = 0;
        task.retryCount = 0;
        task.step = null;
        task.stepState = null;
        task.payload = null;
        task.dbSaved = null;
        task.infoSaved = null;
        task.ingestError = null;
        task.addedDate = Date.now();
        saveTasks();
        broadcast({ type: 'started', id, task: { status: 'waiting', error: null, progress: 0, speed: 0, downloadedSize: 0, totalSize: 0 } });
        processQueue();
    }

    function pauseTask(id) {
        const task = findTaskById(id);
        if (!task || task.status !== 'downloading') return;
        task.status = 'paused';
        const ac = abortControllers.get(id);
        if (ac) {
            ac.abort();
            abortControllers.delete(id);
        }
        saveTasks();
        broadcast({ type: 'paused', id });
    }

    function markTaskError(number, message) {
        const task = tasks.find(t => t.number === number && t.status !== 'removed');
        if (!task) return false;
        task.status = 'error';
        task.error = message;
        saveTasks();
        broadcast({ type: 'error', id: task.id, error: message });
        return true;
    }

    function getTaskByNumber(number) {
        return tasks.find(t => t.number === Number(number)) || null;
    }

    /** 将任务状态转为详情页所需的 zip download 格式（向后兼容） */
    function getZipDownloadStatus(number) {
        const task = getTaskByNumber(number);
        if (!task) return null;
        const result = { step: task.step, stepState: task.stepState };
        switch (task.status) {
            case 'waiting':
                return { ...result, status: 'waiting', complete: 0, total: 0 };
            case 'downloading': {
                const c = Number(task.downloadedSize) || 0;
                const t = Number(task.totalSize) || 0;
                return { ...result, status: 'running', complete: c, total: t };
            }
            case 'completed':
                return { ...result, status: 'done', complete: Number(task.totalSize) || 0, total: Number(task.totalSize) || 0 };
            case 'error':
                return { ...result, status: 'error', error: String(task.error || '下载失败') };
            case 'paused':
                return { ...result, status: 'waiting', complete: 0, total: 0 };
            default:
                return null;
        }
    }

    function getTasks() {
        return tasks.filter(t => t.status !== 'removed')
            .map(t => ({ ...t, stepStatus: stepStatusLabel(t.step, t.stepState, stepLabels, t.payload) }))
            .sort((t1, t2) => {
                return (t2.completedDate || t2.addedDate) - (t1.completedDate || t1.addedDate);
            })
    }

    function getStatuses() {
        return STATUSES;
    }

    function handleWSMessage(msg) {
        if (!msg || !msg.type) return;

        switch (msg.type) {
            case 'add':
                return addTask(msg.number, msg.labels, msg);
            case 'remove':
                return removeTask(msg.id, msg.deleteFiles);
            case 'start':
                return startTask(msg.id);
            case 'pause':
                return pauseTask(msg.id);
            case 'list':
                broadcast({ type: 'init', tasks: getTasks(), statuses: STATUSES });
                return;
            case 'statuses':
                broadcast({ type: 'statuses', statuses: STATUSES });
                return;
        }
    }

    loadTasks();

    return {
        addTask,
        removeTask,
        startTask,
        pauseTask,
        markTaskError,
        updateTask,
        getTasks,
        getStatuses,
        getTaskByNumber,
        getZipDownloadStatus,
        handleWSMessage,
        setServer,
    };
}

module.exports = { createTaskManager };
