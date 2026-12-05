'use strict';

/**
 * とらのあな和まんが王国：不手动指定代理，用日文标题搜 JM130261，并取到导语。
 * 用法：node test/probe-tora-kmanga.js
 */

const {matchTitle} = require('../packages/core/src/scrapers/normalize');
const scrapers = require('../packages/core/src/scrapers');

const RAW = '[兔司姬汉化组] (C96) [ジンガイマキョウ (犬江しんすけ)] お邻の贽 再会した幼驯染の家でおきたこと。';
const QUERY = 'お隣の贄 再会した幼馴染の家でおきたこと';

async function check(id) {
    const found = await scrapers.searchByTitle(id, QUERY);
    let best = null;
    for (const cand of found.results || []) {
        const m = matchTitle(RAW, cand.title || '');
        if (!m || m.score < 0.88) continue;
        if (!best || m.score > best.score) best = {...m, cand};
    }
    if (!best) throw new Error(`${id} 没有对上标题`);
    const record = await scrapers.scrapeUrl(id, best.cand.url);
    const page = matchTitle(RAW, record.title || '');
    console.log(JSON.stringify({
        id,
        score: page && page.score,
        synopsis: String(record.synopsis || '').length,
        title: String(record.title || '').slice(0, 40),
    }));
    if (!page || page.score < 0.88 || String(record.synopsis || '').length < 80) {
        throw new Error(`${id} 没有拿到对得上的导语`);
    }
}

async function main() {
    await check('toranoana');
    await check('k-manga');
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
