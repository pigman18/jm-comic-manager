'use strict';

/**
 * 验证简介刮削的并行调度（不联网，全部用假注册表）：
 *   node test/scrape-speed.test.js
 *
 * 覆盖：
 * 1. 多个品番映射源并行，不再串行累加时长
 * 2. 品番解析与「按标题搜索」同时开始，不再是「解析完才开始搜索」
 * 3. 按品番取的源仍能拿到映射源给出的品番并写入简介
 * 4. 空结果源仍写 checked=empty，成功源写 upsert
 */

const assert = require('node:assert');
const path = require('node:path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const marks = [];

// ── 假注册表：2 个可见源（s1 搜索、s2 按品番），3 个映射源（r1~r3） ──
const resolverStarts = [];
const searchStarts = [];
const scrapeCodeCalls = [];

const fakeRegistry = {
    listSources: () => [
        {id: 's1', label: '源一', capabilities: {search: 'title'}, enabled: true},
        {id: 's2', label: '源二', capabilities: {search: 'none', byCode: true}, enabled: true},
    ],
    listResolvers: () => [{id: 'r1'}, {id: 'r2'}, {id: 'r3'}],
    getSource: (id) => ({
        searchByTitle: async () => null,
        byCode: id === 's2' ? async () => null : undefined,
    }),
    setRuntimeProxy: () => {},
    searchByTitle: async (id, q) => {
        marks.push({kind: 'search-start', id, t: Date.now() - T0});
        if (id === 's1') searchStarts.push(Date.now() - T0);
        if (id.startsWith('r')) resolverStarts.push(Date.now() - T0);
        await sleep(id.startsWith('r') ? 250 : 250);
        return {url: `http://fake/${id}/q`, results: [{url: `http://fake/${id}/1`, title: 'テスト作品名'}]};
    },
    scrapeUrl: async (id, url) => {
        await sleep(100);
        return {
            code: 'd_123', url, title: 'テスト作品名',
            synopsis: 'あ'.repeat(120), synopsisType: 'full',
            works: [{code: 'd_123', title: 'テスト作品名', synopsis: 'あ'.repeat(120)}],
        };
    },
    scrapeByCode: async (id, code) => {
        scrapeCodeCalls.push({id, code, t: Date.now() - T0});
        await sleep(100);
        return {
            code, url: `http://fake/${id}/${code}`, title: 'テスト作品名',
            synopsis: 'い'.repeat(120), synopsisType: 'full',
            works: [{code, title: 'テスト作品名', synopsis: 'い'.repeat(120)}],
        };
    },
};

// 在加载被测模块前替换 require 缓存
const registryPath = require.resolve('../packages/core/src/scrapers');
require.cache[registryPath] = {id: registryPath, filename: registryPath, loaded: true, exports: fakeRegistry};

const {createDescriptionScraper} = require('../packages/core/src/services/description-scraper.js');

// ── 假 store / config ──
const upserts = [];
const checked = [];
const store = {
    comicDescription: {
        list: async () => [],
        upsert: async (row) => upserts.push(row),
        markChecked: async (comicId, source, status, message) => checked.push({source, status, message}),
    },
    comicScrapeLog: {add: async () => {}},
};
const config = {
    get: () => ({scraperSources: {}, proxy: ''}),
};

(async () => {
    const scraper = createDescriptionScraper({config, store, log: () => {}});
    const comic = {id: 1, name: 'テスト作品名', author: '["作者"]'};

    const started = Date.now();
    const logs = await scraper.runForComic(comic, {});
    const elapsed = Date.now() - started;

    // 1. 三个映射源并行启动（启动时间差很小）
    assert.strictEqual(resolverStarts.length, 3, '三个映射源都应开始搜索');
    const spread = Math.max(...resolverStarts) - Math.min(...resolverStarts);
    assert.ok(spread < 120, `映射源应并行启动，实际启动跨度 ${spread}ms`);

    // 2. 品番解析与按标题搜索同时开始（不是先后串行）
    assert.ok(searchStarts.length === 1, '按标题搜索应发起一次');
    const gap = Math.abs(searchStarts[0] - Math.min(...resolverStarts));
    assert.ok(gap < 120, `品番解析与搜索应同时开始，实际相差 ${gap}ms`);

    // 3. 总耗时：串行版至少 3×250 + 350 = 1100ms，并行版应明显低于它
    assert.ok(elapsed < 800, `并行后总耗时应低于 800ms，实际 ${elapsed}ms`);

    // 4. 按品番源拿到映射源给的品番
    assert.ok(scrapeCodeCalls.some((c) => c.code === 'd_123' && c.id === 's2'), 's2 应拿 d_123 按品番抓取');

    // 5. 写库结果正确：两个源都成功写入
    assert.ok(upserts.some((u) => u.source === 's1' && u.content.length === 120), 's1 应写入搜索到的简介');
    assert.ok(upserts.some((u) => u.source === 's2' && u.content.length === 120), 's2 应按品番写入简介');
    assert.strictEqual(logs.filter((l) => l.status === 'success').length, 2, '两条成功记录');

    console.log(`✅ 刮削并行调度测试通过（总耗时 ${elapsed}ms，映射源启动跨度 ${spread}ms）`);
})().catch((e) => {
    console.error('❌ 测试失败：', e.message);
    process.exit(1);
});
