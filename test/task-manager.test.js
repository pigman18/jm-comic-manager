'use strict';
/**
 * 下载任务管理：失败重试 / 并发上限 / 暂停中断
 * 运行：node test/task-manager.test.js
 */
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createTaskManager } = require('../packages/core/src/taskManager');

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 造一个假 crawler：记录并发峰值，行为由 behavior 决定 */
function makeCrawler(behavior) {
  let active = 0;
  const state = { maxActive: 0, calls: 0 };
  return {
    comic: {
      getMeta: async () => null,
      downloadArchive: async (number, withMeta, signal) => {
        state.calls++;
        active++;
        state.maxActive = Math.max(state.maxActive, active);
        try {
          return await behavior(number);
        } finally {
          active--;
        }
      },
    },
    state,
  };
}

function makeManager(configOverrides, behavior) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jm-tm-'));
  const config = { dataDir, harmony: false, toast: false, ...configOverrides };
  const manifest = { workspace: dataDir, themeDetail: { step: {} }, icon: null, appId: 'test' };
  const crawler = makeCrawler(behavior);
  const tm = createTaskManager(manifest, {}, null, crawler, { dispatchers: {} }, config);
  return { tm, crawler, dataDir };
}

async function waitStatus(tm, id, status, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const t = tm.getTasks().find((x) => x.id === id);
    if (t && t.status === status) return t;
    await sleep(50);
  }
  return tm.getTasks().find((x) => x.id === id);
}

(async () => {
  console.log('下载任务管理（重试 / 并发 / 暂停）');

  await test('失败自动重试：前两次失败、第三次成功', async () => {
    let calls = 0;
    const { tm } = makeManager({ maxRetries: 3, retryBackoffMs: 500 }, async () => {
      calls++;
      if (calls < 3) throw new Error('boom');
      return { complete: 10, total: 10 };
    });
    await tm.addTask(1, [], { withMeta: false });
    const t = await waitStatus(tm, 1, 'completed');
    assert.strictEqual(calls, 3, '应重试两次后成功');
    assert.strictEqual(t.status, 'completed');
  });

  await test('重试耗尽 → error，且调用次数 = 1 + maxRetries', async () => {
    const { tm, crawler } = makeManager({ maxRetries: 2, retryBackoffMs: 500 }, async () => {
      throw new Error('always fail');
    });
    await tm.addTask(2, [], { withMeta: false });
    const t = await waitStatus(tm, 2, 'error', 10000);
    assert.strictEqual(crawler.state.calls, 3, '首次 + 2 次重试');
    assert.strictEqual(t.status, 'error');
    assert.ok(t.error, '应带错误信息');
  });

  await test('maxRetries=0 → 不重试', async () => {
    const { tm, crawler } = makeManager({ maxRetries: 0 }, async () => { throw new Error('x'); });
    await tm.addTask(3, [], { withMeta: false });
    const t = await waitStatus(tm, 3, 'error');
    assert.strictEqual(crawler.state.calls, 1);
    assert.strictEqual(t.status, 'error');
  });

  await test('404（无效链接/未兑换）不重试', async () => {
    const { tm, crawler } = makeManager({ maxRetries: 3, retryBackoffMs: 500 }, async () => {
      const e = new Error('无效A漫连结或下载已关闭，谢谢。 !');
      e.status = 404;
      throw e;
    });
    await tm.addTask(4, [], { withMeta: false });
    const t = await waitStatus(tm, 4, 'error');
    assert.strictEqual(crawler.state.calls, 1, '404 应立即失败、不进重试');
    assert.strictEqual(t.status, 'error');
  });

  await test('并发受 maxConcurrentDownloads 限制（6 任务 / 并发 2）', async () => {
    const { tm, crawler } = makeManager({ maxConcurrentDownloads: 2, maxRetries: 0 }, async () => {
      await sleep(120);
      return { complete: 1, total: 1 };
    });
    for (let i = 10; i < 16; i++) await tm.addTask(i, [], { withMeta: false });
    const start = Date.now();
    while (Date.now() - start < 10000) {
      if (tm.getTasks().filter((t) => t.status === 'completed').length === 6) break;
      await sleep(50);
    }
    assert.strictEqual(crawler.state.maxActive, 2, `并发峰值应为 2，实际 ${crawler.state.maxActive}`);
    assert.strictEqual(tm.getTasks().filter((t) => t.status === 'completed').length, 6);
  });

  await test('重试等待期间暂停 → 不再重试', async () => {
    const { tm } = makeManager({ maxRetries: 5, retryBackoffMs: 500 }, async () => { throw new Error('fail'); });
    await tm.addTask(20, [], { withMeta: false });
    await sleep(200);        // 已进入第一次重试等待
    tm.pauseTask(20);
    await sleep(700);
    const t = tm.getTasks().find((x) => x.id === 20);
    assert.strictEqual(t.status, 'paused');
  });

  await test('重试等待期间删除 → 立即从持久化文件移除', async () => {
    const { tm, dataDir } = makeManager({ maxRetries: 5, retryBackoffMs: 500 }, async () => { throw new Error('fail'); });
    await tm.addTask(30, [], { withMeta: false });
    await sleep(250);        // 已进入第一次重试等待
    tm.removeTask(30, false);
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, 'tasks.json'), 'utf-8'));
    assert.strictEqual(raw.filter((t) => t.id === 30).length, 0, '删除后文件里不应还有该任务');
    assert.ok(!tm.getTasks().some((t) => t.id === 30));
  });

  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail > 0 ? 1 : 0);
})();
