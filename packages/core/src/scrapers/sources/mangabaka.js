'use strict';

/**
 * 源：MangaBaka（https://mangabaka.org）
 *
 * 使用公开 REST API，不需要鉴权：
 *  - /v1/series/search?q=日文标题&limit=5
 *  - /v1/series/{id}
 *
 * 返回结果里同时带多语言标题和 description。当前匹配器只认日文/中文字形，
 * 因此 searchByTitle 会把 titles 里的日文别名逐条返回，而不是只返回英文主标题。
 * API 搜索限流为 30 次/分钟，源内用 2 秒间隔；详情和其他请求共用这个限流器。
 */

const {createFetcher, htmlToText, normalizeWhitespace} = require('../http');

const BASE = 'https://mangabaka.org';
const API = 'https://api.mangabaka.org';
const fetchPage = createFetcher({concurrency: 1, delayMs: 2000, timeout: 60000, retries: 1});
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 80;
const recordCache = new Map();

function rememberRecord(id, record) {
    const key = String(id || '');
    if (!key) return;
    recordCache.delete(key);
    recordCache.set(key, {record, at: Date.now()});
    while (recordCache.size > CACHE_MAX) {
        recordCache.delete(recordCache.keys().next().value);
    }
}

function cachedRecord(id) {
    const key = String(id || '');
    const cached = recordCache.get(key);
    if (!cached) return null;
    if (Date.now() - cached.at > CACHE_TTL_MS) {
        recordCache.delete(key);
        return null;
    }
    return cached.record;
}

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

/** 收集可用于当前标题匹配器的标题，日文/中文别名优先 */
function titleCandidates(row) {
    const items = [];
    const seen = new Set();
    const add = (value, language) => {
        const title = cleanTitle(value);
        if (!title || seen.has(title)) return;
        seen.add(title);
        items.push({title, language: String(language || '')});
    };

    for (const item of Array.isArray(row.titles) ? row.titles : []) {
        add(item?.title, item?.language);
    }
    add(row.native_title, 'ja');
    add(row.title, 'en');

    const secondary = row.secondary_titles;
    if (secondary && typeof secondary === 'object') {
        for (const list of Object.values(secondary)) {
            for (const item of Array.isArray(list) ? list : []) add(item?.title, '');
        }
    }

    items.sort((a, b) => languageRank(a.language) - languageRank(b.language));
    return items.map((item) => item.title);
}

function detectLanguage(text) {
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
    return 'en';
}

function parseRecord(row) {
    if (!row || !row.id) throw new Error('mangabaka: 返回结果缺少 id');

    const aliases = titleCandidates(row);
    const title = aliases[0] || cleanTitle(row.title) || cleanTitle(row.native_title) || '';
    const description = typeof row.description === 'string'
        ? row.description
        : (row.description && typeof row.description.desc === 'string' ? row.description.desc : '');
    const synopsis = normalizeWhitespace(htmlToText(description));
    const quality = synopsis.length >= 120 ? 'full' : synopsis ? 'blurb' : 'none';

    return {
        source: 'mangabaka',
        code: String(row.id),
        url: String(row.canonical_url || `${BASE}/manga/${row.id}`),
        title,
        titleJa: title,
        circle: '',
        image: String(row.cover?.raw?.url || ''),
        synopsis,
        synopsisType: quality,
        lang: detectLanguage(synopsis),
        related: [],
    };
}

async function fetchSeries(id) {
    const page = await fetchPage(`${API}/v1/series/${encodeURIComponent(String(id))}`, {
        headers: {Accept: 'application/json', 'User-Agent': 'jm-comic-manager/1.2'},
    });
    const data = parseJson(page);
    if (!data || data.status !== 200 || !data.data) {
        throw new Error(`mangabaka: 读取系列失败（HTTP ${page.status}）`);
    }
    return data.data;
}

async function searchByTitle(query) {
    const q = String(query || '').trim();
    if (!q) return {url: '', results: []};

    const url = `${API}/v1/series/search?q=${encodeURIComponent(q)}&limit=5`;
    const page = await fetchPage(url, {
        headers: {Accept: 'application/json', 'User-Agent': 'jm-comic-manager/1.2'},
    });
    const data = parseJson(page);
    if (!data || data.status !== 200 || !Array.isArray(data.data)) {
        throw new Error(`mangabaka: 搜索失败（HTTP ${page.status}）`);
    }

    const results = [];
    const seen = new Set();
    for (const row of data.data) {
        const apiUrl = `${API}/v1/series/${encodeURIComponent(String(row.id))}`;
        try {
            // search 结果本身已带完整记录，缓存后 byUrl 不必再请求一次详情。
            rememberRecord(row.id, parseRecord(row));
        } catch {
            // 单条记录字段不完整时仍保留搜索候选，由 byUrl 兜底重新读取。
        }
        for (const title of titleCandidates(row)) {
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
    const text = String(url || '');
    const match = text.match(/(?:\/series\/|\/manga\/|\/novel\/)(\d+)/) ||
        text.match(/(?:^|\/)(\d+)(?:\/|$)/);
    if (!match) throw new Error('mangabaka: URL 中没有系列 id');
    return cachedRecord(match[1]) || parseRecord(await fetchSeries(match[1]));
}

module.exports = {
    id: 'mangabaka',
    label: 'MangaBaka（聚合漫画库）',
    baseUrl: BASE,
    capabilities: {
        synopsis: 'blurb',
        byCode: false,
        enumerate: 'none',
        search: 'title',
    },
    rateLimit: {concurrency: 1, delayMs: 2000},
    description: '公开聚合 API，按日文/中文别名检索；简介以英文为主，可通过多语言标题和本地作品匹配。',
    fields: [],
    searchByTitle,
    byUrl,
    fetchPage,
    parse: (page) => parseRecord(parseJson(page)?.data || {}),
};
