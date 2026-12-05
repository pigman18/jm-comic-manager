'use strict';

/**
 * 刮削器探针（开发用，不进打包产物）。
 *
 * 用法：
 *   node src/scrapers/probe.js --list
 *   node src/scrapers/probe.js --source hitomi-dojin --code d_755643
 *   node src/scrapers/probe.js --source wakusoku --url http://blog.livedoor.jp/wakusoku/archives/1819551.html
 *   node src/scrapers/probe.js --source hitomi-dojin --enumerate 30
 *   node src/scrapers/probe.js --source hitomi-dojin --catalog 30 --out ../../../catalog.json
 *   node src/scrapers/probe.js --match ../../../catalog.json --limit 500
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const scrapers = require('./index');

function parseArgs(argv) {
    const out = {};
    for (let i = 2; i < argv.length; i++) {
        const key = argv[i];
        if (!key.startsWith('--')) continue;
        const name = key.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
            out[name] = next;
            i++;
        } else {
            out[name] = true;
        }
    }
    return out;
}

function fmtRecord(record) {
    const synopsis = (record.synopsis || '').replace(/\n/g, ' ');
    return [
        `源：${record.source}`,
        `品番：${record.code || '-'}`,
        `标题：${record.title || '-'}`,
        `社团：${record.circle || '-'}`,
        `简介类型：${record.synopsisType}（${synopsis.length} 字）`,
        `简介：${synopsis.slice(0, 220)}${synopsis.length > 220 ? '…' : ''}`,
        `相关：${(record.related || []).length} 条`,
        `地址：${record.url}`,
    ].join('\n');
}

function resolveDbPath() {
    const configFile = path.join(os.homedir(), 'AppData', 'Roaming', 'JmComicManager', 'config.json');
    try {
        const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
        if (config.dataDir) return path.join(config.dataDir, 'jm.bundle.sqlite');
    } catch {}
    return path.join('F:/jm', 'jm.bundle.sqlite');
}

function loadLibrary({limit = 3000, downloadedOnly = true, emptyOnly = true} = {}) {
    const {DatabaseSync} = require('node:sqlite');
    const db = new DatabaseSync(resolveDbPath(), {readOnly: true});
    const downloaded = new Set();
    if (downloadedOnly) {
        const dir = path.dirname(resolveDbPath()) + path.sep + 'comic';
        try {
            for (const f of fs.readdirSync(dir)) {
                if (f.endsWith('.zip')) downloaded.add(Number(f.replace('.zip', '')));
            }
        } catch {}
    }
    const sql = emptyOnly
        ? "SELECT id,name,description FROM comic_meta WHERE description IS NULL OR description='' OR description='0'"
        : 'SELECT id,name,description FROM comic_meta';
    const rows = db.prepare(sql).all();
    db.close();
    const picked = [];
    for (const row of rows) {
        if (downloadedOnly && !downloaded.has(Number(row.id))) continue;
        picked.push({id: Number(row.id), name: String(row.name || '')});
        if (picked.length >= limit) break;
    }
    return picked;
}

async function main() {
    const args = parseArgs(process.argv);

    if (args.list) {
        for (const s of scrapers.listSources()) {
            console.log(`\n[${s.id}] ${s.label}`);
            console.log(`  ${s.baseUrl}`);
            console.log(`  能力：${JSON.stringify(s.capabilities)}`);
            console.log(`  限速：${JSON.stringify(s.rateLimit)}`);
        }
        return;
    }

    if (args.source && args.code) {
        const record = await scrapers.scrapeByCode(args.source, args.code);
        console.log(fmtRecord(record));
        return;
    }

    if (args.source && args.url) {
        const record = await scrapers.scrapeUrl(args.source, args.url);
        console.log(fmtRecord(record));
        return;
    }

    if (args.source && args.enumerate) {
        const items = await scrapers.enumerate(args.source, {
            max: Number(args.enumerate),
            sinceMonth: args.since,
        });
        console.log(`枚数：${items.length}`);
        for (const item of items.slice(0, 20)) console.log(`  ${item.code || '(无品番)'} ${item.url}`);
        if (items.length > 20) console.log(`  … 其余 ${items.length - 20} 条`);
        return;
    }

    if (args.source && args.catalog) {
        const max = Number(args.catalog);
        const startedAt = Date.now();
        const result = await scrapers.collect(args.source, {
            max,
            sinceMonth: args.since,
            parseLimit: max,
            onProgress: ({index, total, url, error}) => {
                if (index % 10 === 0 || error) {
                    const seconds = ((Date.now() - startedAt) / 1000).toFixed(0);
                    console.log(`  ${index + 1}/${total} ${seconds}s ${error ? 'ERR ' + url : ''}`);
                }
            },
        });
        const out = args.out ? path.resolve(args.out) : path.join(os.tmpdir(), `catalog-${args.source}.json`);
        fs.writeFileSync(out, JSON.stringify(result.records, null, 1));
        const withSyn = result.records.filter((r) => r.synopsis).length;
        const avg = result.records.reduce((sum, r) => sum + (r.synopsis || '').length, 0) / Math.max(1, withSyn);
        console.log(`\n枚举 ${result.total} 条，解析 ${result.parsed} 页，拿到简介 ${withSyn} 条，平均 ${avg.toFixed(0)} 字`);
        console.log(`已写入 ${out}`);
        return;
    }

    if (args.match) {
        const records = JSON.parse(fs.readFileSync(path.resolve(args.match), 'utf8'));
        const limit = Number(args.limit || 3000);
        const library = loadLibrary({limit, downloadedOnly: args.all ? false : true});
        const startedAt = Date.now();
        const matches = scrapers.matchRecords(records, library);
        const hitRate = (matches.length / Math.max(1, library.length) * 100).toFixed(1);
        console.log(`本地待补 ${library.length} 本，刮削记录 ${records.length} 条，命中 ${matches.length} 本（${hitRate}%），耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
        for (const item of matches.slice(0, 8)) {
            console.log('\n---');
            console.log('本地：' + item.local.name.slice(0, 80));
            console.log('匹配：' + item.match.record.title.slice(0, 80) + `（${item.match.method} ${item.match.score}）`);
            console.log('简介：' + item.match.record.synopsis.replace(/\n/g, ' ').slice(0, 120));
        }
        return;
    }

    console.log('用法见文件头注释。先用 --list 看可用源。');
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
