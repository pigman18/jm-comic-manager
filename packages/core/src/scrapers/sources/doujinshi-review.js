'use strict';

/**
 * 源：doujinshi-review.com（同人誌レビュー）
 *
 * 实测（d_755643）：
 *  - 地址固定为 /review/d_xxxxx/，表格「作品名」是完整日文标题
 *  - 「あらすじ」到下一节之间是导语，约四百字
 *  - 主题搜索 ?s= 忽略查询词，接口 /wp-json 也是 404，不能按标题搜
 *  - d_228046 这种没有评论的品番直接 404
 *
 * 只在已经有品番时拉取。没有这篇评论就当没找到，不当成连接失败。
 */

const cheerio = require('cheerio');
const {createFetcher} = require('../http');

const BASE = 'https://doujinshi-review.com';
const fetchPage = createFetcher({concurrency: 2, delayMs: 400, timeout: 30000, retries: 1});

function cell($, label) {
    let value = '';
    $('tr').each((_, el) => {
        const cells = $(el).find('th,td').toArray().map((cell) => $(cell).text().replace(/\s+/g, ' ').trim());
        if (cells[0] === label) value = cells[1] || '';
    });
    return value;
}

function synopsisOf($) {
    let text = '';
    $('h2').each((_, el) => {
        if (!$(el).text().includes('あらすじ')) return;
        const chunks = [];
        let node = $(el).next();
        while (node.length && !/^h2$/i.test(node[0].tagName || '')) {
            const line = node.text().replace(/\s+/g, ' ').trim();
            if (line && !/^見本画像/.test(line)) chunks.push(line);
            node = node.next();
        }
        text = chunks.join('\n').trim();
        return false;
    });
    return text;
}

function parse(page) {
    const $ = cheerio.load(page.body || '');
    const title = cell($, '作品名');
    const code = cell($, '品番') || ((page.url.match(/\/(d_\d+)\/?/) || [])[1] || '');
    const synopsis = synopsisOf($);
    return {
        source: 'doujinshi-review',
        code,
        url: page.url,
        title,
        titleJa: title,
        synopsis,
        synopsisType: synopsis ? 'blurb' : 'none',
        lang: 'ja',
        related: [],
    };
}

async function byCode(code) {
    const c = String(code || '').trim();
    if (!/^d_\d+$/.test(c)) throw new Error('doujinshi-review: 品番格式应为 d_xxxxx');
    try {
        return parse(await fetchPage(`${BASE}/review/${c}/`));
    } catch (error) {
        if (error?.response?.status === 404) return null;
        throw error;
    }
}

module.exports = {
    id: 'doujinshi-review',
    label: '同人誌レビュー',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'blurb',
        byCode: true,
        enumerate: 'none',
        search: 'none',
    },
    rateLimit: {concurrency: 2, delayMs: 400},
    description: '用品番打开评论页，只取「あらすじ」一节。不能按标题搜索。没有这篇评论就记为空。',
    fields: [],
    byCode,
    fetchPage,
    parse,
};
