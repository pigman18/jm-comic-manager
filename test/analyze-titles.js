'use strict';

/**
 * 只读统计本地标题结构，用来设计抽标题算法。不写库。
 */
const {DatabaseSync} = require('node:sqlite');
const {extractJaTitle, prepareSearchTitle} = require('../packages/core/src/scrapers/normalize');

const db = new DatabaseSync('F:/jm/jm.bundle.sqlite', {readOnly: true});

function bump(map, key, n = 1) {
    map.set(key, (map.get(key) || 0) + n);
}

function top(map, n = 25) {
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

const total = db.prepare('SELECT COUNT(1) AS c FROM comic_meta').get().c;
const descN = db.prepare('SELECT COUNT(1) AS c FROM comic_description').get().c;
const logN = db.prepare('SELECT COUNT(1) AS c FROM comic_scrape_log').get().c;
let autoN = 0;
try {
    autoN = db.prepare('SELECT COUNT(1) AS c FROM comic_automation_run').get().c;
} catch { /* 表可能还没有 */ }

console.log(JSON.stringify({total, descN, logN, autoN}));

const status = db.prepare(`
    SELECT source, checked_status, COUNT(1) AS c
    FROM comic_description
    GROUP BY source, checked_status
    ORDER BY c DESC
`).all();
console.log('DESC_STATUS ' + JSON.stringify(status));

const outcomes = [];
try {
    outcomes.push(...db.prepare(`
        SELECT outcome, COUNT(1) AS c FROM comic_automation_run GROUP BY outcome
    `).all());
} catch { /* ignore */ }
console.log('AUTO ' + JSON.stringify(outcomes));

const KANA = /[\u3040-\u309f\u30a0-\u30ff]/;
const HAN = /[\u4e00-\u9fff]/;
const BRACKET = /[[【]([^\]】]*)[\]】]/g;

const shape = new Map();
const bracketRole = new Map();
const shortTag = new Map();
const lenHist = new Map();
const queryLen = new Map();
let noKana = 0;
let extractEmpty = 0;
let extractEqAuthor = 0;
let extractInsideAuthor = 0;
let queryHasHanOnlyNoise = 0;
let scanned = 0;
const badSamples = [];
const shapeSamples = new Map();

const stmt = db.prepare('SELECT id, name, author FROM comic_meta');
for (const row of stmt.iterate()) {
    scanned++;
    const name = String(row.name || '');
    const authors = [];
    try {
        const parsed = JSON.parse(row.author || '[]');
        if (Array.isArray(parsed)) {
            for (const a of parsed) if (a) authors.push(String(a));
        }
    } catch { /* 作者字段不是 JSON 时忽略 */ }

    const parts = [];
    let last = 0;
    BRACKET.lastIndex = 0;
    let m;
    while ((m = BRACKET.exec(name))) {
        const before = name.slice(last, m.index).trim();
        if (before) parts.push('T');
        parts.push('B');
        last = m.index + m[0].length;
        const inner = m[1].replace(/\s+/g, ' ').trim();
        let role = 'other';
        if (!inner) role = 'empty';
        else if (/^(C\d{2,3}|COMIC1☆|例大祭|サンクリ|こみトレ|FF\d+)/i.test(inner)) role = 'event';
        else if (/汉化|漢化|翻译|翻譯|DL|修正|中文|中国|中國|去码|去碼|嵌字|机翻|機翻|重嵌|AI|Digital|English|日本語|中国語/.test(inner)) role = 'tag';
        else if (KANA.test(inner)) role = 'kana-credit';
        else if (HAN.test(inner)) role = 'han-credit';
        else role = 'other';
        bump(bracketRole, role);
        if (role === 'tag' && inner.length <= 16) {
            if (shortTag.has(inner) || shortTag.size < 4000) bump(shortTag, inner);
        }
    }
    const tail = name.slice(last).trim();
    if (tail) parts.push('T');
    const key = parts.join('') || 'EMPTY';
    bump(shape, key);
    if (!shapeSamples.has(key) && shapeSamples.size < 40) shapeSamples.set(key, {id: row.id, name: name.slice(0, 80)});
    else if ((shape.get(key) || 0) === 50 && !shapeSamples.has(key + '#2')) {
        shapeSamples.set(key + '#2', {id: row.id, name: name.slice(0, 80)});
    }

    if (!KANA.test(name)) noKana++;
    const extracted = extractJaTitle(name);
    const query = prepareSearchTitle(name);
    if (!extracted) extractEmpty++;
    const elen = extracted ? extracted.length : 0;
    const bucket = elen < 4 ? String(elen) : elen < 8 ? '4-7' : elen < 16 ? '8-15' : elen < 32 ? '16-31' : '32+';
    bump(lenHist, bucket);
    const qlen = query.length;
    const qbucket = qlen < 4 ? String(qlen) : qlen < 8 ? '4-7' : qlen < 16 ? '8-15' : qlen < 32 ? '16-31' : '32+';
    bump(queryLen, qbucket);

    const authorHit = authors.some((a) => a && (extracted === a || query === a));
    const authorInside = !authorHit && authors.some((a) => a && KANA.test(a) && (extracted === a || extracted.includes(a) && extracted.length <= a.length + 2));
    if (authorHit) extractEqAuthor++;
    if (authorInside) extractInsideAuthor++;
    if (authorHit || authorInside) {
        if (badSamples.length < 40) {
            badSamples.push({id: row.id, name: name.slice(0, 90), author: authors.slice(0, 2), extracted, query});
        }
    }
    if (query && !KANA.test(query) && HAN.test(query)) queryHasHanOnlyNoise++;
}

console.log(JSON.stringify({
    scanned,
    noKana,
    extractEmpty,
    extractEqAuthor,
    extractInsideAuthor,
    queryHasHanOnlyNoise,
    shapes: top(shape, 20),
    lenHist: top(lenHist, 20),
    queryLen: top(queryLen, 20),
    bracketRole: top(bracketRole, 20),
    shortTag: top(shortTag, 40),
}, null, 2));
console.log('BAD ' + JSON.stringify(badSamples, null, 2));
console.log('SHAPE_SAMPLES ' + JSON.stringify([...shapeSamples.entries()].slice(0, 24), null, 2));

const found = db.prepare(`
    SELECT d.comic_id, d.source, d.code, substr(d.content, 1, 80) AS content,
           substr(d.checked_message, 1, 80) AS msg, substr(c.name, 1, 100) AS name
    FROM comic_description d
    JOIN comic_meta c ON c.id = d.comic_id
    WHERE d.checked_status = 'found' OR (COALESCE(d.checked_status, '') = '' AND TRIM(COALESCE(d.content, '')) <> '')
    ORDER BY d.fetched_at DESC
    LIMIT 30
`).all();
console.log('FOUND ' + JSON.stringify(found, null, 2));
