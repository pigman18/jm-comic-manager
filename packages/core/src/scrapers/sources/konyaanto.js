'use strict';

/**
 * 源：deman.konyaanto.net（今夜あんてな）
 *
 * 实测（d_228046）：
 *  - 主题的 ?s= 搜索不看查询词，会返回最新文章，不能用
 *  - WordPress 接口 /wp-json/wp/v2/posts?search= 能按日文标题和品番搜到文章
 *  - 正文在第一篇文章的 <p> 里，到「《収録内容》」为止是导语；后面的「傾向」列表是套话，不收
 */

const cheerio = require('cheerio');
const {createFetcher, htmlToText} = require('../http');

const BASE = 'https://deman.konyaanto.net';
const fetchPage = createFetcher({concurrency: 2, delayMs: 400, timeout: 30000, retries: 1});

function plain(value) {
    return htmlToText(String(value || '')).replace(/\s+/g, ' ').trim();
}

function parse(page) {
    const $ = cheerio.load(page.body || '');
    const article = $('article').first();
    const h1 = plain(article.find('h1').text() || $('h1').first().text());
    const code = (h1.match(/d_\d+/) || [])[0] || '';
    const title = h1
        .replace(/（[^）]*）|\([^)]*\)/g, ' ')
        .replace(/d_\d+.*/, '')
        .replace(/\s+/g, ' ')
        .trim();
    const lines = [];
    article.find('p').each((_, el) => {
        const text = plain($(el).text());
        if (!text) return;
        if (text.includes('収録内容') || text.includes('の傾向')) return false;
        if (/^\d{4}\/\d{1,2}\/\d{1,2}/.test(text)) return;
        if (h1 && h1.includes(text)) return;
        lines.push(text);
    });
    const synopsis = lines.join('\n').trim();
    return {
        source: 'konyaanto',
        code,
        url: page.url,
        title: title || h1,
        titleJa: title || h1,
        synopsis,
        synopsisType: synopsis ? 'blurb' : 'none',
        lang: 'ja',
        related: [],
    };
}

async function searchApi(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};
    const url = `${BASE}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=5`;
    const page = await fetchPage(url, {headers: {Accept: 'application/json'}});
    let rows = [];
    try {
        const data = JSON.parse(page.body || '[]');
        rows = Array.isArray(data) ? data : [];
    } catch {
        return {url, results: []};
    }
    const results = [];
    const seen = new Set();
    for (const row of rows) {
        const link = String(row?.link || '').trim();
        const title = plain(row?.title?.rendered || '');
        const code = (title.match(/d_\d+/) || [])[0] || '';
        if (!link || !title || seen.has(link)) continue;
        seen.add(link);
        results.push({url: link, title, code});
    }
    return {url, results};
}

async function searchByTitle(query) {
    return searchApi(query);
}

async function byCode(code) {
    const c = String(code || '').trim();
    if (!/^d_\d+$/.test(c)) throw new Error('konyaanto: 品番格式应为 d_xxxxx');
    const found = await searchApi(c);
    const hit = (found.results || []).find((row) => row.code === c);
    if (!hit) return null;
    return parse(await fetchPage(hit.url));
}

async function byUrl(url) {
    return parse(await fetchPage(url));
}

module.exports = {
    id: 'konyaanto',
    label: '今夜あんてな',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'blurb',
        byCode: true,
        enumerate: 'none',
        search: 'title',
    },
    rateLimit: {concurrency: 2, delayMs: 400},
    description: '用站点的文章接口按日文标题检索。正文只取「収録内容」之前的导语，不是完整作品内容。',
    fields: [],
    searchByTitle,
    byCode,
    byUrl,
    fetchPage,
    parse,
};
