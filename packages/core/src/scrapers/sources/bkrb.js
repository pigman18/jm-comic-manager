'use strict';

/**
 * 源：doujin.bkrb.net
 *
 * 实测：
 *  - /search/?w=日文标题 能列出 /product/d_xxxxx/，旁边的标题和作品名一致
 *  - 作品页只有一行短标语和目录信息，没有剧情正文
 *
 * 只做内部映射：标题 → 品番。不出现在详情 tab。
 */

const cheerio = require('cheerio');
const {createFetcher} = require('../http');

const BASE = 'https://doujin.bkrb.net';
const fetchPage = createFetcher({concurrency: 2, delayMs: 400, timeout: 30000, retries: 1});

async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};
    const url = `${BASE}/search/?w=${encodeURIComponent(q)}`;
    const page = await fetchPage(url);
    const $ = cheerio.load(page.body || '');
    const results = [];
    const seen = new Set();
    $('a[href*="/product/d_"]').each((_, el) => {
        const href = $(el).attr('href') || '';
        const code = (href.match(/d_\d+/) || [])[0];
        if (!code || seen.has(code)) return;
        const title = $(el).closest('article,li,div').find('h1,h2,h3').first().text().replace(/\s+/g, ' ').trim();
        if (title.length < 4 || title === 'エロ同人') return;
        seen.add(code);
        const abs = href.startsWith('http') ? href : `${BASE}${href.startsWith('/') ? '' : '/'}${href}`;
        results.push({code, title, url: abs});
    });
    return {url, results: results.slice(0, 20)};
}

module.exports = {
    id: 'bkrb',
    label: 'bkrb',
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
