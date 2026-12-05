'use strict';

/**
 * WebSocket 进度推送
 *   WS /api/ws
 */
module.exports = function registerWsRoutes(app, ctx) {
    const {api, taskManager, progressClients, automationRunner} = ctx;

    app.ws(`${api}/ws`, (ws) => {
        progressClients.add(ws);

        // 连接时下发任务列表与状态定义
        if (taskManager) {
            ws.send(JSON.stringify({
                type: 'init',
                tasks: taskManager.getTasks(),
                statuses: taskManager.getStatuses(),
            }));
        }

        // 自动化任务也在这里补一份当前快照，避免打开页面先空着
        if (automationRunner) {
            automationRunner.snapshot({includeQueue: true}).then((snapshot) => {
                try {
                    ws.send(JSON.stringify({type: 'automation', event: 'snapshot', snapshot}));
                } catch { /* 连接已断开 */ }
            }).catch(() => {});
        }

        ws.on('message', (raw) => {
            if (!taskManager) return;
            try {
                const msg = JSON.parse(raw.toString());
                if (msg.type === 'ping') return;
                taskManager.handleWSMessage(msg);
            } catch (_) { /* 忽略无法解析的消息 */ }
        });

        ws.on('close', () => progressClients.delete(ws));
    });
};
