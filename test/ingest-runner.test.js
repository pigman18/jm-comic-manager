'use strict';
/**
 * 作品入库 Runner：游标推进、去重不覆盖、latest 水位线停止
 * 运行：node test/ingest-runner.test.js
 */
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createStore } = require('../packages/core/src/store');
const { createIngestRunner, normalizeBlockParams } = require('../packages/core/src/services/ingest-runner');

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

function item(id, updateAt = 1700000000) {
  return { id, name: `作品${id}`, image: `https://img/${id}.jpg`, author: '作者', update_at: updateAt };
}

function makeCrawler(state) {
  return {
    search: {
      byKeyword: async (kw, page) => {
        state.calls.push(`search:${page}`);
        const start = (page - 1) * 80;
        const content = [];
        for (let i = 0; i < 80; i += 1) {
          const id = 1000 + start + i;
          if (id > 1200) break;
          content.push(item(id));
        }
        return { total: 200, content, pages: 3 };
      },
    },
    rank: {
      latest: async (page) => {
        state.calls.push(`latest:${page}`);
        if (page === 1) return [item(2001, 1700000300), item(2002, 1700000200), item(2003, 1700000100)];
        if (page === 2) return [item(2004, 1699999000), item(2005, 1699998000)];
        return [];
      },
      serialization: async (day, page) => {
        state.calls.push(`serial:${day}:${page}`);
        if (page > 2) return { list: [], error: 'no more' };
        return { list: [item(3000 + page)] };
      },
      // 期 id 与显示期号故意不同、且乱序返回，验证按 id 升序追
      weekInfo: async () => ({ categories: [{ id: 5, issue: 4 }, { id: 3, issue: 2 }, { id: 1, issue: 1 }, { id: 4, issue: 3 }] }),
      weekly: async (periodId) => {
        state.calls.push(`week:${periodId}`);
        return { total: 1, list: [item(6000 + Number(periodId))] };
      },
      categoriesFilter: async (page) => {
        state.calls.push(`cat:${page}`);
        return { total: 160, content: [item(5000 + page)] };
      },
    },
    close: async () => {},
  };
}

(async () => {
  console.log('作品入库 Runner');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jm-ingest-test-'));
  const store = createStore({ id: 'test' }, {}, null, { dataDir: tmp }, null);

  const state = { calls: [] };
  let cfg = { ingestTask: { enabled: true, intervalSeconds: 5, idleCheckSeconds: 300 } };
  const config = { get: () => cfg, setValue: (k, v) => { cfg = { ...cfg, [k]: v }; } };
  const runner = createIngestRunner({
    config, store, crawler: makeCrawler(state), sendMessage: () => {},
  });

  /** 只保留一个块启用，其余禁用：让每次 runNow 只跑一个块，便于断言 */
  async function enableOnly(id) {
    const all = await store.comicIngest.listBlocks();
    for (const b of all) await runner.updateBlock(b.id, { enabled: b.id === id });
  }

  await test('参数归一化只保留该类型字段', async () => {
    assert.deepStrictEqual(normalizeBlockParams('search', { keyword: ' 明日方舟 ', sort: 'xx', junk: 1 }),
      { keyword: '明日方舟', sort: 'mr' });
    assert.deepStrictEqual(normalizeBlockParams('serial', { day: 9 }), { day: 7 });
    assert.deepStrictEqual(normalizeBlockParams('latest', { keyword: 'x' }), {});
    assert.deepStrictEqual(normalizeBlockParams('week', { periodId: '123', junk: 1 }), {}, '每周必看不再接收期数设置');
  });

  const searchBlock = await runner.createBlock({ type: 'search', params: { keyword: '明日方舟' }, pageLimit: 2 });

  await test('createBlock 写入数据库', async () => {
    assert.ok(searchBlock && searchBlock.id > 0);
    assert.strictEqual(searchBlock.type, 'search');
    assert.strictEqual(searchBlock.page_limit, 2);
    const list = await store.comicIngest.listBlocks();
    assert.strictEqual(list.length, 1);
  });

  await test('search 块按页码游标推进，第二轮从断点续', async () => {
    await enableOnly(searchBlock.id);
    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, ['search:1', 'search:2']);
    let b = await store.comicIngest.getBlock(searchBlock.id);
    assert.strictEqual(b.cursor_page, 3, '跑完 2 页应停在下一页');
    assert.strictEqual(b.total_inserted, 160);

    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, ['search:3'], '第二轮从第 3 页续');
    b = await store.comicIngest.getBlock(searchBlock.id);
    assert.strictEqual(b.cursor_page, 1, '翻到最后一页后回到第 1 页');
  });

  await test('已有元数据不被列表快照覆盖', async () => {
    const db = await store.connect();
    await store.comicMeta.saveOrUpdate(store.jsonRowToDb({
      id: 1000, name: '原名', images: ['https://full/1.jpg'], addtime: '1700000000',
      description: '完整简介', total_views: '999', likes: '88', series: [{ id: '1', name: '第1话', sort: '1' }],
      series_id: '9', comment_total: '7', author: ['原作者'], tags: ['完整标签'], works: ['W'], actors: ['A'],
      related_list: [], liked: false, is_favorite: false, is_aids: false, price: 0, purchased: '',
    }));
    const before = await db.prepare('SELECT * FROM comic_meta WHERE id = 1000').get({});
    const r = await store.comicIngest.insertBatchIfMissing([{ id: 1000, name: '新名', cover: 'https://x.jpg' }]);
    assert.strictEqual(r.inserted, 0);
    assert.strictEqual(r.skipped, 1);
    const after = await db.prepare('SELECT * FROM comic_meta WHERE id = 1000').get({});
    assert.deepStrictEqual(after, before, '老书一行都不应被改');
  });

  await test('薄快照写入 id/名/封面/时间（cover 字段也能落 images）', async () => {
    const db = await store.connect();
    const row = await db.prepare('SELECT * FROM comic_meta WHERE id = 1001').get({});
    assert.ok(row, '应插入 1001');
    assert.strictEqual(row.name, '作品1001');
    assert.deepStrictEqual(JSON.parse(row.images), ['https://img/1001.jpg']);
    assert.strictEqual(row.addtime, '1700000000');
    await store.comicIngest.insertBatchIfMissing([{ id: 9001, name: 'cover写法', cover: 'https://c/9.jpg' }]);
    const row2 = await db.prepare('SELECT * FROM comic_meta WHERE id = 9001').get({});
    assert.deepStrictEqual(JSON.parse(row2.images), ['https://c/9.jpg']);
  });

  await test('latest 块首轮抓满页数上限并记水位', async () => {
    const b = await runner.createBlock({ type: 'latest', pageLimit: 5 });
    await enableOnly(b.id);
    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, ['latest:1', 'latest:2', 'latest:3']);
    const row = await store.comicIngest.getBlock(b.id);
    assert.strictEqual(row.watermark_at, 1700000300);
  });

  await test('latest 块第二轮遇到旧于水位的条目就停', async () => {
    const b = (await store.comicIngest.listBlocks()).find((x) => x.type === 'latest');
    state.calls = [];
    await runner._tick();
    // 水位 1700000300：第 1 页只有 2001 满足，出现更旧条目 → 抓完第 1 页即停
    assert.deepStrictEqual(state.calls, ['latest:1']);
    const row = await store.comicIngest.getBlock(b.id);
    assert.strictEqual(row.watermark_at, 1700000300);
  });

  await test('serial 块翻到底即停并记录重扫时间', async () => {
    const b = await runner.createBlock({ type: 'serial', params: { day: 1 }, pageLimit: 3 });
    await enableOnly(b.id);
    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, ['serial:1:1', 'serial:1:2', 'serial:1:3']);
    const row = await store.comicIngest.getBlock(b.id);
    assert.ok(row.last_sweep_at > 0);
  });

  await test('category 块按 total 计算页码游标', async () => {
    const b = await runner.createBlock({ type: 'category', params: { category: 'doujin', sort: 'mv' }, pageLimit: 1 });
    await enableOnly(b.id);
    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, ['cat:1']);
    const row = await store.comicIngest.getBlock(b.id);
    assert.strictEqual(row.cursor_page, 2);
  });

  await test('week 块从最旧一期开始按 id 追上最新，断点缓存', async () => {
    const b = await runner.createBlock({ type: 'week', pageLimit: 2 });
    assert.deepStrictEqual(b.params, {}, 'week 块不存期数参数');
    await enableOnly(b.id);

    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, ['week:1', 'week:3'], '从最小 id 开始，按升序一次追上两期');
    let row = await store.comicIngest.getBlock(b.id);
    assert.strictEqual(row.watermark_at, 3, '游标记到 id 3');
    assert.strictEqual(row.cursor_page, 2, '显示期号取 issue=2');
    assert.strictEqual(row.last_sweep_at, 0, '还没追到最新');
    let listed = (await runner.listBlocks()).find((x) => x.id === b.id);
    assert.strictEqual(listed.cursor, '第 2 期');

    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, ['week:4', 'week:5']);
    row = await store.comicIngest.getBlock(b.id);
    assert.strictEqual(row.watermark_at, 5);
    assert.strictEqual(row.cursor_page, 4);
    assert.ok(row.last_sweep_at > 0, '追到最新后记重扫时间');
    listed = (await runner.listBlocks()).find((x) => x.id === b.id);
    assert.strictEqual(listed.cursor, '已追到最新 · 第 4 期');

    const runsBefore = (await store.comicIngest.listRuns(100)).length;
    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, [], '已到最新时不再请求榜单');
    assert.strictEqual((await store.comicIngest.listRuns(100)).length, runsBefore, '追平后不写空运行记录');
  });

  await test('运行记录落库并可按完成时间倒序列出', async () => {
    const runs = await store.comicIngest.listRuns(50);
    assert.ok(runs.length >= 4, `运行记录应有至少 4 条，实际 ${runs.length}`);
    const sorted = runs.every((r, i) => i === 0 || runs[i - 1].finished_at >= r.finished_at);
    assert.ok(sorted, '运行记录应按完成时间倒序');
  });

  await test('关闭任务后不再抓取', async () => {
    await runner.updateSettings({ enabled: false });
    state.calls = [];
    await runner._tick();
    assert.deepStrictEqual(state.calls, []);
    assert.strictEqual(runner.getStatus(), 'paused');
  });

  await test('updateBlock 只改传入字段', async () => {
    const b = await store.comicIngest.getBlock(searchBlock.id);
    await runner.updateBlock(b.id, { enabled: false });
    const row = await store.comicIngest.getBlock(b.id);
    assert.strictEqual(row.enabled, 0);
    assert.strictEqual(row.params.keyword, '明日方舟', '未传 params 不应被清空');
  });

  await test('deleteBlock 移除块', async () => {
    await runner.deleteBlock(searchBlock.id);
    const list = await store.comicIngest.listBlocks();
    assert.ok(!list.some((x) => x.id === searchBlock.id));
  });

  await test('快照结构与前端约定一致', async () => {
    const snap = await runner.snapshot({ includeRuns: true });
    assert.ok(snap.settings && typeof snap.settings.enabled === 'boolean');
    assert.ok(Array.isArray(snap.blocks));
    assert.ok(snap.counts && typeof snap.counts.enabledBlocks === 'number');
    assert.ok(Array.isArray(snap.runs));
    const first = snap.blocks[0];
    for (const k of ['id', 'type', 'label', 'params', 'enabled', 'pageLimit', 'enrich', 'cursor', 'cursorPage', 'totalInserted']) {
      assert.ok(k in first, `快照块缺少字段 ${k}`);
    }
  });

  runner.stop();
  await store.close();
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch { /* Windows 上句柄释放有延迟，清理失败不影响测试结论 */ }

  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  if (fail > 0) process.exit(1);
})();
