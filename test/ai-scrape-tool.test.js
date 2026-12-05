'use strict';

/**
 * 验证 AI 助手的「第三方简介匹配」工具已接入：
 *   node test/ai-scrape-tool.test.js
 *
 * 覆盖：
 * 1. 工具注册（OpenAI / Anthropic 两种协议、aiToolScrape 开关）
 * 2. 自由查库工具描述包含全部表结构
 * 3. execTool 的 scrape_description 分支（成功 / 本地没有 / 开关关闭）
 * 4. 系统提示词包含简介匹配规则
 */

const assert = require('node:assert');
const registerAiRoutes = require('../packages/core/src/routes/ai.js');
const {TOOL_DEFS, openAiTools, anthropicTools, execTool, buildSystemPrompt, readAiConfig} = registerAiRoutes._test;

const cfg = {
    tools: {local: true, comic: true, online: true, scrape: true, action: true},
    maxResults: 10,
    maxSteps: 6,
    prompt: '',
};

function makeCtx() {
    const calls = [];
    return {
        calls,
        config: {dataDir: 'F:/jm'},
        crawler: {},
        store: {
            dbRowToJson: (row) => ({...row, author: JSON.parse(row.author || '[]'), tags: JSON.parse(row.tags || '[]')}),
            comicMeta: {
                get: async (id) => (id === 123 ? {id: 123, name: 'テスト作品', author: '["作者A"]', tags: '["タグ"]'} : null),
            },
            comicDescription: {
                list: async (id) => (id === 123
                    ? [
                        {comic_id: 123, source: 'hitomi-dojin', source_name: 'hitomi', content: 'あ'.repeat(120), lang: 'ja'},
                        {comic_id: 123, source: 'wakusoku', source_name: 'わくてか', content: '', lang: 'ja'},
                    ]
                    : []),
            },
        },
        descriptionScraper: {
            runForComic: async (comic) => {
                calls.push(comic.id);
                return [
                    {source: 'hitomi-dojin', source_name: 'hitomi', status: 'success', message: '匹配 0.95，写入 120 字'},
                    {source: 'wakusoku', source_name: 'わくてか', status: 'empty', message: '站内搜索没有结果'},
                ];
            },
        },
        rewriteComicMediaUrls: (c) => c,
        fmtDate: () => '',
        resolveLocalState: async () => {},
    };
}

(async () => {
    // 1. 工具注册
    const names = openAiTools(cfg).map((t) => t.function.name);
    assert.ok(names.includes('scrape_description'), 'OpenAI 工具列表应包含 scrape_description');
    assert.ok(anthropicTools(cfg).some((t) => t.name === 'scrape_description'), 'Anthropic 工具列表应包含 scrape_description');
    const off = {...cfg, tools: {...cfg.tools, scrape: false}};
    assert.ok(!openAiTools(off).some((t) => t.function.name === 'scrape_description'), '开关关闭时不应下发该工具');
    assert.ok(!anthropicTools(off).some((t) => t.name === 'scrape_description'), '开关关闭时 Anthropic 列表也不应包含');

    // 2. 结构描述
    for (const t of ['comic_description', 'comic_scrape_log', 'comic_history', 'comic_automation_state', 'comic_ingest_block', 'comic_meta_tag']) {
        assert.ok(TOOL_DEFS.db.description.includes(t), `query_local 描述应包含表 ${t}`);
    }

    // 3. execTool 成功分支
    const ctx = makeCtx();
    const out = await execTool('scrape_description', {ids: [123, 999]}, cfg, ctx);
    assert.strictEqual(out.count, 1, '成功 1 本');
    assert.deepStrictEqual(ctx.calls, [123], '只对存在的作品调用刮削');
    const ok = out.payload.results.find((r) => r.id === 123);
    assert.strictEqual(ok.ok, true);
    assert.strictEqual(ok.matched, 1);
    assert.strictEqual(ok.storedSources.length, 1, '只统计有正文的来源');
    assert.strictEqual(ok.storedSources[0].chars, 120);
    assert.strictEqual(ok.sources.length, 2, '两个源的状态都返回');
    const miss = out.payload.results.find((r) => r.id === 999);
    assert.strictEqual(miss.ok, false, '本地没有的作品返回失败说明');

    // 开关关闭
    await assert.rejects(() => execTool('scrape_description', {ids: [123]}, off, ctx), /已在设置里关闭/);

    // ids 上限 3
    const manyCtx = makeCtx();
    await execTool('scrape_description', {ids: [1, 2, 3, 4, 5]}, cfg, manyCtx);
    assert.ok(manyCtx.calls.length <= 3, '最多处理 3 本');

    // 4. 系统提示词
    const prompt = buildSystemPrompt(cfg, 1000);
    assert.ok(prompt.includes('scrape_description'), '系统提示词应说明 scraper 工具');
    assert.ok(prompt.includes('匹配简介'), '系统提示词应包含匹配简介规则');

    // readAiConfig 默认开启
    const c = readAiConfig({get: () => ({})});
    assert.strictEqual(c.tools.scrape, true, '默认启用简介匹配工具');

    console.log('✅ AI 简介匹配工具测试全部通过');
})().catch((e) => {
    console.error('❌ 测试失败：', e.message);
    process.exit(1);
});
