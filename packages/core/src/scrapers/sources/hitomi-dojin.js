'use strict';

/**
 * 源：hitomi-dojin.com（「hitomi無料エロ漫画 RAW」）
 *
 * 页面特征：
 *  - 每个作品一页，URL 就是 FANZA 品番：/d_755643/
 *  - <head> 里有 schema.org Product 的 JSON-LD：name / sku(品番) / brand(社团) / image
 *  - 正文「📖 作品紹介」是完整作品内容（转自 FANZA），以 blockquote 承载，到「🖼️ サンプル画像」结束
 *  - 页尾「📚 関連作品」是一组 品番 + 日文标题，可当作目录扩散入口
 *
 * 能力：按品番直取、sitemap 枚举、标题搜索不可靠（站内搜索返回固定最新作品）。
 */

const cheerio = require('cheerio');
const {createFetcher, htmlToText} = require('../http');

const BASE = 'https://hitomi-dojin.com';
const fetchPage = createFetcher({concurrency: 3, delayMs: 250, timeout: 45000, retries: 1});

function parseJsonLdProduct($) {
    const scripts = $('script[type="application/ld+json"]').toArray();
    for (const el of scripts) {
        const raw = $(el).contents().text().trim();
        if (!raw.includes('"Product"')) continue;
        try {
            const data = JSON.parse(raw);
            if (data && data['@type'] === 'Product') return data;
        } catch {
            // 有些页面的 JSON-LD 末尾带注释，退化为宽松提取
            const name = raw.match(/"name"\s*:\s*"([^"]+)"/);
            const sku = raw.match(/"sku"\s*:\s*"([^"]+)"/);
            const brand = raw.match(/"brand"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]+)"/);
            if (name && sku) {
                return {name: name[1], sku: sku[1], brand: brand ? {'name': brand[1]} : null};
            }
        }
    }
    return null;
}

/** 提取「📖 作品紹介」正文：优先 blockquote，兜底取整个描述区 */
function parseSynopsis($) {
    const section = $('.fanza-description').first();
    if (section.length) {
        const quote = section.find('blockquote').first();
        if (quote.length) {
            const text = htmlToText(quote.html() || '');
            if (text) return text;
        }
        const clone = section.clone();
        clone.find('h1,h2,h3,h4,.related-products-section,p[style*="text-align:right"]').remove();
        const text = htmlToText(clone.html() || '');
        if (text) {
            return text
                .replace(/^📖\s*作品紹介\s*/u, '')
                .replace(/🖼️\s*サンプル画像[\s\S]*$/u, '')
                .trim();
        }
    }
    // 没有结构时按纯文本切：作品紹介 → サンプル
    const text = htmlToText($('body').html() || '');
    const start = text.indexOf('作品紹介');
    if (start < 0) return '';
    const end = text.indexOf('サンプル画像', start);
    return text
        .slice(start + '作品紹介'.length, end > 0 ? end : undefined)
        .replace(/^📖\s*/u, '')
        .trim();
}

/** 页尾関連作品：返回 [{code,title}]，用于目录扩散 */
function parseRelated($) {
    const out = [];
    const seen = new Set();
    $('.related-products-section a[href*="/d_"]').each((_, el) => {
        const href = $(el).attr('href') || '';
        const code = (href.match(/\/(d_\d+)\/?/) || [])[1];
        if (!code || seen.has(code)) return;
        const title = (($(el).find('img').attr('alt') || '') || $(el).text() || '').trim();
        if (!title) return;
        seen.add(code);
        out.push({code, title});
    });
    if (!out.length) {
        // 兜底：整页所有品番链接
        const html = $.html() || '';
        for (const m of html.matchAll(/href="[^"]*\/(d_\d+)\/"[^>]*>\s*([^<]{4,120})</g)) {
            if (seen.has(m[1])) continue;
            const title = m[2].trim();
            if (!title || /関連|一覧|ランキング/.test(title)) continue;
            seen.add(m[1]);
            out.push({code: m[1], title});
        }
    }
    return out.slice(0, 20);
}

function parse(page) {
    const $ = cheerio.load(page.body);
    const ld = parseJsonLdProduct($);
    const code = (ld && String(ld.sku || '').match(/d_\d+/)?.[0]) ||
        (page.url.match(/\/(d_\d+)\/?/) || [])[1] || '';
    const canonical = ($('link[rel="canonical"]').attr('href') || '').trim();
    const title = (ld && ld.name) || ($('h1').first().text() || '').trim();
    const synopsis = parseSynopsis($);
    return {
        source: 'hitomi-dojin',
        code,
        url: canonical || page.url,
        title,
        titleJa: title,
        circle: (ld && ld.brand && ld.brand.name) || '',
        image: (ld && ld.image) || '',
        synopsis,
        synopsisType: synopsis.length >= 120 ? 'full' : synopsis ? 'blurb' : 'none',
        lang: 'ja',
        related: parseRelated($),
    };
}

/** sitemap 枚举：post-sitemap1..5，每份 1000 条 */
async function enumerate({max = 1000, pages} = {}) {
    const list = [];
    const pageNos = Array.isArray(pages) && pages.length ? pages : [1, 2, 3, 4, 5, 6, 7, 8];
    for (const n of pageNos) {
        if (list.length >= max) break;
        let page;
        try {
            page = await fetchPage(`${BASE}/post-sitemap${n}.xml`);
        } catch {
            continue;
        }
        const codes = [...page.body.matchAll(/<loc>https:\/\/hitomi-dojin\.com\/(d_\d+)\/<\/loc>/g)].map((m) => m[1]);
        for (const code of codes) {
            if (list.length >= max) break;
            list.push({code, url: `${BASE}/${code}/`});
        }
        if (!codes.length) break;
    }
    return list;
}

async function byCode(code) {
    const normalized = String(code || '').trim();
    if (!/^d_\d+$/.test(normalized)) throw new Error('hitomi-dojin: 品番格式应为 d_xxxxx');
    return parse(await fetchPage(`${BASE}/${normalized}/`));
}

/** 站内搜索（实测只返回最新固定作品，命中率极低，保留接口但标注不可信） */
async function searchByTitle(title) {
    const url = `${BASE}/?s=${encodeURIComponent(title)}`;
    const page = await fetchPage(url);
    const $ = cheerio.load(page.body);
    const results = [];
    const seen = new Set();
    $('a[href*="/d_"]').each((_, el) => {
        const code = (($(el).attr('href') || '').match(/\/(d_\d+)\/?/) || [])[1];
        if (!code || seen.has(code)) return;
        const text = ($(el).text() || $(el).find('img').attr('alt') || '').trim();
        if (!text) return;
        seen.add(code);
        results.push({code, title: text, url: `${BASE}/${code}/`});
    });
    return {url, reliable: false, results: results.slice(0, 20)};
}

module.exports = {
    id: 'hitomi-dojin',
    label: 'hitomi-dojin（無料エロ漫画 RAW）',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'full',
        byCode: true,
        enumerate: 'sitemap',
        search: 'unreliable',
    },
    rateLimit: {concurrency: 3, delayMs: 250},
    description: '每作品一页，页头 JSON-LD +「作品紹介」块，正文转载自 FANZA；支持按品番直取，也可用 sitemap 枚举。',
    fields: [],
    enumerate,
    byCode,
    fetchPage,
    parse,
    searchByTitle,
};
