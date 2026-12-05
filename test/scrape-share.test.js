'use strict';
// 共享简介库：导出 JSONL（按源、按 comic_id 排序、排除失败/手写/已下架源）与导入合并（只补缺）
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const {createStore} = require('../packages/core/src/store');
const {exportShared, importShared} = require('../packages/core/src/services/scrape-share');

(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jm-share-test-'));
    const dirA = path.join(root, 'a');
    const dirB = path.join(root, 'b');
    const shareDir = path.join(root, 'share');
    fs.mkdirSync(dirA, {recursive: true});
    fs.mkdirSync(dirB, {recursive: true});

    const storeA = createStore({}, {}, () => {}, {dataDir: dirA}, null);
    await storeA.connect();
    const up = (comicId, source, content) => storeA.comicDescription.upsert({comic_id: comicId, source, content, checked_status: 'found'});
    await up(100, 'hitomi-dojin', '日文简介甲');
    await up(100, 'toranoana', 'とら简介');
    await storeA.comicDescription.markChecked(101, 'hitomi-dojin', 'empty', '站内搜索没有结果');
    await storeA.comicDescription.markChecked(100, 'konyaanto', 'error', '请求超时');
    await storeA.comicDescription.markChecked(100, 'doujinshi-review', 'empty', '没有这篇评论');
    await up(100, 'manual', '手写简介');
    await storeA.comicDescription.markChecked(100, 'wakusoku', 'empty', '已下架源');

    const configA = {dataDir: dirA, scrapeShareDir: shareDir};
    const exp = await exportShared({store: storeA, config: configA});
    console.log('导出:', exp.files.map((f) => `${f.source}=${f.rows}`).join(', '), 'total', exp.total);
    const names = exp.files.map((f) => f.source).sort();
    assert.deepStrictEqual(names, ['doujinshi-review', 'hitomi-dojin', 'toranoana'], '只导出当前可见源');
    assert.strictEqual(exp.total, 4, 'found + empty 共 4 条');
    assert.ok(!fs.existsSync(path.join(shareDir, 'konyaanto.jsonl')), 'error 不导出');
    assert.ok(!fs.existsSync(path.join(shareDir, 'manual.jsonl')), '手写不导出');
    assert.ok(!fs.existsSync(path.join(shareDir, 'wakusoku.jsonl')), '已下架源不导出');

    const hitomiLines = fs.readFileSync(path.join(shareDir, 'hitomi-dojin.jsonl'), 'utf-8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepStrictEqual(hitomiLines.map((r) => r.comic_id), [100, 101], '按 comic_id 升序');
    assert.strictEqual(hitomiLines[0].content, '日文简介甲');
    assert.strictEqual(hitomiLines[0].checked_status, 'found');
    assert.strictEqual(hitomiLines[1].checked_status, 'empty');

    // 机器 B：本地已有正文不被覆盖，空内容被补全，缺的补上
    const storeB = createStore({}, {}, () => {}, {dataDir: dirB}, null);
    await storeB.connect();
    await storeB.comicDescription.markChecked(100, 'hitomi-dojin', 'empty', '本地查过没找到');
    await storeB.comicDescription.upsert({comic_id: 101, source: 'hitomi-dojin', content: '本地已有正文', checked_status: 'found'});
    // 模拟共享目录里混入已下架源的文件
    fs.writeFileSync(path.join(shareDir, 'wakusoku.jsonl'), JSON.stringify({comic_id: 999, source: 'wakusoku', content: '', checked_status: 'empty'}) + '\n', 'utf-8');

    const configB = {dataDir: dirB, scrapeShareDir: shareDir};
    const imp = await importShared({store: storeB, config: configB});
    console.log('首次导入:', imp);
    assert.strictEqual(imp.inserted, 2, 'toranoana + doujinshi-review 新增');
    assert.strictEqual(imp.upgraded, 1, 'hitomi 空内容补全');
    assert.strictEqual(imp.skipped, 1, 'hitomi 已有正文跳过');
    assert.strictEqual(imp.unknown, 1, '已下架源忽略');

    const bHitomi = await storeB.comicDescription.list(100);
    assert.strictEqual(bHitomi.find((r) => r.source === 'hitomi-dojin')?.content, '日文简介甲', '空内容被补全');
    const bHitomi101 = await storeB.comicDescription.list(101);
    assert.strictEqual(bHitomi101.find((r) => r.source === 'hitomi-dojin')?.content, '本地已有正文', '已有正文不被覆盖');
    const bToranoana = await storeB.comicDescription.list(100);
    assert.strictEqual(bToranoana.find((r) => r.source === 'toranoana')?.content, 'とら简介', '缺失记录被补齐');

    const again = await importShared({store: storeB, config: configB});
    console.log('再次导入:', again);
    assert.strictEqual(again.inserted, 0);
    assert.strictEqual(again.upgraded, 0);
    assert.strictEqual(again.skipped, 4, '重复导入全部跳过');

    await storeA.close();
    await storeB.close();
    fs.rmSync(root, {recursive: true, force: true});
    console.log('✓ 共享简介导出 / 导入合并测试通过');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
