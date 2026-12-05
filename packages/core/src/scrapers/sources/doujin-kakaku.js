'use strict';

/**
 * 源：doujin-kakaku.com
 *
 * 实测（お隣の贄…）：
 *  - /search?q=日文标题 会列出 /work/d_xxxxx/，链接文字是作品名
 *  - 作品页是价格比较，没有剧情正文
 *
 * 只做内部映射：标题 → 品番。不出现在详情 tab。
 */

const cheerio = require('cheerio');
const {createFetcher} = require('../http');

const BASE = 'https://doujin-kakaku.com';
const fetchPage = createFetcher({concurrency: 2, delayMs: 400, timeout: 30000, retries: 1});

async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};
    const url = `${BASE}/search?q=${encodeURIComponent(q)}`;
    const page = await fetchPage(url);
    const $ = cheerio.load(page.body || '');
    const results = [];
    const seen = new Set();
    $('a[href*="/work/d_"]').each((_, el) => {
        const href = $(el).attr('href') || '';
        const code = (href.match(/\/work\/(d_\d+)\//) || [])[1];
        if (!code || seen.has(code)) return;
        const title = ($(el).text() || '').replace(/\s+/g, ' ').trim();
        if (title.length < 4) return;
        seen.add(code);
        const abs = href.startsWith('http') ? href : `${BASE}${href.startsWith('/') ? '' : '/'}${href}`;
        results.push({code, title, url: abs});
    });
    return {url, results: results.slice(0, 20)};
}

module.exports = {
    id: 'doujin-kakaku',
    label: '同人価格',
    baseUrl: BASE,
    internal: true,
    capabilities: {
        synopsis: 'none',
        byCode: false,
        enumerate: 'none',
        search: 'title',
    },
    rateLimit: {concurrency: 2, delayMs: 400},
    description: '按日文标题搜到品番。作品页没有简介，只用来把标题换成品番。',
    fields: [],
    searchByTitle,
    fetchPage,
};
