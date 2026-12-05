'use strict';

/**
 * 源：MangaDex（https://mangadex.org）
 *
 * 使用官方公开 API：
 *  - /manga?title=...&limit=10
 *  - /manga/{uuid}
 *
 * MangaDex 的 title/altTitles 是多语言对象，很多条目的日文名只在 altTitles 里。
 * 因此搜索时把各语言别名逐条返回，让现有标题匹配器自己选择。
 * 读接口不需要鉴权；官方要求合理限流，这里按 300ms 间隔串行请求。
 */

const {createFetcher, htmlToText, normalizeWhitespace} = require('../http');

const BASE = 'https://mangadex.org';
const API = 'https://api.mangadex.org';
const CONTENT_RATINGS = ['safe', 'suggestive', 'erotica', 'pornographic'];
const fetchPage = createFetcher({concurrency: 1, delayMs: 300, timeout: 30000, retries: 1});

function parseJson(page) {
    try {
        return JSON.parse(page.body || '{}');
    } catch {
        return null;
    }
}

function cleanTitle(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
}

function languageRank(language) {
    const lang = String(language || '').toLowerCase();
    if (lang === 'ja') return 0;
    if (lang.startsWith('ja-')) return 1;
    if (lang === 'zh' || lang.startsWith('zh-')) return 2;
    return 3;
}

function titleCandidates(attributes) {
    const items = [];
    const seen = new Set();
    const add = (value, language) => {
        const title = cleanTitle(value);
        if (!title || seen.has(title)) return;
        seen.add(title);
        items.push({title, language: String(language || '')});
    };

    for (const [language, value] of Object.entries(attributes?.title || {})) add(value, language);
    for (const alt of Array.isArray(attributes?.altTitles) ? attributes.altTitles : []) {
        for (const [language, value] of Object.entries(alt || {})) add(value, language);
    }

    items.sort((a, b) => languageRank(a.language) - languageRank(b.language));
    return items.map((item) => item.title);
}

function pickDescription(attributes) {
    const descriptions = attributes?.description && typeof attributes.description === 'object'
        ? attributes.description
        : {};
    const localized = ['zh', 'zh-hk', 'zh-hans', 'zh-hant', 'ja']
        .map((language) => ({
            language,
            text: String(descriptions[language] || '').trim(),
        }))
        .filter((item) => item.text)
        .sort((a, b) => b.text.length - a.text.length)[0];
    if (localized) return localized;

    const english = String(descriptions.en || '').trim();
    if (english) return {language: 'en', text: english};

    const fallback = Object.entries(descriptions)
        .map(([language, text]) => ({language, text: String(text || '').trim()}))
        .filter((item) => item.text)
        .sort((a, b) => b.text.length - a.text.length)[0];
    return fallback || {language: '', text: ''};
}

function detectLanguage(text) {
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
    return 'en';
}

function parseManga(row) {
    if (!row || !row.id || !row.attributes) throw new Error('mangadex: 返回结果缺少漫画信息');

    const attributes = row.attributes;
    const aliases = titleCandidates(attributes);
    const title = aliases[0] || cleanTitle(Object.values(attributes.title || {})[0]) || '';
    const picked = pickDescription(attributes);
    const synopsis = normalizeWhitespace(htmlToText(picked.text));
    const quality = synopsis.length >= 120 ? 'full' : synopsis ? 'blurb' : 'none';

    return {
        source: 'mangadex',
        code: String(row.id),
        url: `${BASE}/title/${row.id}`,
        title,
        titleJa: title,
        circle: '',
        synopsis,
        synopsisType: quality,
        lang: picked.language ? String(picked.language).startsWith('zh') ? 'zh' : picked.language : detectLanguage(synopsis),
        related: [],
    };
}

function searchUrl(query) {
    const url = new URL(`${API}/manga`);
    url.searchParams.set('title', query);
    url.searchParams.set('limit', '10');
    url.searchParams.set('order[relevance]', 'desc');
    for (const rating of CONTENT_RATINGS) url.searchParams.append('contentRating[]', rating);
    return url.toString();
}

async function fetchManga(id) {
    const page = await fetchPage(`${API}/manga/${encodeURIComponent(String(id))}`, {
        headers: {Accept: 'application/json', 'User-Agent': 'jm-comic-manager/1.2'},
    });
    const data = parseJson(page);
    if (!data || !data.data) throw new Error(`mangadex: 读取漫画失败（HTTP ${page.status}）`);
    return data.data;
}

async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};

    const url = searchUrl(q);
    const page = await fetchPage(url, {
        headers: {Accept: 'application/json', 'User-Agent': 'jm-comic-manager/1.2'},
    });
    const data = parseJson(page);
    if (!data || !Array.isArray(data.data)) {
        throw new Error(`mangadex: 搜索失败（HTTP ${page.status}）`);
    }

    const results = [];
    const seen = new Set();
    for (const row of data.data) {
        const apiUrl = `${API}/manga/${encodeURIComponent(String(row.id))}`;
        for (const title of titleCandidates(row.attributes || {})) {
            const key = `${row.id}\u0000${title}`;
            if (seen.has(key)) continue;
            seen.add(key);
            results.push({
                url: apiUrl,
                code: String(row.id),
                title,
            });
            if (results.length >= 30) break;
        }
        if (results.length >= 30) break;
    }
    return {url, results};
}

async function byUrl(url) {
    const match = String(url || '').match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    if (!match) throw new Error('mangadex: URL 中没有漫画 UUID');
    return parseManga(await fetchManga(match[1]));
}

module.exports = {
    id: 'mangadex',
    label: 'MangaDex（官方 API）',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'blurb',
        byCode: false,
        enumerate: 'none',
        search: 'title',
    },
    rateLimit: {concurrency: 1, delayMs: 300},
    description: '使用 MangaDex 官方公开 API，按标题和多语言别名检索；简介语言随条目变化，通常为英文，部分含日文/中文。',
    fields: [],
    searchByTitle,
    byUrl,
    fetchPage,
    parse: (page) => parseManga(parseJson(page)?.data || {}),
};
