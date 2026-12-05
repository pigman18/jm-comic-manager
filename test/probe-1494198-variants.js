'use strict';
// 回归探针：标题归一算法重设计（CJK 简体/繁体/旧字形 -> 日文新字体）。
// 覆盖：JM 1494198（獸/獣）这类字形差异导致的匹配不到，保证不再复发。
// 用法：node test/probe-1494198-variants.js （纯离线，不打网络）
const assert = require('node:assert');
const { prepareSearchTitle, foldVariants, normalizeTitle, matchTitle, extractJaTitle } =
    require('../packages/core/src/scrapers/normalize');

const T = (db, src, authors = []) => {
    const m = matchTitle(db, src, authors);
    assert.ok(m && m.score >= 1, `应达成 exact 匹配:\n  本地: ${db}\n  源站: ${src}\n  实际: ${JSON.stringify(m)}`);
};

// 1）1494198 根因：庫标题用旧字形「獸」，源站用新字体「獣」。fold 后必须一致。
assert.strictEqual(foldVariants('獸'), '獣', '獸→獣');
T('周りに逆玉と笑われて、美人妻を獸ピストンで孕ませる夜 (オリジナル)',
  '周りに逆玉と笑われて、美人妻を獣ピストンで孕ませる夜');

// 2）仓から抽出タイトルも折れる（搜索词用的就是抽出的作品名）
assert.strictEqual(prepareSearchTitle('周りに逆玉と笑われて、美人妻を獸ピストンで孕ませる夜 (オリジナル)', []),
  '周りに逆玉と笑われて、美人妻を獣ピストンで孕ませる夜', 'prepareSearchTitle 也折回 獣');

// 3）常见繁体/旧字形新字体对
const pairs = [
  ['戰車道の里道 大洗女子學園', '戦車道の里道 大洗女子学園'],
  ['山姫の實 雙美子', '山姫の実 双美子'],
  ['騎士團 塾講師 智美 學園', '騎士団 塾講師 智美 学園'],
];
for (const [db, src] of pairs) T(db, src);

// 4）简体也在折：汉化组用简体 -> 胸源新字体
assert.strictEqual(foldVariants('战车少女 化学 谁能'), '戦車少女 化学 誰能', '简体->日文');

// 5）保镖守卫：作者名不能撞进别的书（沿用 probe-1478202 的唯一守则）
{
    const wrong = matchTitle('[犬江しんすけ] お鄰の贄 [中國翻譯] [無修正] [DL版]', 'とある魔術の禁書目録 犬江しんすけ', ['犬江しんすけ']);
    assert.ok(!wrong, '作者名仍然不能对上别的作品');
    // 品番应为原作 d_228046
    const { similarity } = require('../packages/core/src/scrapers/normalize');
    assert.ok(typeof similarity === 'function', 'similarity 兜底函数仍在（未启用为自动匹配路径）');
}

// 6）normalizeTitle 对「分隔符/数字/卷数」的清理保持不变
assert.ok(normalizeTitle('第1話 アクセル・ワールド').includes('アクセル'), '第N話 清理不误伤');
assert.ok(normalizeTitle('vol.3 ハイスクール').includes('ハイスクール'), 'vol 清理不误伤');

console.log('✓ probe-1494198-variants.js all passed');
