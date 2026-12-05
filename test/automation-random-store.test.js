'use strict';
// 真实 store 实现验证：随机排序（不依赖 ORDER BY RANDOM()）与各源成功数
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const {createStore} = require('../packages/core/src/store');

(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jm-auto-random-'));
    const store = createStore({}, {}, () => {}, {dataDir: dir}, null);
    const conn = await store.connect();

    const ins = conn.prepare(`INSERT INTO comic_meta (id, name, images, author, tags, create_time, update_time) VALUES (?, ?, '[]', '[]', '[]', ?, 0)`);
    // 12 本待处理，create_time 均匀分布在 1000..1110
    for (let i = 0; i < 12; i++) ins.run([100 + i, `书${i}`, 1000 + i * 10]);
    // 已处理（state）
    ins.run([200, '跑过', 1005]);
    conn.prepare(`INSERT INTO comic_automation_state (comic_id, source_key, is_complete, updated_at) VALUES (200, 'a', 0, 0)`).run();
    // 手动刮过（description）
    ins.run([201, '手动刮过', 1006]);
    conn.prepare(`INSERT INTO comic_description (comic_id, source, content, checked_status) VALUES (201, 'manual', '正文', 'found')`).run();
    // 被屏蔽
    ins.run([202, '屏蔽', 1007]);
    conn.prepare('INSERT INTO comic_ban (id) VALUES (202)').run();
    // 系列分册
    ins.run([203, '分册', 1008]);
    conn.prepare('UPDATE comic_meta SET series_id = ? WHERE id = 203').run('100');

    const pendingIds = new Set(Array.from({length: 12}, (_, i) => 100 + i));
    const seen = new Set();
    for (let i = 0; i < 30; i++) {
        const rows = await store.comicAutomation.nextTargets({sortBy: 'random', limit: 1});
        assert.strictEqual(rows.length, 1, '随机取本应返回 1 本');
        const id = Number(rows[0].id);
        assert.ok(pendingIds.has(id), `随机结果 ${id} 不在待处理集合内`);
        seen.add(id);
    }
    console.log('随机抽到的不同书数:', seen.size, [...seen].sort((a, b) => a - b));
    assert.ok(seen.size >= 4, `随机性不足，30 次只抽到 ${seen.size} 本`);

    // 非随机排序仍正常：create_time desc 取前 3
    const desc = await store.comicAutomation.nextTargets({sortBy: 'create_time', direction: 'desc', limit: 3});
    assert.deepStrictEqual(desc.map((r) => Number(r.id)), [111, 110, 109]);
    const asc = await store.comicAutomation.nextTargets({sortBy: 'create_time', direction: 'asc', limit: 3});
    assert.deepStrictEqual(asc.map((r) => Number(r.id)), [100, 101, 102]);
    console.log('方向排序正常');

    // 各源成功数：只有 found 且正文非空算成功
    const put = conn.prepare(`INSERT INTO comic_description (comic_id, source, content, checked_status) VALUES (?, ?, ?, ?)`);
    put.run([1, 'srcA', '正文一', 'found']);
    put.run([2, 'srcA', '正文二', 'found']);
    put.run([3, 'srcA', '', 'empty']);
    put.run([4, 'srcA', '', 'error']);
    put.run([5, 'srcB', '正文', 'found']);
    put.run([6, 'manual', '正文', 'found']);
    const stats = await store.comicDescription.sourceStats();
    const byId = Object.fromEntries(stats.map((s) => [s.source, s]));
    assert.strictEqual(byId.srcA.success, 2, 'srcA 成功数应为 2');
    assert.strictEqual(byId.srcA.checked, 4, 'srcA 查过 4 次');
    assert.strictEqual(byId.srcB.success, 1);
    assert.ok(!byId.manual, 'manual 不算刮削源');
    console.log('sourceStats:', stats);

    await store.close();
    fs.rmSync(dir, {recursive: true, force: true});
    console.log('✓ 随机排序 / 方向排序 / 源成功数 验证通过');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
