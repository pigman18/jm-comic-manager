'use strict';

/**
 * 作品入库路由
 *   GET    /api/ingest                      当前快照（设置、状态、块列表、统计、可选运行记录）
 *   POST   /api/ingest/settings             保存运行规则
 *   POST   /api/ingest/toggle               暂停 / 继续
 *   POST   /api/ingest/run-now              立即检查一次
 *   GET    /api/ingest/runs                 最近运行记录
 *   GET    /api/ingest/blocks               块列表
 *   POST   /api/ingest/blocks               新建块
 *   PATCH  /api/ingest/blocks/:id           修改块
 *   DELETE /api/ingest/blocks/:id           删除块
 *   GET    /api/ingest/categories           分类列表（供块配置下拉）
 */

const {normalizeSettings, normalizeBlockParams, BLOCK_TYPES} = require('../services/ingest-runner');

module.exports = function registerIngestRoutes(app, ctx) {
    const {api, wrapHandler, ingestRunner, crawler} = ctx;

    const guard = (res) => {
        if (ingestRunner) return true;
        res.json({ok: false, message: '作品入库任务未初始化'});
        return false;
    };

    app.get(`${api}/ingest`, wrapHandler(async (_req, res) => {
        if (!guard(res)) return;
        const snapshot = await ingestRunner.snapshot({includeRuns: true});
        res.json({ok: true, ...snapshot});
    }));

    app.post(`${api}/ingest/settings`, wrapHandler(async (req, res) => {
        if (!guard(res)) return;
        const patch = req.body && typeof req.body === 'object' ? req.body : {};
        const settings = await ingestRunner.updateSettings(patch);
        res.json({ok: true, settings});
    }));

    app.post(`${api}/ingest/toggle`, wrapHandler(async (req, res) => {
        if (!guard(res)) return;
        const enabled = !!req.body?.enabled;
        const settings = await ingestRunner.setEnabled(enabled);
        res.json({ok: true, settings, status: ingestRunner.getStatus()});
    }));

    app.post(`${api}/ingest/run-now`, wrapHandler(async (_req, res) => {
        if (!guard(res)) return;
        // 立即跑一轮；busy 时返回 started=false，前端提示「正在运行」
        const started = await ingestRunner.runNow();
        res.json({ok: true, started, status: ingestRunner.getStatus()});
    }));

    app.get(`${api}/ingest/runs`, wrapHandler(async (req, res) => {
        if (!guard(res)) return;
        const limit = Math.max(1, Math.min(200, parseInt(String(req.query.limit || '50'), 10) || 50));
        const rows = await ctx.store.comicIngest.listRuns(limit);
        res.json({ok: true, list: rows});
    }));

    // ── 块 ──────────────────────────────────────────────────────
    app.get(`${api}/ingest/blocks`, wrapHandler(async (_req, res) => {
        if (!guard(res)) return;
        const list = await ingestRunner.listBlocks();
        res.json({ok: true, list});
    }));

    app.post(`${api}/ingest/blocks`, wrapHandler(async (req, res) => {
        if (!guard(res)) return;
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        if (!BLOCK_TYPES.has(String(body.type))) {
            return res.json({ok: false, message: `未知块类型：${body.type}`});
        }
        const block = await ingestRunner.createBlock(body);
        res.json({ok: true, block});
    }));

    app.patch(`${api}/ingest/blocks/:id`, wrapHandler(async (req, res) => {
        if (!guard(res)) return;
        const id = Math.floor(Number(req.params.id));
        if (!Number.isFinite(id) || id < 1) return res.status(400).json({ok: false, message: '无效块编号'});
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const block = await ingestRunner.updateBlock(id, body);
        res.json({ok: true, block});
    }));

    app.delete(`${api}/ingest/blocks/:id`, wrapHandler(async (req, res) => {
        if (!guard(res)) return;
        const id = Math.floor(Number(req.params.id));
        if (!Number.isFinite(id) || id < 1) return res.status(400).json({ok: false, message: '无效块编号'});
        await ingestRunner.deleteBlock(id);
        res.json({ok: true});
    }));

    // ── 块配置用的下拉数据 ──────────────────────────────────────
    app.get(`${api}/ingest/categories`, wrapHandler(async (_req, res) => {
        try {
            const info = await crawler.rank.categories();
            const list = (info?.categories || [])
                .filter((c) => c && c.slug)
                .map((c) => ({
                    id: String(c.slug),
                    label: String(c.name || c.slug),
                    subs: (c.sub_categories || []).map((s) => ({id: String(s.slug || s.CID), label: String(s.name || s.slug || s.CID)})),
                }));
            res.json({ok: true, list});
        } catch (e) {
            res.json({ok: false, message: String(e?.message || e), list: []});
        }
    }));

    // 只读默认值，避免前端复制一份规则
    app.get(`${api}/ingest/defaults`, (_req, res) => {
        res.json({
            ok: true,
            settings: normalizeSettings(null),
            sampleParams: {
                search: normalizeBlockParams('search', {}),
                latest: normalizeBlockParams('latest', {}),
                serial: normalizeBlockParams('serial', {}),
                week: normalizeBlockParams('week', {}),
                category: normalizeBlockParams('category', {}),
            },
        });
    });
};
