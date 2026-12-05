'use strict';

/**
 * 数据库迁移
 *
 * 设计约束（重要）：
 * 1、用户库实测 5.6 GB / 100 万+ 条 comic_meta，**禁止任何全表重写**（UPDATE 全表、重建表、VACUUM 等）
 * 2、每条迁移必须幂等（用 IF NOT EXISTS / 先探测再执行）
 * 3、版本号存于 PRAGMA user_version，迁移按编号顺序执行，只前进不回退
 * 4、单条迁移失败时整体中止并保留错误，绝不"跳过继续"
 *
 * 新增迁移：在 MIGRATIONS 末尾追加 { version, name, up(db) }，
 * version 必须严格递增，且已发布的迁移不可修改。
 *
 * ⚠️ 版本号起点说明：
 * 历史版本（1.0.2 及更早）曾把 PRAGMA user_version 写成 2，但当时并没有迁移体系，
 * 2 并不代表任何真实结构版本。为避免"库版本(2) 高于代码版本(1) → 跳过迁移"导致
 * 老用户永远拿不到后续迁移，本体系从 **3** 开始编号。
 */

/** 迁移编号起点：避开历史遗留的 user_version=2 */
const BASELINE_VERSION = 3;

/** @typedef {{version:number, name:string, up:(db:any)=>Promise<void>}} Migration */

/** @type {Migration[]} */
const MIGRATIONS = [
    {
        version: BASELINE_VERSION,
        name: 'baseline：表结构 + 索引 + 关联表触发器（幂等补齐）',
        async up(db) {
            // 基础表
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_meta (
                    id INTEGER PRIMARY KEY,
                    name TEXT, images JSON, addtime TEXT, description TEXT,
                    total_views TEXT, likes TEXT, series JSON, series_id TEXT,
                    comment_total TEXT, author JSON, tags JSON, works JSON,
                    actors JSON, related_list JSON, liked INTEGER, is_favorite INTEGER,
                    is_aids INTEGER, price INTEGER, purchased TEXT,
                    create_time INTEGER, update_time INTEGER
                );
            `);
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_read (
                    id INTEGER PRIMARY KEY,
                    read_time INTEGER NOT NULL DEFAULT (strftime('%s','now'))
                );
            `);
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_ban (
                    id INTEGER PRIMARY KEY,
                    banned_time INTEGER NOT NULL DEFAULT (strftime('%s','now'))
                );
            `);
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_star (
                    id INTEGER PRIMARY KEY,
                    star_time INTEGER NOT NULL DEFAULT (strftime('%s','now'))
                );
            `);

            // 列（老库可能缺 create_time / update_time）——ADD COLUMN 是 O(1) 元数据操作
            await addColumnIfMissing(db, 'comic_meta', 'create_time', 'INTEGER');
            await addColumnIfMissing(db, 'comic_meta', 'update_time', 'INTEGER');

            // 索引
            const indexes = [
                'CREATE INDEX IF NOT EXISTS idx_meta_series_id ON comic_meta(series_id)',
                'CREATE INDEX IF NOT EXISTS idx_meta_name ON comic_meta(name)',
                'CREATE INDEX IF NOT EXISTS idx_meta_author ON comic_meta(author)',
                'CREATE INDEX IF NOT EXISTS idx_meta_comment_total ON comic_meta(comment_total)',
                'CREATE INDEX IF NOT EXISTS idx_meta_price ON comic_meta(price)',
                'CREATE INDEX IF NOT EXISTS idx_meta_purchased ON comic_meta(purchased)',
                'CREATE INDEX IF NOT EXISTS idx_meta_sort_update ON comic_meta(update_time, id)',
                'CREATE INDEX IF NOT EXISTS idx_meta_sort_create ON comic_meta(create_time, id)',
                'CREATE INDEX IF NOT EXISTS idx_meta_sort_views ON comic_meta(total_views, id)',
                'CREATE INDEX IF NOT EXISTS idx_meta_sort_likes ON comic_meta(likes, id)',
                'CREATE INDEX IF NOT EXISTS idx_meta_sort_name ON comic_meta(name, id)',
                'CREATE INDEX IF NOT EXISTS idx_meta_sort_addtime ON comic_meta(addtime, id)',
            ];
            for (const sql of indexes) await db.exec(sql);

            // 清理历史 FTS 残留（旧版本遗留，已不再使用）
            await db.exec('DROP TABLE IF EXISTS comic_meta_fts');
            await db.exec('DROP TRIGGER IF EXISTS comic_meta_fts_ai');
            await db.exec('DROP TRIGGER IF EXISTS comic_meta_fts_ad');
            await db.exec('DROP TRIGGER IF EXISTS comic_meta_fts_au');

            // 关联表 + 触发器
            for (const spec of [
                {table: 'comic_meta_tag', column: 'tag', jsonColumn: 'tags', indexName: 'idx_meta_tag_tag'},
                {table: 'comic_meta_author', column: 'author', jsonColumn: 'author', indexName: 'idx_meta_author_value'},
                {table: 'comic_work', column: 'work', jsonColumn: 'works', indexName: 'idx_meta_work_value'},
                {table: 'comic_meta_actor', column: 'actor', jsonColumn: 'actors', indexName: 'idx_meta_actor_value'},
            ]) {
                await ensureAssocTable(db, spec);
            }
        },
    },
    {
        version: 4,
        name: '新增阅读历史表 comic_history（作品维度）',
        async up(db) {
            // 阅读历史按「作品」聚合：同一作品重复阅读只刷新 read_time 与 episode_id。
            // 纯新增表 + 索引，不触碰 comic_meta 任何行数据。
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_history (
                    album_id INTEGER PRIMARY KEY,
                    episode_id INTEGER NOT NULL,
                    read_time INTEGER NOT NULL DEFAULT (strftime('%s','now'))
                );
            `);
            await db.exec('CREATE INDEX IF NOT EXISTS idx_history_time ON comic_history(read_time DESC)');
        },
    },
    {
        version: 5,
        name: '新增作品简介表 comic_description（多来源）',
        async up(db) {
            // 一本漫画可以有多条简介：主站原文、各刮削源抓到的日文简介各存一条。
            // 主键 (comic_id, source) 保证同一来源重复抓取只覆盖不膨胀；
            // 纯新增表，不触碰 comic_meta 任何行数据。
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_description (
                    comic_id INTEGER NOT NULL,
                    source TEXT NOT NULL,
                    source_name TEXT,
                    code TEXT,
                    url TEXT,
                    content TEXT NOT NULL,
                    lang TEXT,
                    quality TEXT,
                    fetched_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
                    PRIMARY KEY (comic_id, source)
                );
            `);
            await db.exec('CREATE INDEX IF NOT EXISTS idx_desc_comic ON comic_description(comic_id)');
        },
    },
    {
        version: 6,
        name: '新增单本刮削记录表 comic_scrape_log',
        async up(db) {
            // 每次「立即刮削」按源落一行，记录状态/原因/原始地址，
            // 空态面板据此展示「最近刮削记录」；不触碰 comic_meta / comic_description。
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_scrape_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    comic_id INTEGER NOT NULL,
                    source TEXT NOT NULL,
                    status TEXT NOT NULL,
                    message TEXT,
                    code TEXT,
                    url TEXT,
                    detail TEXT,
                    started_at INTEGER NOT NULL,
                    finished_at INTEGER NOT NULL
                );
            `);
            await db.exec('CREATE INDEX IF NOT EXISTS idx_scrape_log_comic ON comic_scrape_log(comic_id, finished_at DESC)');
        },
    },
    {
        version: 7,
        name: '作品简介表增加「是否已检索」标记',
        async up(db) {
            // 每个 (comic_id, source) 一行，即使没抓到也写一行 content=''，
            // 用 checked_at / checked_status 记录「这个源对这本找没找过、结果如何」。
            await addColumnIfMissing(db, 'comic_description', 'checked_at', 'INTEGER NOT NULL DEFAULT 0');
            await addColumnIfMissing(db, 'comic_description', 'checked_status', 'TEXT');
            await addColumnIfMissing(db, 'comic_description', 'checked_message', 'TEXT');
        },
    },
    {
        version: 8,
        name: '新增自动化任务状态表与运行记录表',
        async up(db) {
            // 自动化任务只新增两张表，不 UPDATE / 重建 comic_meta。
            // 状态表缓存「当前启用源是否全部 200/404」和失败冷却，取下一本时直接反连接跳过。
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_automation_state (
                    comic_id INTEGER PRIMARY KEY,
                    source_key TEXT NOT NULL,
                    is_complete INTEGER NOT NULL DEFAULT 0,
                    source_total INTEGER NOT NULL DEFAULT 0,
                    found_count INTEGER NOT NULL DEFAULT 0,
                    empty_count INTEGER NOT NULL DEFAULT 0,
                    error_count INTEGER NOT NULL DEFAULT 0,
                    last_attempt_at INTEGER,
                    last_complete_at INTEGER,
                    cooldown_until INTEGER,
                    updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
                );
            `);
            await db.exec('CREATE INDEX IF NOT EXISTS idx_auto_state_key ON comic_automation_state(source_key, is_complete)');
            await db.exec('CREATE INDEX IF NOT EXISTS idx_auto_state_cooldown ON comic_automation_state(cooldown_until)');
            // 每次自动化处理一本写一行，供最近完成 / 全部历史 / 平均耗时使用。
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_automation_run (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    comic_id INTEGER NOT NULL,
                    source_key TEXT NOT NULL,
                    started_at INTEGER NOT NULL,
                    finished_at INTEGER NOT NULL,
                    outcome TEXT NOT NULL,
                    source_total INTEGER NOT NULL DEFAULT 0,
                    found_count INTEGER NOT NULL DEFAULT 0,
                    empty_count INTEGER NOT NULL DEFAULT 0,
                    error_count INTEGER NOT NULL DEFAULT 0,
                    detail TEXT
                );
            `);
            await db.exec('CREATE INDEX IF NOT EXISTS idx_auto_run_finished ON comic_automation_run(finished_at DESC)');
        },
    },
    {
        version: 9,
        name: '新增作品入库：块配置表与运行记录表',
        async up(db) {
            // 入库任务由若干「块」组成，每块一种抓取方式（search/latest/serial/week/category）。
            // 只新增两张表，不 UPDATE / 重建 comic_meta；入库写入走 INSERT OR IGNORE（新书才插）。
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_ingest_block (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    type TEXT NOT NULL,
                    params TEXT NOT NULL DEFAULT '{}',
                    enabled INTEGER NOT NULL DEFAULT 1,
                    page_limit INTEGER NOT NULL DEFAULT 2,
                    enrich INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    -- 游标：页码断点（search/category）与时间水位线（latest）
                    cursor_page INTEGER NOT NULL DEFAULT 1,
                    watermark_at INTEGER NOT NULL DEFAULT 0,
                    -- 固定集合重扫用：本块上次扫完的日期
                    last_sweep_at INTEGER NOT NULL DEFAULT 0,
                    -- 累计统计
                    total_found INTEGER NOT NULL DEFAULT 0,
                    total_inserted INTEGER NOT NULL DEFAULT 0,
                    last_run_at INTEGER NOT NULL DEFAULT 0,
                    last_error TEXT,
                    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
                );
            `);
            await db.exec('CREATE INDEX IF NOT EXISTS idx_ingest_block_order ON comic_ingest_block(sort_order, id)');
            // 每块每批写一行运行记录，供批次面板与历史查询。
            await db.exec(`
                CREATE TABLE IF NOT EXISTS comic_ingest_run (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    block_id INTEGER NOT NULL,
                    block_type TEXT NOT NULL,
                    started_at INTEGER NOT NULL,
                    finished_at INTEGER NOT NULL,
                    pages INTEGER NOT NULL DEFAULT 0,
                    scanned INTEGER NOT NULL DEFAULT 0,
                    inserted INTEGER NOT NULL DEFAULT 0,
                    skipped INTEGER NOT NULL DEFAULT 0,
                    failed INTEGER NOT NULL DEFAULT 0,
                    outcome TEXT NOT NULL DEFAULT 'partial',
                    message TEXT,
                    cursor_after TEXT
                );
            `);
            await db.exec('CREATE INDEX IF NOT EXISTS idx_ingest_run_block ON comic_ingest_run(block_id, finished_at DESC)');
            await db.exec('CREATE INDEX IF NOT EXISTS idx_ingest_run_finished ON comic_ingest_run(finished_at DESC)');
        },
    },
];

/** 读取某列是否存在 */
async function hasColumn(db, table, column) {
    try {
        const rows = await db.prepare(`PRAGMA table_info(${table})`).all({});
        return rows.some((r) => String(r.name) === column);
    } catch {
        return false;
    }
}

async function addColumnIfMissing(db, table, column, type) {
    if (await hasColumn(db, table, column)) return;
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

/**
 * 创建关联表 + 索引 + 触发器 + 首次填充
 * 触发器统一用 INSERT OR IGNORE + SELECT DISTINCT，避免标签重复导致主键冲突
 * （1.0.2 修过的 1171888 重复 tag 问题即由此而来）
 */
async function ensureAssocTable(db, {table, column, jsonColumn, indexName}) {
    await db.exec(`
        CREATE TABLE IF NOT EXISTS ${table} (
            comic_id INTEGER NOT NULL,
            ${column} TEXT NOT NULL,
            PRIMARY KEY (comic_id, ${column})
        )
    `);
    await db.exec(`CREATE INDEX IF NOT EXISTS ${indexName} ON ${table}(${column})`);
    await db.exec(`DROP TRIGGER IF EXISTS ${table}_ai`);
    await db.exec(`DROP TRIGGER IF EXISTS ${table}_au`);
    await db.exec(`DROP TRIGGER IF EXISTS ${table}_ad`);
    await db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_ai AFTER INSERT ON comic_meta BEGIN
        INSERT OR IGNORE INTO ${table}(comic_id, ${column})
        SELECT DISTINCT new.id, TRIM(t.value) FROM json_each(CASE WHEN json_valid(new.${jsonColumn}) THEN new.${jsonColumn} ELSE '[]' END) t;
    END`);
    await db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_au AFTER UPDATE ON comic_meta BEGIN
        DELETE FROM ${table} WHERE comic_id = old.id;
        INSERT OR IGNORE INTO ${table}(comic_id, ${column})
        SELECT DISTINCT new.id, TRIM(t.value) FROM json_each(CASE WHEN json_valid(new.${jsonColumn}) THEN new.${jsonColumn} ELSE '[]' END) t;
    END`);
    await db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_ad AFTER DELETE ON comic_meta BEGIN
        DELETE FROM ${table} WHERE comic_id = old.id;
    END`);

    // 首次填充：仅在表为空时执行（避免每次启动都全表扫描 5.6GB 库）
    try {
        const count = (await db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get({})).c;
        if (Number(count) === 0) {
            await db.exec(`INSERT OR IGNORE INTO ${table}(comic_id, ${column})
                SELECT DISTINCT c.id, TRIM(t.value) FROM comic_meta c, json_each(CASE WHEN json_valid(c.${jsonColumn}) THEN c.${jsonColumn} ELSE '[]' END) t`);
        }
    } catch (_) { /* 填充失败不阻断启动，后续可通过 rebuild-cache 重建 */ }
}

/** 读取当前库版本（读取失败会抛出：绝不能假装版本是 0 然后跑基线 DDL） */
async function getSchemaVersion(db) {
    const row = await db.prepare('PRAGMA user_version').get({});
    const v = row ? (row.user_version ?? Object.values(row)[0]) : 0;
    return Number(v) || 0;
}

/**
 * 执行所有未应用的迁移。
 * @param db  已连接的数据库
 * @param log 可选日志函数
 * @return {{from:number, to:number, applied:string[]}}
 */
async function migrate(db, log = () => {}) {
    let current;
    try {
        current = await getSchemaVersion(db);
    } catch (e) {
        // 读不到版本时若当成 0，会误判为全新库并执行基线 DDL，风险更大
        throw new Error(`数据库无法读取（可能被其他实例占用或磁盘异常）：${e.message || e}`);
    }
    const target = MIGRATIONS.length ? MIGRATIONS[MIGRATIONS.length - 1].version : 0;

    // 库版本高于代码：只可能是用户降级了应用。
    // 不做任何 DDL（避免误伤新版本数据），仅告警。
    if (current > target) {
        log(`[db] 数据库版本(${current}) 高于代码(${target})，跳过迁移（可能是降级运行）`);
        return {from: current, to: current, applied: []};
    }

    const applied = [];
    for (const m of MIGRATIONS) {
        if (m.version <= current) continue;
        log(`[db] 迁移 ${m.version}: ${m.name}`);
        try {
            await m.up(db);
            // PRAGMA 不支持参数绑定，版本号来自代码常量，无注入风险
            await db.exec(`PRAGMA user_version = ${Number(m.version)}`);
            applied.push(`${m.version}:${m.name}`);
        } catch (e) {
            // 单条失败即中止，保留 user_version 在上一版，便于下次重试
            const err = new Error(`数据库迁移失败（v${m.version} ${m.name}）：${e.message || e}`);
            err.cause = e;
            throw err;
        }
    }

    const to = await getSchemaVersion(db);
    return {from: current, to, applied};
}

module.exports = {
    MIGRATIONS,
    migrate,
    getSchemaVersion,
    ensureAssocTable,
    hasColumn,
    addColumnIfMissing,
    TARGET_VERSION: MIGRATIONS.length ? MIGRATIONS[MIGRATIONS.length - 1].version : 0,
};
