'use strict';

/**
 * JM130261：简体折回日文后，标题能对上 d_228046，あんてな能取到导语。
 * 用法：node test/probe-130261-query.js
 */

const {prepareSearchTitle, matchTitle} = require('../packages/core/src/scrapers/normalize');
const scrapers = require('../packages/core/src/scrapers');

const RAW = '[兔司姬汉化组] (C96) [ジンガイマキョウ (犬江しんすけ)] お邻の贽 再会した幼驯染の家でおきたこと。';

async function tryQuery(id, query) {
    const found = await scrapers.searchByTitle(id, query);
    const top = (found.results || []).slice(0, 3).map((c) => {
        const m = matchTitle(RAW, c.title || '');
        return {title: (c.title || '').slice(0, 40), code: c.code || '', score: m ? m.score : 0};
    });
    console.log(JSON.stringify({id, query, url: found.url, n: (found.results || []).length, top}));
}

async function main() {
    const current = prepareSearchTitle(RAW);
    const matched = matchTitle(RAW, 'お隣の贄 再会した幼馴染の家でおきたこと。');
    console.log(JSON.stringify({current, score: matched && matched.score, method: matched && matched.method}));
    if (!current.includes('贄') || !current.includes('馴')) throw new Error('简体没有折回日文');
    if (!matched || matched.score < 0.88) throw new Error('折字后标题仍对不上');
    await tryQuery('hitomi-manga-dojin', current);
    await tryQuery('doujin-kakaku', current);
    await tryQuery('konyaanto', current);
    const found = await scrapers.searchByTitle('konyaanto', current);
    const hit = (found.results || []).find((row) => row.code === 'd_228046');
    if (!hit) throw new Error('あんてな没有搜到 d_228046');
    const record = await scrapers.scrapeUrl('konyaanto', hit.url);
    const page = matchTitle(RAW, record && record.title);
    console.log(JSON.stringify({
        code: record && record.code,
        title: record && record.title,
        synopsis: String(record && record.synopsis || '').length,
        score: page && page.score,
    }));
    if (!page || page.score < 0.88 || String(record.synopsis || '').length < 80) {
        throw new Error('あんてな没有拿到对得上的导语');
    }
    if (String(record.synopsis).includes('の傾向')) throw new Error('导语混进了倾向列表');
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
