'use strict';

/**
 * 源：FANZA 同人商品页（按 d_ 品番直取）
 *
 * hitomi-dojin 是 FANZA 商品说明的第三方镜像，镜像页经常 404；
 * 但只要品番还在，FANZA 商品页本身通常仍有「作品コメント」。
 *
 * 只走详情页，不走搜索页：FANZA 的 /dc/doujin/-/search/ 已被 robots.txt 禁止。
 * 访问需要年龄确认状态；地区受限时尝试本机已开着的代理。
 */

const cheerio = require('cheerio');
const {createFetcher, htmlToText, normalizeWhitespace, detectLocalProxy} = require('../http');

const BASE = 'https://www.dmm.co.jp';
const fetchPage = createFetcher({concurrency: 1, delayMs: 1000, timeout: 30000, retries: 1});
const HEADERS = {
    'Accept-Language': 'ja,en;q=0.8',
    'Cookie': 'age_check_done=1',
    'Referer': `${BASE}/dc/doujin/`,
};

function parseJsonLdProduct($) {
    const scripts = $('script[type="application/ld+json"]').toArray();
    for (const el of scripts) {
        const raw = $(el).contents().text().trim();
        if (!raw.includes('"Product"')) continue;
        try {
            const data = JSON.parse(raw);
            if (data && data['@type'] === 'Product') return data;
        } catch {
            // 保持和 hitomi 源一致的宽松兜底
        }
    }
    return null;
}

function blocked(body) {
    return /年齢認証|お住まいの地域からご利用|age verification/i.test(String(body || ''));
}

function parse(page) {
    const body = String(page.body || '');
    if (blocked(body)) throw new Error('fanza: 需要年龄确认或当前地区不可用');

    const $ = cheerio.load(body);
    const ld = parseJsonLdProduct($);
    const url = String(page.url || '');
    const code = (ld && String(ld.sku || '').match(/d_\d+/)?.[0]) ||
        (url.match(/cid=(d_\d+)/) || [])[1] || '';
    const title = (ld && String(ld.name || '').trim()) ||
        ($('h1').first().text() || '').replace(/\s+/g, ' ').trim();
    const section = $('.m-productSummary').first();
    let synopsis = '';
    if (section.length) {
        const clone = section.clone();
        clone.find('h1,h2,h3,h4').remove();
        synopsis = normalizeWhitespace(htmlToText(clone.html() || ''))
            .replace(/^作品コメント\s*/u, '')
            .trim();
    }
    const canonical = ($('link[rel="canonical"]').attr('href') || url).trim();
    return {
        source: 'fanza-doujin',
        code,
        url: canonical,
        title,
        titleJa: title,
        circle: (ld && ld.brand && ld.brand.name) || '',
        image: Array.isArray(ld?.image) ? String(ld.image[0] || '') : String(ld?.image || ''),
        synopsis,
        synopsisType: synopsis.length >= 120 ? 'full' : synopsis ? 'blurb' : 'none',
        lang: 'ja',
        related: [],
    };
}

async function fetchDetail(code) {
    const c = String(code || '').trim();
    if (!/^d_\d+$/.test(c)) throw new Error('fanza: 品番格式应为 d_xxxxx');

    const url = `${BASE}/dc/doujin/-/detail/=/cid=${c}/`;
    let page = await fetchPage(url, {headers: HEADERS});
    if (blocked(page.body)) {
        const localProxy = await detectLocalProxy();
        if (localProxy) page = await fetchPage(url, {headers: HEADERS, proxy: localProxy});
    }
    if (blocked(page.body)) {
        throw new Error('fanza: 当前网络无法访问（需要可用的日本地区代理）');
    }
    return parse(page);
}

module.exports = {
    id: 'fanza-doujin',
    label: 'FANZA（品番兜底）',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'full',
        byCode: true,
        enumerate: 'none',
        search: 'none',
    },
    rateLimit: {concurrency: 1, delayMs: 1000},
    description: '按 d_ 品番读取 FANZA 同人商品页的「作品コメント」；用于 hitomi 镜像 404 时兜底，不抓搜索页。',
    fields: [],
    byCode: fetchDetail,
    fetchPage,
    parse,
};
