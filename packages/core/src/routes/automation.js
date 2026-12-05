'use strict';

/**
 * 自动化任务路由
 *   GET  /api/automation              当前快照（设置、状态、当前本、统计、队列、最近完成）
 *   POST /api/automation/settings     保存运行规则
 *   POST /api/automation/toggle       暂停 / 继续
 *   POST /api/automation/run-now      立即检查一次
 *   GET  /api/automation/runs         最近运行记录
 */

const {normalizeSettings} = require('../services/automation-runner');

module.exports = function registerAutomationRoutes(app, ctx) {
    const {api, wrapHandler, automationRunner} = ctx;

    app.get(`${api}/automation`, wrapHandler(async (_req, res) => {
        if (!automationRunner) {
            return res.json({ok: false, message: '自动化任务未初始化'});
        }
        const snapshot = await automationRunner.snapshot({includeQueue: true});
        res.json({ok: true, ...snapshot});
    }));

    app.post(`${api}/automation/settings`, wrapHandler(async (req, res) => {
        if (!automationRunner) {
            return res.json({ok: false, message: '自动化任务未初始化'});
        }
        const patch = req.body && typeof req.body === 'object' ? req.body : {};
        const settings = await automationRunner.updateSettings(patch);
        res.json({ok: true, settings});
    }));

    app.post(`${api}/automation/toggle`, wrapHandler(async (req, res) => {
        if (!automationRunner) {
            return res.json({ok: false, message: '自动化任务未初始化'});
        }
        const enabled = !!req.body?.enabled;
        const settings = await automationRunner.setEnabled(enabled);
        res.json({ok: true, settings, status: automationRunner.getStatus()});
    }));

    app.post(`${api}/automation/run-now`, wrapHandler(async (_req, res) => {
        if (!automationRunner) {
            return res.json({ok: false, message: '自动化任务未初始化'});
        }
        const started = automationRunner.runNow();
        res.json({ok: true, started, status: automationRunner.getStatus()});
    }));

    app.get(`${api}/automation/runs`, wrapHandler(async (req, res) => {
        const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || '50'), 10) || 50));
        const rows = await ctx.store.comicAutomation.listRuns(limit);
        res.json({ok: true, list: rows});
    }));

    // 让前端可以只读拿默认值，避免它自己复制一份规则
    app.get(`${api}/automation/defaults`, (_req, res) => {
        res.json({ok: true, settings: normalizeSettings(null)});
    });
};
