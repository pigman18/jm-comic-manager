'use strict';

/**
 * 源：raw0105.wew.jp / comic2026.wew.jp（「エロ漫画raw」镜像）
 *
 * 页面特征：
 *  - 每个品番一页：/dmm-item/d_755643/
 *  - 页面是「看漫入口」，正文只有 FAQ 和「ストーリー性を重視する方」这类套话，**没有剧情简介**
 *  - 但页头页尾的「関連作品」是 品番 + 日文标题 的密集列表，可作为「标题 → 品番」的映射入口
 *
 * 站内搜索 `/?s=标题` 匿名可用，结果链接是「品番 + 日文标题」。
 * 所以这个源在刮削器里的定位是内部映射源（synopsis=none），不进详情 tab。
 */

const cheerio = require('cheerio');
const {createFetcher} = require('../http');

function createSource({id, label, baseUrl}) {
    const fetchPage = createFetcher({concurrency: 3, delayMs: 200, timeout: 30000, retries: 1});

    function parse(page) {
        const $ = cheerio.load(page.body);
        const code = (page.url.match(/\/dmm-item\/(d_\d+)\//) || [])[1] || '';
        const rawTitle = ($('title').text() || '').trim();
        const title = rawTitle
            .replace(/^【エロ漫画raw】/, '')
            // 站点后缀有「- 無料…」「｜｜無料エロ漫画hentai」两种写法，统一截掉
            .replace(/\s*[-–—|｜]+\s*[^|｜]*$/, '')
            .trim();
        const related = [];
        const seen = new Set();
        $('a[href*="/dmm-item/d_"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const c = (href.match(/\/dmm-item\/(d_\d+)\//) || [])[1];
            if (!c || c === code || seen.has(c)) return;
            const t = ($(el).text() || '').replace(/^【エロ漫画raw】/, '').trim();
            if (!t) return;
            seen.add(c);
            related.push({code: c, title: t});
        });
        return {
            source: id,
            code,
            url: page.url,
            title,
            titleJa: title,
            synopsis: '',
            synopsisType: 'none',
            lang: 'ja',
            related: related.slice(0, 30),
        };
    }

    /** sitemap-dmm-items-N.xml，每份约 1 万条（按 WordPress 默认 1000/页 分批） */
    async function enumerate({max = 5000, pages} = {}) {
        const list = [];
        const pageNos = Array.isArray(pages) && pages.length ? pages : [1, 2, 3, 4, 5, 6];
        for (const n of pageNos) {
            if (list.length >= max) break;
            let page;
            try {
                page = await fetchPage(`${baseUrl}/sitemap-dmm-items-${n}.xml`);
            } catch {
                continue;
            }
            const urls = [...page.body.matchAll(new RegExp(`<loc>(${baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/dmm-item\\/(d_\\d+)\\/)<\\/loc>`, 'g'))];
            for (const m of urls) {
                if (list.length >= max) break;
                list.push({code: m[2], url: m[1]});
            }
            if (!urls.length) break;
        }
        return list;
    }

    async function byCode(code) {
        const c = String(code || '').trim();
        if (!/^d_\d+$/.test(c)) throw new Error(id + ': 品番格式应为 d_xxxxx');
        return parse(await fetchPage(`${baseUrl}/dmm-item/${c}/`));
    }

    /** 搜索页链接形如「d_755643 【漫画raw】标题 発売日: …」 */
    async function searchByTitle(query) {
        const q = String(query || '').trim();
        if (!q) return {url: '', results: []};
        const url = `${baseUrl}/?s=${encodeURIComponent(q)}`;
        const page = await fetchPage(url);
        const $ = cheerio.load(page.body);
        const results = [];
        const seen = new Set();
        $('a[href*="/dmm-item/d_"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const code = (href.match(/\/dmm-item\/(d_\d+)\//) || [])[1];
            if (!code || seen.has(code)) return;
            const title = ($(el).text() || '')
                .replace(/\s+/g, ' ')
                .trim()
                .replace(/^d_\d+\s*/, '')
                .replace(/^【[^】]+】\s*/, '')
                .replace(/\s*発売日[:：].*$/, '')
                .trim();
            if (title.length < 4) return;
            seen.add(code);
            results.push({code, title, url: `${baseUrl}/dmm-item/${code}/`});
        });
        return {url, results: results.slice(0, 20)};
    }

    return {
        id,
        label,
        baseUrl,
        internal: true,
        capabilities: {
            synopsis: 'none',
            byCode: true,
            enumerate: 'sitemap',
            search: 'title',
        },
        rateLimit: {concurrency: 3, delayMs: 200},
        description: '每品番一页但没有剧情简介。站内搜索能把日文标题换成品番，只给其他源直取用。',
        fields: [],
        enumerate,
        byCode,
        searchByTitle,
        fetchPage,
        parse,
    };
}

module.exports = {
    createSource,
    raw0105: createSource({id: 'wew-raw0105', label: 'raw0105.wew.jp', baseUrl: 'https://raw0105.wew.jp'}),
    comic2026: createSource({id: 'wew-comic2026', label: 'comic2026.wew.jp', baseUrl: 'https://comic2026.wew.jp'}),
};
