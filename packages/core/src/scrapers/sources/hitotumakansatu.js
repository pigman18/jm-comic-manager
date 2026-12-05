'use strict';

/**
 * 源：hitotumakansatu.net（無料エロ漫画ツマグイ）
 *
 * 页面特征：
 *  - 页标题就是「作品名(d_xxxxx) | 無料エロ漫画ツマグイ」，品番可直接从 <title> 取
 *  - 正文里有「…の無料試し読み」后面一段导语，是编辑改写的介绍（blurb），不是完整作品内容
 *  - 页尾有按社团名聚合的索引，可枚举全部文章（post-sitemap1..3，约 2,122 篇）
 *
 * 能力：枚举、按品番无法直取（文章 URL 是数字 ID）；简介只能算 blurb。
 */

const cheerio = require('cheerio');
const {createFetcher, htmlToText} = require('../http');

const BASE = 'https://hitotumakansatu.net';
const fetchPage = createFetcher({concurrency: 2, delayMs: 400, timeout: 30000, retries: 1});

function parse(page) {
    const $ = cheerio.load(page.body);
    const rawTitle = ($('title').text() || '').trim();
    const code = (rawTitle.match(/\((d_\d+)\)/) || [])[1] || '';
    const title = rawTitle.replace(/\s*\|.*$/, '').replace(/\((d_\d+)\)\s*/g, '').trim();

    const text = htmlToText($('body').html() || '');
    let synopsis = '';
    // 新模板：导语是「詳細はこちらから(FANZA)」按钮前一段 <p>
    const detailP = $('p').filter((_, el) => $(el).text().includes('詳細はこちら')).first();
    if (detailP.length) {
        synopsis = detailP.prev().text().replace(/\s+/g, ' ').trim();
    }
    // 旧模板兜底：「…の無料試し読み」后面的导语
    if (!synopsis) {
        const start = text.indexOf('無料試し読み');
        if (start >= 0) {
            const rest = text.slice(start + '無料試し読み'.length);
            const end = rest.search(/↓↓↓|本編完全版を読む/);
            synopsis = (end >= 0 ? rest.slice(0, end) : rest.slice(0, 600)).trim();
        }
    }
    const canonical = ($('link[rel="canonical"]').attr('href') || page.url).trim();
    return {
        source: 'hitotumakansatu',
        code,
        url: canonical,
        title,
        titleJa: title,
        synopsis,
        synopsisType: synopsis.length >= 120 ? 'blurb' : synopsis ? 'blurb' : 'none',
        lang: 'ja',
        related: [],
    };
}

async function enumerate({max = 1000, pages} = {}) {
    const list = [];
    const pageNos = Array.isArray(pages) && pages.length ? pages : [1, 2, 3, 4];
    for (const n of pageNos) {
        if (list.length >= max) break;
        let page;
        try {
            page = await fetchPage(`${BASE}/post-sitemap${n}.xml`);
        } catch {
            continue;
        }
        const urls = [...page.body.matchAll(/<loc>(https:\/\/hitotumakansatu\.net\/\d+\/)<\/loc>/g)].map((m) => m[1]);
        for (const url of urls) {
            if (list.length >= max) break;
            list.push({code: '', url});
        }
        if (!urls.length) break;
    }
    return list;
}

async function byUrl(url) {
    return parse(await fetchPage(url));
}

/**
 * 站内搜索：WordPress 的 ?s= 查询。
 * 搜索页本身能 200，但很多标题确实没被收录；解析结果卡片里的文章链接，
 * 用标题相似度在调用方二次确认，避免把导航/标签页当成命中。
 */
async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};
    const url = `${BASE}/?s=${encodeURIComponent(q)}`;
    const page = await fetchPage(url);
    const $ = cheerio.load(page.body);
    const bodyText = htmlToText($('body').html() || '');
    if (/NOT FOUND|投稿が見つかりませんでした/.test(bodyText)) {
        return {url, results: []};
    }
    const results = [];
    const seen = new Set();
    const skip = /\/tag\/|\/category\/|容姿から探す|プレイ内容から探す|ｼﾁｭｴｰｼｮﾝ|privacy|contact|お問い合わせ|^https:\/\/hitotumakansatu\.net\/$/;
    $('a').each((_, el) => {
        const href = ($(el).attr('href') || '').trim();
        const text = ($(el).text() || '').replace(/\s+/g, ' ').trim();
        if (!href.includes('hitotumakansatu.net/') || skip.test(href)) return;
        if (text.length < 4 || seen.has(href)) return;
        seen.add(href);
        results.push({url: href, title: text, code: ''});
    });
    return {url, results: results.slice(0, 20)};
}

module.exports = {
    id: 'hitotumakansatu',
    label: '無料エロ漫画ツマグイ（hitotumakansatu）',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'blurb',
        byCode: false,
        enumerate: 'sitemap',
        search: 'title',
    },
    rateLimit: {concurrency: 2, delayMs: 400},
    description: '标题即「作品名(d_xxxxx)」，正文只有编辑改写的导语，能当摘要用，不能按品番直取。',
    fields: [],
    enumerate,
    byCode: null,
    byUrl,
    searchByTitle,
    fetchPage,
    parse,
};
