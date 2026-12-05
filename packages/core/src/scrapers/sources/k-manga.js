'use strict';

/**
 * 源：comic.k-manga.jp（まんが王国）
 *
 * 实测（お隣の贄）：
 *  - /search/word/标题 的结果链接能指到 /title/数字/pv，标题打分 0.95
 *  - 作品页 h2.book-info--desc-title 后面一块是あらすじ
 *  - 同人专页不一定有商业连载，搜不到就空着
 */

const cheerio = require('cheerio');
const {createFetcher} = require('../http');

const BASE = 'https://comic.k-manga.jp';
const fetchPage = createFetcher({concurrency: 2, delayMs: 400, timeout: 30000, retries: 1});

function absUrl(href) {
    if (!href) return '';
    if (href.startsWith('http')) return href;
    return `${BASE}${href.startsWith('/') ? '' : '/'}${href}`;
}

async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};
    const url = `${BASE}/search/word/${encodeURIComponent(q)}`;
    const page = await fetchPage(url);
    const $ = cheerio.load(page.body || '');
    const results = [];
    const seen = new Set();
    $('a[href*="/title/"]').each((_, el) => {
        const href = ($(el).attr('href') || '').trim();
        const id = (href.match(/\/title\/(\d+)/) || [])[1];
        const title = ($(el).text() || '').replace(/\s+/g, ' ').trim();
        if (!id || seen.has(id) || title.length < 4) return;
        seen.add(id);
        results.push({url: `${BASE}/title/${id}/pv`, title, code: ''});
    });
    return {url, results: results.slice(0, 20)};
}

function parse(page) {
    const $ = cheerio.load(page.body || '');
    const title = ($('title').text() || '').split('｜')[0].replace(/\s+/g, ' ').trim();
    const heading = $('h2.book-info--desc-title').filter((_, el) => {
        const text = $(el).text();
        return text.includes('あらすじ') || text.includes('ストーリー');
    }).first();
    const synopsis = heading.next().text().replace(/\s+/g, ' ').trim();
    return {
        source: 'k-manga',
        code: '',
        url: page.url,
        title,
        titleJa: title,
        synopsis,
        synopsisType: synopsis.length >= 40 ? 'blurb' : 'none',
        lang: 'ja',
        related: [],
    };
}

async function byUrl(url) {
    return parse(await fetchPage(url));
}

module.exports = {
    id: 'k-manga',
    label: 'まんが王国',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'blurb',
        byCode: false,
        enumerate: 'none',
        search: 'title',
    },
    rateLimit: {concurrency: 2, delayMs: 400},
    description: '按日文标题搜商业漫画站，取作品页的あらすじ。同人没有商业版时搜不到。',
    fields: [],
    searchByTitle,
    byUrl,
    fetchPage,
    parse,
};
