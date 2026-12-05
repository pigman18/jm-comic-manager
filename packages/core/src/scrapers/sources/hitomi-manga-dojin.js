'use strict';

/**
 * 源：hitomi-manga-dojin.com（hitomi無料エロ漫画貯蔵庫）
 *
 * 实测（d_755643）：
 *  - 作品页是 /works/d_xxxxx/，标题在 <title> / <h1>，没有「作品紹介」或「あらすじ」
 *  - 搜索 ?s= 的结果卡片用封面 alt 带日文标题，href 里有品番
 *  - 结果里会混入其他品番，调用方必须再用标题打分，不能拿第一条
 *
 * 只做内部映射：标题 → 品番。不写简介，不出现在详情 tab。
 */

const cheerio = require('cheerio');
const {createFetcher} = require('../http');

const BASE = 'https://hitomi-manga-dojin.com';
const fetchPage = createFetcher({concurrency: 2, delayMs: 300, timeout: 30000, retries: 1});

async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};
    const url = `${BASE}/?s=${encodeURIComponent(q)}`;
    const page = await fetchPage(url);
    const $ = cheerio.load(page.body);
    const results = [];
    const seen = new Set();
    $('a[href*="/works/d_"]').each((_, el) => {
        const href = $(el).attr('href') || '';
        const code = (href.match(/\/works\/(d_\d+)\//) || [])[1];
        if (!code || seen.has(code)) return;
        const title = ($(el).find('img').attr('alt') || '')
            .replace(/\s*の表紙\s*$/, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (title.length < 4) return;
        seen.add(code);
        const abs = href.startsWith('http') ? href : `${BASE}${href.startsWith('/') ? '' : '/'}${href}`;
        results.push({code, title, url: abs});
    });
    return {url, results: results.slice(0, 20)};
}

module.exports = {
    id: 'hitomi-manga-dojin',
    label: 'hitomi貯蔵庫',
    baseUrl: BASE,
    internal: true,
    capabilities: {
        synopsis: 'none',
        byCode: false,
        enumerate: 'none',
        search: 'title',
    },
    rateLimit: {concurrency: 2, delayMs: 300},
    description: '搜索结果的封面 alt 带日文标题和品番。作品页没有简介，只用来把标题换成品番。',
    fields: [],
    searchByTitle,
    fetchPage,
};
