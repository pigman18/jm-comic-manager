'use strict';
// 端到端复验：归一重设计后，JM 1494198 应能通过 bkrb 品番映射命中 d_816793。
// 用法：node test/probe-1494198-e2e.js
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const { prepareSearchTitle, matchTitle } = require('../packages/core/src/scrapers/normalize');
const scrapers = require('../packages/core/src/scrapers');
const db = new DatabaseSync('F:/jm/jm.bundle.sqlite', { readOnly: true });
const row = db.prepare('SELECT id,name,author FROM comic_meta WHERE id=?').get(1494198);
db.close();

async function main() {
const authors = (() => { try { const a = JSON.parse(String(row.author || '[]')); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } })();
const name = String(row.name || '');
const query = prepareSearchTitle(name, authors);
console.log('搜索词:', query);
// 复刻 resolveCodes 用 bkrb 搜标题找最佳候选
const r = await scrapers.searchByTitle('bkrb', query);
let best = null;
for (const cand of r?.results || []) {
    const m = matchTitle(name, cand.title || '', authors);
    if (m && m.score >= 0.88 && (!best || m.score > best.score)) best = { ...m, cand };
}
console.log('bkrb 返回条数:', (r?.results || []).length);
if (!best) { console.log('✗ 1494198 仍未命中'); process.exit(1); }
console.log('命中:', JSON.stringify({ title: best.cand.title, code: best.cand.code, score: best.score, method: best.method }));
assert.ok(best.cand.code === 'd_816793', `品番应为 d_816793，实际 ${best.cand.code}`);
console.log('✓ 1494198 端到端命中 d_816793（重设计成功）');
}
main().catch((e) => { console.error(e); process.exit(1); });
