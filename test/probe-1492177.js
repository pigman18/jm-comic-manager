'use strict';

/**
 * JM1492177 用现有检索词和折成「憑」之后的标题，看各源有没有结果。
 * 用法：node test/probe-1492177.js
 */

const {matchTitle, prepareSearchTitle} = require('../packages/core/src/scrapers/normalize');
const scrapers = require('../packages/core/src/scrapers');

const RAW = '[甜族星人x我不看本子汉化] [Maritozzo (とく村长)] 引っ越し先はえっちなギャル凭きワンルーム！？ [中国翻译] [DL版]';
const BAD = '引っ越し先はえっちなギャル凭きワンルーム！？';
const FIXED = '引っ越し先はえっちなギャル憑きワンルーム！？';

async function one(id, query) {
    try {
        const found = await scrapers.searchByTitle(id, query);
        const top = (found.results || []).slice(0, 2).map((c) => ({
            title: (c.title || '').slice(0, 36),
            code: c.code || '',
            score: matchTitle(RAW, c.title || '')?.score || 0,
        }));
        console.log(JSON.stringify({id, n: (found.results || []).length, top}));
    } catch (e) {
        console.log(JSON.stringify({id, error: String(e.message || e).slice(0, 80)}));
    }
}

async function main() {
    const query = prepareSearchTitle(RAW);
    const matched = matchTitle(RAW, FIXED);
    console.log(JSON.stringify({query, score: matched && matched.score}));
    if (!query.includes('憑') || !matched || matched.score < 0.88) throw new Error('凭 没有折成 憑');
    await one('doujin-kakaku', query);
    const record = await scrapers.scrapeByCode('hitomi-dojin', 'd_791923').catch((e) => ({error: String(e.message || e)}));
    const review = await scrapers.scrapeByCode('doujinshi-review', 'd_791923').catch((e) => ({error: String(e.message || e)}));
    console.log(JSON.stringify({
        hitomi: record && record.error ? record.error.slice(0, 60) : {len: String(record && record.synopsis || '').length, score: matchTitle(RAW, record && record.title)?.score || 0},
        review: review && review.error ? review.error.slice(0, 60) : {len: String(review && review.synopsis || '').length, score: matchTitle(RAW, review && review.title)?.score || 0},
    }));
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
