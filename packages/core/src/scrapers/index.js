'use strict';

/**
 * 刮削源注册表与统一流程。
 *
 * 设计：入口（source）与解析器（parser）分离，每个源自带能力声明：
 *   capabilities.synopsis  full | blurb | none    —— 能提供多完整的剧情
 *   capabilities.byCode    boolean               —— 能否用品番直取
 *   capabilities.enumerate sitemap | …           —— 批量枚举方式
 *   capabilities.search    title | circle | none | unreliable
 *
 * 统一输出记录：
 *   { source, code, url, title, titleJa, synopsis, synopsisType, circle, related[], lang }
 *
 * 这样后续加站点只要新增一个 sources/xxx.js 并在这里注册，不用改抓取、匹配、写回逻辑。
 */

const {setRuntimeProxy} = require('./http');
const hitomi = require('./sources/hitomi-dojin');
const tuma = require('./sources/hitotumakansatu');
const wew = require('./sources/wew-dmm');
const hitomiManga = require('./sources/hitomi-manga-dojin');
const konyaanto = require('./sources/konyaanto');
const kakaku = require('./sources/doujin-kakaku');
const review = require('./sources/doujinshi-review');
const bkrb = require('./sources/bkrb');
const toranoana = require('./sources/toranoana');
const kmanga = require('./sources/k-manga');
const mangabaka = require('./sources/mangabaka');
const mangadex = require('./sources/mangadex');
const fanza = require('./sources/fanza-doujin');

const SOURCES = new Map();
for (const source of [hitomi, tuma, konyaanto, review, toranoana, kmanga, mangabaka, mangadex, fanza, wew.raw0105, wew.comic2026, hitomiManga, kakaku, bkrb]) {
    SOURCES.set(source.id, source);
}

function describeSource(s) {
    return {
        id: s.id,
        label: s.label,
        baseUrl: s.baseUrl,
        capabilities: s.capabilities,
        rateLimit: s.rateLimit,
        description: s.description || '',
        internal: !!s.internal,
        // 源自己声明需要哪些配置字段（没有就是空数组，设置页不渲染任何输入框）
        fields: Array.isArray(s.fields) ? s.fields : [],
    };
}

/** 能写出简介、并且要出现在设置页和详情 tab 里的源 */
function isVisibleSource(source) {
    if (source.internal) return false;
    return String(source.capabilities?.synopsis || 'none') !== 'none';
}

function listSources() {
    return [...SOURCES.values()].filter(isVisibleSource).map(describeSource);
}

/**
 * 内部映射源：不进设置、不占详情 tab。
 * 只用来把标题换成品番，供后面的 byCode 源拉完整简介。
 */
function listResolvers() {
    return [...SOURCES.values()].filter((s) => {
        if (isVisibleSource(s)) return false;
        return typeof s.searchByTitle === 'function';
    }).map(describeSource);
}

function getSource(id) {
    const source = SOURCES.get(id);
    if (!source) throw new Error(`未知刮削源：${id}（可用：${[...SOURCES.keys()].join(', ')}）`);
    return source;
}

/** 按品番抓一个源 */
async function scrapeByCode(sourceId, code) {
    const source = getSource(sourceId);
    if (typeof source.byCode !== 'function') throw new Error(`${sourceId} 不支持按品番直取`);
    return source.byCode(code);
}

/** 按 URL 抓一个源 */
async function scrapeUrl(sourceId, url) {
    const source = getSource(sourceId);
    if (typeof source.byUrl === 'function') return source.byUrl(url);
    if (typeof source.parse === 'function') return source.parse(await source.fetchPage(url));
    throw new Error(`${sourceId} 不支持按 URL 解析`);
}

/** 站内搜索：返回 {url, results:[{url,code,title}]}，没有搜索能力的源直接抛错 */
async function searchByTitle(sourceId, title) {
    const source = getSource(sourceId);
    if (typeof source.searchByTitle !== 'function') throw new Error(`${sourceId} 没有站内搜索`);
    return source.searchByTitle(title);
}

/** 只枚举目录，不抓正文（快，用来评估覆盖量） */
async function enumerate(sourceId, options = {}) {
    return getSource(sourceId).enumerate(options);
}

/**
 * 枚举 + 逐页解析，产出可匹配的记录。
 * 同一品番/标题只保留第一条带简介的。
 */
async function collect(sourceId, {max = 100, sinceMonth, parseLimit, onProgress} = {}) {
    const source = getSource(sourceId);
    const items = await source.enumerate({max, sinceMonth});
    const limit = Number.isFinite(parseLimit) ? Math.min(parseLimit, items.length) : items.length;
    const records = [];
    for (let i = 0; i < limit; i++) {
        const item = items[i];
        try {
            const page = await source.fetchPage(item.url);
            const record = source.parse(page);
            if (!record.synopsis) continue;
            records.push(record);
        } catch (error) {
            if (onProgress) onProgress({index: i, total: limit, url: item.url, error});
            continue;
        }
        if (onProgress) onProgress({index: i, total: limit, url: item.url });
    }
    return {total: items.length, parsed: limit, records};
}

/** 按标题把刮削记录匹配到本地作品上（纯离线，不碰网络） */
function matchRecords(records, libraryRows) {
    const {matchTitle} = require('./normalize');
    const results = [];
    for (const row of libraryRows) {
        let best = null;
        for (const record of records) {
            const m = matchTitle(row.name, record.title);
            if (!m) continue;
            if (!best || m.score > best.score) {
                best = {...m, record};
            }
        }
        if (best) results.push({local: row, match: best});
    }
    return results;
}

module.exports = {
    listSources,
    listResolvers,
    getSource,
    scrapeByCode,
    scrapeUrl,
    searchByTitle,
    enumerate,
    collect,
    matchRecords,
    setRuntimeProxy,
    sourceIds: () => [...SOURCES.keys()],
};
