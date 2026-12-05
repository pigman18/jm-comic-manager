'use strict';
/**
 * 批测量：从库抽一批带假名的书，复用管线逻辑（prepareSearchTitle -> 各源 searchByTitle -> matchTitle）
 * 跑实数，记录每书/每源能否命中 >=0.88。用于在重构 ABC 前先拿到基线「肉眼看差在哪」。
 *
 * 用法：node test/batch-eval.js [来源逗号分隔] [书数]
 */
const {DatabaseSync} = require('node:sqlite');
const {
    prepareSearchTitle, matchTitle, normalizeTitle, foldVariants,
} = require('../packages/core/src/scrapers/normalize');
const scrapers = require('../packages/core/src/scrapers');

const SOURCES = (process.argv[2] || 'k-manga,konyaanto,toranoana,hitotumakansatu').split(',');
const LIMIT = Number(process.argv[3]) || 24;
const THRESHOLD = 0.88;

const db = new DatabaseSync('F:/jm/jm.bundle.sqlite', {readOnly: true});
const KANA = /[\u3040-\u30ff]/;

/** 与 description-scraper.findCandidate 一致的最优选选择 */
function pickBest(query, results) {
    let best = null;
    for (const cand of results || []) {
        if (!cand || !cand.url) continue;
        const m = matchTitle(query, cand.title || '');
        if (!m || m.score < THRESHOLD) continue;
        const next = {score: m.score, title: cand.title || ''};
        const cur = best ? {score: best.score, title: best.cand.title || ''} : null;
        // 同分时优先无卷号、其次长度接近（与 betterCandidate 语义）
        if (!cur || next.score > cur.score) {
            best = {...m, cand};
            continue;
        }
        if (next.score < cur.score) continue;
        const VOLUME = /(?:・|#|＃)\s*[0-9一二三四五六七八九十壱弐参肆伍]|総集編|OVA|第\s*\d+|[前後]編/;
        const penalize = !VOLUME.test(query || '');
        const vol = (t) => (penalize && VOLUME.test(t || '') ? 1 : 0);
        const nv = vol(cand.title), cv = vol(best.cand.title);
        if (nv !== cv) { if (nv < cv) best = {...m, cand}; continue; }
        const nlen = normalizeTitle(cand.title).length, clen = normalizeTitle(best.cand.title).length;
        const nloc = normalizeTitle(query).length;
        if (Math.abs(nlen - nloc) < Math.abs(clen - nloc)) best = {...m, cand};
    }
    return best;
}

async function evalBook(book) {
    const {id, name} = book;
    const authors = (() => {
        try { const p = JSON.parse(book.author || '[]'); return Array.isArray(p) ? p.map((a) => String(a || '')).filter(Boolean) : []; }
        catch { return []; }
    })();
    const query = prepareSearchTitle(name, authors);
    const qlen = normalizeTitle(query).length;
    if (!query || qlen < 4) {
        return {id, name: name.slice(0, 40), query: query || '', short: true, hit: 0, total: SOURCES.length, perSource: {}};
    }
    const perSource = {};
    let hit = 0;
    for (const sid of SOURCES) {
        try {
            const r = await scrapers.searchByTitle(sid, query);
            const n = (r?.results || []).length;
            const best = pickBest(name, r?.results || []);
            if (best) hit++;
            perSource[sid] = {n, best: best ? {score: best.score, method: best.method, title: (best.cand.title || '').slice(0, 50), code: best.cand.code || ''} : null};
        } catch (e) {
            perSource[sid] = {err: String(e?.message || e).slice(0, 40)};
        }
    }
    // 全源都漏：换短词重试，区分「源站没收录(absent)」vs「query 太精确/写残(querySpecific)」
    let missKind = '';
    if (hit === 0) {
        const shortQ = shortQuery(query);
        let anyResults = 0;
        let anyMatch = false;
        for (const sid of SOURCES) {
            try {
                const r = await scrapers.searchByTitle(sid, shortQ);
                anyResults += (r?.results || []).length;
                if (!anyMatch) anyMatch = !!pickBest(name, r?.results || []);
            } catch { /* 忽略单源失败 */ }
        }
        if (anyMatch) missKind = 'shortHits';       // 短词能对上：归一化/精确度问题，可救
        else if (anyResults > 0) missKind = 'wrongForm'; // 短词有结果但都对不上：可能标题写法差异，部分可救
        else missKind = 'absent';                   // 短词也 0 结果：源站没这本，ABC 救不了
    }
    return {id, name: name.slice(0, 46), query, hit, total: SOURCES.length, missKind, perSource};
}

/** 取查询里的短片段：优先连续假名段，否则前 8 个非空白字符 */
function shortQuery(q) {
    const kanaRuns = String(q).match(/[぀-ヿ]{4,}/g);
    if (kanaRuns && kanaRuns.length) {
        return kanaRuns.sort((a, b) => b.length - a.length)[0].slice(0, 12);
    }
    return String(q).replace(/\s+/g, '').slice(0, 8);
}

async function main() {
    scrapers.setRuntimeProxy('');
    // 优先取「已知能刮到简介（有 found 记录）」的书——这才是真正的召回基线；
    // 不够再退到带假名（应可搜）的新书。避免全是 C108 同人志导致源本就返回 0。
    const found = db.prepare(`
        SELECT DISTINCT c.id, c.name, c.author FROM comic_description d
        JOIN comic_meta c ON c.id = d.comic_id
        WHERE d.checked_status = 'found'
        ORDER BY c.id DESC LIMIT 200
    `).all();
    const fallback = db.prepare('SELECT id, name, author FROM comic_meta ORDER BY id DESC LIMIT 300000').all()
        .filter((r) => KANA.test(String(r.name || '')));
    const seen = new Set();
    const picked = [];
    for (const r of found.concat(fallback)) {
        const q = prepareSearchTitle(String(r.name || ''), (() => {
            try { const p = JSON.parse(r.author || '[]'); return Array.isArray(p) ? p.map((a) => String(a || '')).filter(Boolean) : []; }
            catch { return []; }
        })());
        const key = q ? String(q).slice(0, 12) : '';
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        picked.push(r);
        if (picked.length >= LIMIT) break;
    }
    console.log('来源: ' + SOURCES.join(',') + ' 书数: ' + picked.length);
    const results = [];
    for (let i = 0; i < picked.length; i += 1) {
        const r = await evalBook({id: picked[i].id, name: String(picked[i].name), author: picked[i].author});
        results.push(r);
        console.log(JSON.stringify(r));
    }
    const withQuery = results.filter((x) => !x.short);
    const hitSome = withQuery.filter((x) => x.hit > 0);
    const fullHit = withQuery.filter((x) => x.hit === x.total);
    const misses = withQuery.filter((x) => x.hit === 0);
    const kindCount = {};
    for (const m of misses) kindCount[m.missKind || 'unknown'] = (kindCount[m.missKind || 'unknown'] || 0) + 1;
    console.log('====');
    console.log(JSON.stringify({
        total: results.length,
        shortTitle: results.filter((x) => x.short).length,
        haveQuery: withQuery.length,
        hitAtLeastOne: hitSome.length,
        hitAll: fullHit.length,
        hitRate: withQuery.length ? +(hitSome.length / withQuery.length).toFixed(2) : 0,
        missKinds: kindCount,
    }, null, 2));
    db.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
