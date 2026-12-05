'use strict';

/**
 * 把刮削目录写回数据库（批量）。
 *
 * 用法：
 *   node src/scrapers/fill.js --catalog catalog.json [--min-score 0.9] [--limit 200] [--dry]
 *
 * 匹配策略：刮削记录只有日文标题，库里只有 JM 标题，
 * 所以先按日文片段做 LIKE 粗筛，再用 matchTitle 打分确认，避免全表扫描。
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {DatabaseSync} = require('node:sqlite');
const {extractJaTitle, matchTitle} = require('./normalize');

function parseArgs(argv) {
    const out = {};
    for (let i = 2; i < argv.length; i++) {
        const key = argv[i];
        if (!key.startsWith('--')) continue;
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
            out[key.slice(2)] = next;
            i++;
        } else {
            out[key.slice(2)] = true;
        }
    }
    return out;
}

function resolveDbPath() {
    const configFile = path.join(os.homedir(), 'AppData', 'Roaming', 'JmComicManager', 'config.json');
    try {
        const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
        if (config.dataDir) return path.join(config.dataDir, 'jm.bundle.sqlite');
    } catch {}
    return path.join('F:/jm', 'jm.bundle.sqlite');
}

async function main() {
    const args = parseArgs(process.argv);
    if (!args.catalog) {
        console.log('用法：node src/scrapers/fill.js --catalog <目录.json> [--dry] [--min-score 0.9] [--limit N]');
        return;
    }
    const records = JSON.parse(fs.readFileSync(path.resolve(args.catalog), 'utf8'));
    const minScore = Number(args['min-score'] || 0.9);
    const limit = Number(args.limit) || records.length;
    const dry = !!args.dry;

    const db = new DatabaseSync(resolveDbPath());
    const likeStmt = db.prepare('SELECT id,name FROM comic_meta WHERE name LIKE ? LIMIT 12');
    const upsert = db.prepare(`
        INSERT INTO comic_description
            (comic_id, source, source_name, code, url, content, lang, quality, fetched_at)
        VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT (comic_id, source) DO UPDATE SET
            source_name = excluded.source_name, code = excluded.code, url = excluded.url,
            content = excluded.content, lang = excluded.lang, quality = excluded.quality,
            fetched_at = excluded.fetched_at
    `);

    let matched = 0;
    let written = 0;
    const samples = [];
    for (const record of records.slice(0, limit)) {
        const seg = extractJaTitle(record.title);
        const key = (seg || record.title || '').slice(0, 16);
        if (!key) continue;
        const rows = likeStmt.all(`%${key}%`);
        let best = null;
        for (const row of rows) {
            const m = matchTitle(row.name, record.title);
            if (m && m.score >= minScore && (!best || m.score > best.score)) best = {...m, row};
        }
        if (!best) continue;
        matched++;
        if (!dry) {
            upsert.run(
                Number(best.row.id), record.source, record.source || '', record.code || '',
                record.url || '', record.synopsis || '', record.lang || 'ja', record.synopsisType || ''
            );
            written++;
        }
        if (samples.length < 5) samples.push({local: best.row.name, site: record.title, score: best.score});
    }

    console.log(`目录 ${records.length} 条，处理 ${Math.min(limit, records.length)} 条，匹配 ${matched} 本，写入 ${written} 条${dry ? '（dry-run）' : ''}`);
    for (const s of samples) console.log(`  ${s.score} ${s.local.slice(0, 40)} <= ${s.site.slice(0, 40)}`);
    db.close();
}

main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
});
