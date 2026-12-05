'use strict';

/**
 * 源：ec.toranoana.jp（とらのあな）
 *
 * 实测：
 *  - 直连域名解析失败，本机代理可以打开
 *  - /tora_r/ec/app/catalog/list?searchWord=日文标题 的商品链接文字就是作品名
 *  - 商品页 .product-detail-comment 是圈子介绍和工作人员导语
 *  - 太长的标题有时整页 404，这时记为空，不改用更短的词再搜，避免搜到前一卷
 */

const cheerio = require('cheerio');
const {createFetcher} = require('../http');

const BASE = 'https://ec.toranoana.jp';
const fetchPage = createFetcher({concurrency: 1, delayMs: 600, timeout: 30000, retries: 1});

function absUrl(href) {
    if (!href) return '';
    if (href.startsWith('http')) return href;
    return `${BASE}${href.startsWith('/') ? '' : '/'}${href}`;
}

async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};
    const url = `${BASE}/tora_r/ec/app/catalog/list?searchWord=${encodeURIComponent(q)}`;
    let page;
    try {
        page = await fetchPage(url);
    } catch (error) {
        if (error?.response?.status === 404) return {url, results: []};
        throw error;
    }
    const $ = cheerio.load(page.body || '');
    const results = [];
    const seen = new Set();
    $('a[href*="/ec/item/"]').each((_, el) => {
        const href = ($(el).attr('href') || '').trim();
        const id = (href.match(/\/item\/(\d+)/) || [])[1];
        const title = ($(el).text() || '').replace(/\s+/g, ' ').trim();
        if (!id || seen.has(id) || title.length < 4) return;
        seen.add(id);
        results.push({url: absUrl(href.split('?')[0]), title, code: ''});
    });
    return {url, results: results.slice(0, 20)};
}

function parse(page) {
    const $ = cheerio.load(page.body || '');
    const title = $('h1').first().text().replace(/\s+/g, ' ').trim();
    const synopsis = $('.product-detail-comment').first().text().replace(/\s+/g, ' ').trim();
    return {
        source: 'toranoana',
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
    id: 'toranoana',
    label: 'とらのあな',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'blurb',
        byCode: false,
        enumerate: 'none',
        search: 'title',
    },
    rateLimit: {concurrency: 1, delayMs: 600},
    description: '按日文标题搜同人商店的商品页，取圈子介绍和导语。直连解析失败时走本机代理。',
    fields: [],
    searchByTitle,
    byUrl,
    fetchPage,
    parse,
};
