'use strict';

/**
 * 作品入库接口形态验证
 * 用法：node test/probe-ingest-api.js
 *
 * 只打印真实返回里的关键字段，确认：
 *   - /search       有 total、content[].id/name/image/author/update_at
 *   - /latest       是数组还是 {total,list}，字段名
 *   - /serialization  {list:[{aid,title,cover,...}]}，翻到底是否返回 error
 *   - /week/filter   {total,list}
 *   - /categories/filter {total,content}
 *   - /categories    分类 id / slug / sub_categories 的字段名
 *   - /week          期数 id / title / issue / time
 */

const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const {createCrawler} = require('../packages/core/src/crawler');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jm-ingest-probe-'));
const config = {
    host: 'https://18comic.vip',
    apiHost: 'https://www.cdnbtd.cc',
    apiHosts: ['https://www.cdnbtd.cc'],
    proxy: '',
    timeout: 30000,
    dataDir,
};

function keysOf(o) {
    if (!o || typeof o !== 'object') return typeof o;
    return Object.keys(o).slice(0, 40);
}

function brief(item) {
    if (!item || typeof item !== 'object') return item;
    const pick = {};
    for (const k of ['id', 'aid', 'name', 'title', 'image', 'cover', 'author', 'update_at', 'addtime', 'update_time']) {
        if (k in item) pick[k] = item[k];
    }
    return pick;
}

async function main() {
    const crawler = createCrawler({}, {}, null, config);
    const out = (label, value) => console.log(label, JSON.stringify(value, null, 0));

    try {
        const search = await crawler.search.byKeyword('明日方舟', 1, 'mr');
        out('search.keys', keysOf(search));
        out('search.total', search.total);
        out('search.pages', search.pages);
        out('search.content.len', (search.content || []).length);
        out('search.content[0]', brief((search.content || [])[0]));
    } catch (e) {
        out('search.ERROR', String(e?.message || e));
    }

    try {
        const latest = await crawler.rank.latest(1);
        out('latest.type', Array.isArray(latest) ? 'array' : typeof latest);
        out('latest.len', Array.isArray(latest) ? latest.length : (latest?.list || []).length);
        out('latest.first', brief(Array.isArray(latest) ? latest[0] : (latest?.list || [])[0]));
        out('latest.rawFirst', Array.isArray(latest) ? latest[0] : (latest?.list || [])[0]);
    } catch (e) {
        out('latest.ERROR', String(e?.message || e));
    }

    try {
        const serial = await crawler.rank.serialization(1, 1);
        out('serial.keys', keysOf(serial));
        out('serial.len', (serial?.list || []).length);
        out('serial.first', brief((serial?.list || [])[0]));
        out('serial.error', serial?.error || '');
    } catch (e) {
        out('serial.ERROR', String(e?.message || e));
    }

    try {
        const info = await crawler.rank.weekInfo();
        out('weekInfo.keys', keysOf(info));
        out('weekInfo.categories[0]', info?.categories?.[0]);
        const period = info?.categories?.[0]?.id;
        const weekly = await crawler.rank.weekly(period, null);
        out('weekly.keys', keysOf(weekly));
        out('weekly.total', weekly?.total);
        out('weekly.len', (weekly?.list || []).length);
        out('weekly.first', brief((weekly?.list || [])[0]));
    } catch (e) {
        out('weekly.ERROR', String(e?.message || e));
    }

    try {
        const cats = await crawler.rank.categories();
        out('categories.keys', keysOf(cats));
        const first = (cats?.categories || [])[0];
        out('categories.first', first && {id: first.id, name: first.name, slug: first.slug, subs: (first.sub_categories || []).slice(0, 2)});
        const slug = first?.slug || String(first?.id || '');
        const filter = await crawler.rank.categoriesFilter(1, 'a', slug, 'mv', '');
        out('categoriesFilter.keys', keysOf(filter));
        out('categoriesFilter.total', filter?.total);
        out('categoriesFilter.pages', filter?.pages);
        out('categoriesFilter.len', (filter?.content || []).length);
        out('categoriesFilter.first', brief((filter?.content || [])[0]));
    } catch (e) {
        out('categories.ERROR', String(e?.message || e));
    }

    try {
        await crawler.close();
    } catch { /* ignore */ }
    fs.rmSync(dataDir, {recursive: true, force: true});
}

main().catch((e) => { console.error(e); process.exit(1); });
