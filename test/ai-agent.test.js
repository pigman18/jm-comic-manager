'use strict';
/**
 * AI 找本：工具调用循环 / 配置缺失提示 / 工具结果进卡片
 * 运行：node test/ai-agent.test.js
 *
 * 用本地假模型服务模拟 OpenAI 兼容接口，不依赖真实模型与数据库。
 */
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');

const registerAiRoutes = require('../packages/core/src/routes/ai');
const {readAiConfig, buildSystemPrompt, normalizeHistory, dedupeComics, execTool} = registerAiRoutes._test;

let pass = 0;
let fail = 0;
async function test(name, fn) {
    try {
        await fn();
        console.log(`  ✓ ${name}`);
        pass++;
    } catch (e) {
        console.error(`  ✗ ${name}\n    ${e.message}`);
        fail++;
    }
}

/** 假模型：第一轮回工具调用，第二轮回文本；支持 stream=true 的 SSE 增量 */
function startFakeModel(state) {
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            const j = JSON.parse(body || '{}');
            state.requests.push(j);
            const hasToolResult = (j.messages || []).some((m) => m.role === 'tool');

            if (j.stream) {
                res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
                const send = (delta, extra = {}) => {
                    res.write(`data: ${JSON.stringify({choices: [{index: 0, delta, finish_reason: null}], ...extra})}\n\n`);
                };
                send({role: 'assistant', reasoning_content: '先看库里的剧情向作品。'});
                if (!hasToolResult) {
                    send({tool_calls: [{index: 0, id: 'call_1', type: 'function', function: {name: 'search_local', arguments: '{"query":"便'}}]});
                    send({tool_calls: [{index: 0, function: {arguments: '利店","tags":["剧情"]}'}}]});
                } else {
                    for (const piece of ['找到 1 本《深夜便利店》', '，剧情向，', '已经在本地。']) {
                        send({content: piece});
                    }
                }
                res.write('data: [DONE]\n\n');
                res.end();
                return;
            }

            res.setHeader('Content-Type', 'application/json');
            if (!hasToolResult) {
                res.end(JSON.stringify({
                    choices: [{
                        message: {
                            role: 'assistant',
                            content: null,
                            tool_calls: [{
                                id: 'call_1',
                                type: 'function',
                                function: {name: 'search_local', arguments: JSON.stringify({query: '便利店', tags: ['剧情']})},
                            }],
                        },
                        finish_reason: 'tool_calls',
                    }],
                }));
            } else {
                res.end(JSON.stringify({
                    choices: [{message: {role: 'assistant', content: '找到 1 本《深夜便利店》，剧情向，已经在本地。'}, finish_reason: 'stop'}],
                }));
            }
        });
    });
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve({server, port: server.address().port}));
    });
}

/** 极简 store：只实现 AI 路由用到的两个方法 */
function makeStore(rows) {
    return {
        comicMeta: {
            page: async () => ({total: rows.length, rows}),
            get: async (id) => rows.find((r) => Number(r.id) === Number(id)) || null,
        },
        dbRowToJson: (row) => ({
            ...row,
            cover: row.cover || null,
            author: JSON.parse(row.author || '[]'),
            tags: JSON.parse(row.tags || '[]'),
            series: JSON.parse(row.series || '[]'),
        }),
    };
}

function makeCtx(config, store) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jm-ai-'));
    const comicDir = path.join(tmp, 'comic');
    fs.mkdirSync(comicDir, {recursive: true});
    return {
        api: '/api',
        config: {dataDir: tmp, ...config},
        store,
        crawler: {
            search: {
                byKeyword: async () => ({
                    total: 3,
                    content: [{id: 1462893, name: '在线结果', image: 'http://example.com/a.jpg', author: ['A'], tags: ['剧情']}],
                }),
            },
        },
        rewriteComicMediaUrls: (c) => c,
        fmtDate: (t) => `date-${t}`,
        wrapHandler: (fn) => async (req, res, next) => {
            try { await fn(req, res, next); } catch (e) { next(e); }
        },
    };
}

async function startApi(ctx) {
    const app = express();
    app.use(express.json());
    registerAiRoutes(app, ctx);
    app.use((err, _req, res, _next) => res.status(500).json({ok: false, message: err.message}));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return {server, base: `http://127.0.0.1:${server.address().port}/api`};
}

const ROW = {
    id: 1471116,
    name: '深夜便利店',
    images: '["http://example.com/cover.jpg"]',
    author: '["三上"]',
    tags: '["剧情","全彩"]',
    series: '[]',
    total_views: '17270',
    likes: '10216',
    update_time: 1795000000,
};

(async () => {
    const modelState = {requests: []};
    const {server: modelServer, port: modelPort} = await startFakeModel(modelState);

    const baseConfig = {
        aiProtocol: 'openai',
        aiBaseUrl: `http://127.0.0.1:${modelPort}/v1`,
        aiApiKey: 'test-key',
        aiModel: 'fake-model',
        aiPrompt: '库里有 {{library_size}} 本，最多给 {{max_results}} 本',
        aiTemperature: 0.3,
        aiMaxResults: 2,
        aiMaxSteps: 4,
        aiTimeout: 10000,
        aiToolLocal: true,
        aiToolComic: true,
        aiToolOnline: false,
    };

    const store = makeStore([ROW]);
    const ctx = makeCtx(baseConfig, store);
    const {server: apiServer, base} = await startApi(ctx);

    await test('配置缺失时 /ai/status 列出缺什么', async () => {
        const ctx2 = makeCtx({...baseConfig, aiBaseUrl: '', aiModel: ''}, store);
        const s2 = await startApi(ctx2);
        try {
            const r = await fetch(`${s2.base}/ai/status`).then((x) => x.json());
            assert.equal(r.ok, true);
            assert.equal(r.configured, false);
            assert.deepEqual(r.missing.sort(), ['API 地址', '模型 ID'].sort());
            const chat = await fetch(`${s2.base}/ai/chat`, {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({messages: [{role: 'user', content: '找本'}]}),
            }).then((x) => x.json());
            assert.equal(chat.ok, false);
            assert.match(chat.message, /API 地址/);
        } finally {
            s2.server.close();
        }
    });

    await test('一轮工具调用：步骤、卡片、最终回答都对', async () => {
        const r = await fetch(`${base}/ai/chat`, {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({messages: [{role: 'user', content: '找点便利店相关的剧情本'}]}),
        }).then((x) => x.json());
        assert.equal(r.ok, true, r.message);
        assert.equal(r.steps.length, 1);
        assert.equal(r.steps[0].name, 'search_local');
        assert.equal(r.steps[0].ok, true);
        assert.equal(r.steps[0].count, 1);
        assert.equal(r.comics.length, 1);
        assert.equal(r.comics[0].id, 1471116);
        assert.match(r.answer, /深夜便利店/);
    });

    await test('第二次请求带上了工具结果，且工具受开关控制', async () => {
        assert.equal(modelState.requests.length, 2);
        const second = modelState.requests[1];
        assert.ok(second.messages.some((m) => m.role === 'tool'));
        assert.ok(second.tools.some((t) => t.function.name === 'search_local'));
        assert.equal(second.tools.some((t) => t.function.name === 'search_online'), false);
        assert.equal(second.model, 'fake-model');
    });

    await test('在线工具关闭时调用会报错', async () => {
        const cfg = readAiConfig({...baseConfig, aiToolOnline: false});
        await assert.rejects(
            () => execTool('search_online', {keyword: '测试'}, cfg, ctx),
            /已设置里关闭|关闭/
        );
    });

    await test('系统提示词替换占位符 / 历史裁剪 / 去重', async () => {
        const cfg = readAiConfig(baseConfig);
        const p = buildSystemPrompt(cfg, 192763);
        assert.match(p, /192,763/);
        assert.match(p, /最多给 2 本/);
        const h = normalizeHistory([
            {role: 'system', content: 'x'},
            {role: 'user', content: ''},
            {role: 'assistant', content: 'a'},
            {role: 'user', content: 'b'},
        ]);
        assert.equal(h.length, 2);
        assert.equal(h[1].role, 'user');
        const d = dedupeComics([{id: 1}, {id: 1}, {id: 2}], 2);
        assert.equal(d.length, 2);
    });

    apiServer.close();
    modelServer.close();
    console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
    if (fail) process.exit(1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
