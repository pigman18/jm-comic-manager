'use strict';

/**
 * 确认新映射源的搜索能把已知标题对上 d_755643，并且它们不出现在详情 tab。
 * 用法：node test/probe-extra-sources.js
 */

const {matchTitle} = require('../packages/core/src/scrapers/normalize');
const scrapers = require('../packages/core/src/scrapers');

const TITLE = '女友達3人と海の家でアルバイトしたら真夏の開放感にヤラれて大乱交してしまいました2';
const CODE = 'd_755643';

async function main() {
    const visible = scrapers.listSources().map((s) => s.id);
    const resolvers = scrapers.listResolvers().map((s) => s.id);
    console.log(JSON.stringify({visible, resolvers}));
    if (visible.some((id) => id.startsWith('wew-') || id === 'hitomi-manga-dojin')) {
        throw new Error('映射源不应出现在详情源列表');
    }
    for (const id of resolvers) {
        const found = await scrapers.searchByTitle(id, TITLE);
        let best = null;
        for (const cand of found.results || []) {
            const m = matchTitle(TITLE, cand.title || '');
            if (!m || m.score < 0.88) continue;
            if (!best || m.score > best.score) best = {...m, cand};
        }
        console.log(JSON.stringify({
            id,
            results: (found.results || []).length,
            code: best?.cand?.code || '',
            score: best?.score || 0,
            title: (best?.cand?.title || '').slice(0, 60),
        }));
        if (!best || best.cand.code !== CODE) {
            throw new Error(`${id} 没有把标题对上 ${CODE}`);
        }
    }
    const record = await scrapers.scrapeByCode('hitomi-dojin', CODE);
    const matched = matchTitle(TITLE, record.title || '');
    console.log(JSON.stringify({
        step: 'by-code',
        code: record.code,
        score: matched?.score || 0,
        synopsis: (record.synopsis || '').length,
    }));
    if (!matched || matched.score < 0.88 || !(record.synopsis || '').trim()) {
        throw new Error('hitomi 按品番没有拿到对得上的简介');
    }
    const review = await scrapers.scrapeByCode('doujinshi-review', CODE);
    const reviewMatch = matchTitle(TITLE, review?.title || '');
    console.log(JSON.stringify({
        step: 'review',
        code: review?.code || '',
        score: reviewMatch?.score || 0,
        synopsis: (review?.synopsis || '').length,
    }));
    if (!reviewMatch || reviewMatch.score < 0.88 || (review?.synopsis || '').length < 80) {
        throw new Error('同人誌レビュー没有拿到对得上的あらすじ');
    }
    const missing = await scrapers.scrapeByCode('doujinshi-review', 'd_228046');
    if (missing) throw new Error('没有评论的品番不应返回正文');
    console.log(JSON.stringify({ok: true}));
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
