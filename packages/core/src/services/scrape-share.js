'use strict';

/**
 * 刮削简介共享：导出 / 导入 JSONL，用于放进 git 在多台机器之间复用。
 *
 * 目录结构（一个源一个文件，按 comic_id 升序，一行一条记录）：
 *   <共享目录>/<source>.jsonl
 *   {"comic_id":1478202,"source":"toranoana","source_name":"とらのあな","code":"",
 *    "url":"https://...","content":"...","lang":"ja","quality":"blurb",
 *    "fetched_at":1796386168,"checked_status":"found","checked_message":"匹配 0.93（title）"}
 *
 * 约定：
 * - 只导出「找到」和「确认没有(empty)」两种记录；网络错误(error)不导出，
 *   避免一次临时故障被其他机器当成永久结论；manual 是手写简介，不属于刮削结果。
 * - 导出不含账号、令牌、代理等任何本地配置。
 * - 导入只补缺：本地已有正文绝不覆盖，本地空内容会被共享里的正文补全。
 */

const fs = require('node:fs');
const path = require('node:path');
const scraperRegistry = require('../scrapers');

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

/** 当前版本里真正会写简介的源（内部映射源不算） */
function shareSourceIds() {
    return scraperRegistry.listSources()
        .map((s) => s.id)
        .filter((id) => SAFE_NAME.test(id));
}

/** 共享目录：设置里填了就用它，否则默认 <dataDir>/scrape-share */
function resolveSharedDir(config) {
    const all = typeof config.get === 'function' ? config.get() : config;
    const picked = typeof all?.scrapeShareDir === 'string' ? all.scrapeShareDir.trim() : '';
    if (picked) return path.resolve(picked);
    return path.join(path.resolve(String(all?.dataDir || '.')), 'scrape-share');
}

function toLine(row) {
    const content = String(row.content ?? '');
    return JSON.stringify({
        comic_id: Number(row.comic_id),
        source: String(row.source),
        source_name: row.source_name == null ? '' : String(row.source_name),
        code: row.code == null ? '' : String(row.code),
        url: row.url == null ? '' : String(row.url),
        content,
        lang: row.lang == null ? '' : String(row.lang),
        quality: row.quality == null ? '' : String(row.quality),
        fetched_at: Number(row.fetched_at) || 0,
        checked_status: String(row.checked_status || '') === 'found' && content.trim() ? 'found' : 'empty',
        checked_message: row.checked_message == null ? '' : String(row.checked_message),
    });
}

async function exportShared({store, config}) {
    const dir = resolveSharedDir(config);
    const ids = shareSourceIds();
    const rows = await store.comicDescription.listForShare(ids);
    fs.mkdirSync(dir, {recursive: true});
    const bySource = new Map();
    for (const row of rows) {
        const source = String(row.source);
        if (!SAFE_NAME.test(source)) continue;
        if (!bySource.has(source)) bySource.set(source, []);
        bySource.get(source).push(row);
    }
    const files = [];
    for (const [source, list] of bySource) {
        list.sort((a, b) => Number(a.comic_id) - Number(b.comic_id));
        const file = path.join(dir, `${source}.jsonl`);
        const text = list.map(toLine).join('\n') + (list.length ? '\n' : '');
        fs.writeFileSync(file, text, 'utf-8');
        files.push({source, rows: list.length, file});
    }
    files.sort((a, b) => a.source.localeCompare(b.source));
    return {dir, files, total: rows.length, sources: files.length};
}

function readJsonl(file) {
    const text = fs.readFileSync(file, 'utf-8');
    const out = [];
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        out.push(JSON.parse(trimmed));
    }
    return out;
}

function normalizeRow(raw, fileSource) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const comicId = Number(raw.comic_id);
    if (!Number.isInteger(comicId) || comicId <= 0) return null;
    const source = String(raw.source || fileSource || '').trim();
    if (!SAFE_NAME.test(source)) return null;
    const status = String(raw.checked_status || '').toLowerCase();
    if (status !== 'found' && status !== 'empty') return null;
    const content = typeof raw.content === 'string' ? raw.content : '';
    return {
        comic_id: comicId,
        source,
        source_name: raw.source_name == null ? '' : String(raw.source_name),
        code: raw.code == null ? '' : String(raw.code),
        url: raw.url == null ? '' : String(raw.url),
        content,
        lang: raw.lang == null ? '' : String(raw.lang),
        quality: raw.quality == null ? '' : String(raw.quality),
        fetched_at: Number(raw.fetched_at) || 0,
        checked_status: status === 'found' && content.trim() ? 'found' : 'empty',
        checked_message: raw.checked_message == null ? '' : String(raw.checked_message),
    };
}

async function importShared({store, config}) {
    const dir = resolveSharedDir(config);
    if (!fs.existsSync(dir)) throw new Error(`共享目录不存在：${dir}`);
    const allowed = new Set(shareSourceIds());
    const rows = new Map();
    let files = 0;
    let invalid = 0;
    let unknown = 0;
    for (const name of fs.readdirSync(dir)) {
        if (!name.toLowerCase().endsWith('.jsonl')) continue;
        const fileSource = name.slice(0, -'.jsonl'.length);
        if (!SAFE_NAME.test(fileSource)) {
            invalid += 1;
            continue;
        }
        files += 1;
        let rawRows;
        try {
            rawRows = readJsonl(path.join(dir, name));
        } catch {
            invalid += 1;
            continue;
        }
        for (const raw of rawRows) {
            const row = normalizeRow(raw, fileSource);
            if (!row) {
                invalid += 1;
                continue;
            }
            if (!allowed.has(row.source)) {
                unknown += 1;
                continue;
            }
            rows.set(`${row.comic_id}\u0000${row.source}`, row);
        }
    }
    const merged = await store.comicDescription.mergeShared([...rows.values()]);
    return {
        dir,
        files,
        read: rows.size,
        inserted: merged.inserted,
        upgraded: merged.upgraded,
        skipped: merged.skipped,
        invalid,
        unknown,
    };
}

module.exports = {
    shareSourceIds,
    resolveSharedDir,
    exportShared,
    importShared,
};
