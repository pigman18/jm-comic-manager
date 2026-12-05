'use strict'

const fs = require('node:fs');
const path = require('node:path');

const {mkdirSyncIfNotExists, listFiles, writeToFileSync, getBaseName} = require('../util/file');
const {openDatabase} = require('../util/sqlite-compat');
const {PHASE, STATE} = require('./protocol');
const {migrate} = require('./migrations');

/**
 * JM 模块数据存储
 * @param manifest      JM 模块应用配置
 * @param ctx           上下文对象
 * @param message     JM 模块消息分发器
 * @param config      JM 模块用户配置
 * @return {object}
 */
function createStore(manifest, ctx, message, config, crawler) {
    let dbPath = path.resolve(`${config.dataDir}/jm.bundle.sqlite`);
    let database = null;
    let insertSQl = `
    INSERT INTO comic_meta (
      id, name, images, addtime, description, total_views, likes,
      series, series_id, comment_total, author, tags, works, actors,
      related_list, liked, is_favorite, is_aids, price, purchased,
      create_time, update_time
    )
    VALUES (
      @id, @name, @images, @addtime, @description, @total_views, @likes,
      @series, @series_id, @comment_total, @author, @tags, @works, @actors,
      @related_list, @liked, @is_favorite, @is_aids, @price, @purchased,
      strftime('%s','now'), strftime('%s','now')
    )
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      images = EXCLUDED.images,
      addtime = EXCLUDED.addtime,
      description = EXCLUDED.description,
      total_views = EXCLUDED.total_views,
      likes = EXCLUDED.likes,
      series = EXCLUDED.series,
      series_id = EXCLUDED.series_id,
      comment_total = EXCLUDED.comment_total,
      author = EXCLUDED.author,
      tags = EXCLUDED.tags,
      works = EXCLUDED.works,
      actors = EXCLUDED.actors,
      related_list = EXCLUDED.related_list,
      liked = EXCLUDED.liked,
      is_favorite = EXCLUDED.is_favorite,
      is_aids = EXCLUDED.is_aids,
      price = EXCLUDED.price,
      purchased = EXCLUDED.purchased,
      create_time = comic_meta.create_time,
      update_time = strftime('%s','now');
  `;

    /**
     * 数组去重（保持原顺序）。
     * 关联表 comic_meta_tag / comic_meta_author / comic_work / comic_meta_actor
     * 以 (comic_id, value) 为主键，若 JSON 数组里存在重复项（如 1171888 的 tags 里「巨乳」出现两次），
     * 触发器逐项 INSERT 时会触发 UNIQUE constraint failed。写入前先去重可从根本上避免。
     */
    function dedupeValues(list, { trim = false } = {}) {
        const seen = new Set();
        const out = [];
        for (const item of (Array.isArray(list) ? list : [])) {
            const value = trim ? String(item).trim() : item;
            const key = typeof value === 'string' ? value : JSON.stringify(value);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(value);
        }
        return out;
    }

    function jsonRowToDb(obj) {
        return {
            id: Number(obj.id),
            name: String(obj.name ?? ''),
            images: JSON.stringify(obj.images || []),
            addtime: String(obj.addtime ?? ''),
            description: String(obj.description ?? ''),
            total_views: String(obj.total_views ?? ''),
            likes: String(obj.likes ?? ''),
            series: JSON.stringify((obj.series || []).map((ep) => ({
                id: String(ep.id),
                name: ep.name || ep.title || ep.text,
                sort: String(ep.sort ?? ''),
            }))),
            series_id: String(obj.series_id ?? ''),
            comment_total: String(obj.comment_total ?? ''),
            author: JSON.stringify(dedupeValues(obj.author)),
            tags: JSON.stringify(dedupeValues(obj.tags, { trim: true })),
            works: JSON.stringify(dedupeValues(obj.works)),
            actors: JSON.stringify(dedupeValues(obj.actors)),
            related_list: JSON.stringify(obj.related_list || []),
            liked: obj.liked ? 1 : 0,
            is_favorite: obj.is_favorite ? 1 : 0,
            is_aids: obj.is_aids ? 1 : 0,
            price: Number(obj.price) || 0,
            purchased: String(obj.purchased ?? ''),
        };
    }

    /** 将 DB 行转为 JmMeta JSON */
    function dbRowToJson(row) {
        const parseJson = (s, fb) => {
            if (s == null || s === '') return fb;
            if (typeof s !== 'string') return s;
            return JSON.parse(s);
        };
        const images = parseJson(row.images, []);
        return {
            id: row.id != null && typeof row.id === 'bigint' ? Number(row.id) : row.id,
            name: row.name,
            images,
            cover: images[0] || null,
            addtime: row.addtime,
            description: row.description,
            total_views: row.total_views,
            likes: row.likes,
            series: parseJson(row.series, []),
            series_id: row.series_id,
            comment_total: row.comment_total,
            author: parseJson(row.author, []),
            tags: parseJson(row.tags, []),
            works: parseJson(row.works, []),
            actors: parseJson(row.actors, []),
            related_list: parseJson(row.related_list, []),
            liked: !!row.liked,
            is_favorite: !!row.is_favorite,
            is_aids: !!row.is_aids,
            price: row.price,
            purchased: row.purchased,
            create_time: row.create_time,
            update_time: row.update_time,
        };
    }

    async function connect() {
        if (database) return database;
        mkdirSyncIfNotExists(path.dirname(dbPath));
        database = openDatabase(dbPath);
        // 表结构、索引、关联表触发器统一由迁移管理（幂等，禁止全表重写）
        await migrate(database, (msg) => console.log(msg));
        return database;
    }

    async function saveOrUpdateBatch(anyList, toRow) {
        let conn = await connect();
        await conn.exec('BEGIN TRANSACTION');
        const stmt = conn.prepare(insertSQl);
        for (let obj of anyList) {
            let row = await toRow(obj);
            if (row) await stmt.run(row);
        }
        await conn.exec('COMMIT');
    }

    async function saveOrUpdate(row) {
        let conn = await connect();
        const stmt = conn.prepare(insertSQl);
        await stmt.run(row);
    }

    /**
     * 下载完成后，把本地入库时间和本地记录更新时间统一改成下载完成时间。
     * 站内本子更新时间 addtime 保持原值；普通元数据更新仍沿用 saveOrUpdate 的默认时间。
     */
    async function setDownloadedAt(id, timestamp) {
        const comicId = Number(id);
        const at = Math.floor(Number(timestamp));
        if (!Number.isFinite(comicId) || comicId < 1 || !Number.isFinite(at) || at < 1) {
            throw new Error('设置下载完成时间参数无效');
        }
        const conn = await connect();
        await conn.prepare(`
            UPDATE comic_meta
            SET create_time = ?, update_time = ?
            WHERE id = ?
        `).run([at, at, comicId]);
    }

    // ============ comicMeta sub-module ============

    async function has(id) {
        let conn = await connect();
        let total = (await conn.prepare('SELECT COUNT(1) as c FROM comic_meta WHERE id = ?').get(id)).c;
        return total !== 0;
    }

    async function get(id) {
        let conn = await connect();
        return await conn.prepare('SELECT * FROM comic_meta WHERE id = ?').get(id);
    }

    /** @deprecated 全表扫描，大数据量下性能差；优先使用 page() */
    async function list() {
        let conn = await connect();
        return await conn.prepare('SELECT * FROM comic_meta').all({});
    }

    async function listTags(query) {
        if (!query) return [];
        const conn = await connect();
        const rows = await conn.prepare('SELECT DISTINCT tag FROM comic_meta_tag WHERE tag LIKE ? AND tag != \'\' LIMIT 100').all(`%${query}%`);
        return rows.map(r => r.tag);
    }

    async function syncAllTags() {
        const conn = await connect();
        await conn.exec('DELETE FROM comic_meta_tag');
        await conn.exec(`INSERT OR IGNORE INTO comic_meta_tag(comic_id, tag)
            SELECT c.id, TRIM(t.value) FROM comic_meta c, json_each(CASE WHEN json_valid(c.tags) THEN c.tags ELSE '[]' END) t`);
    }

    async function syncAllAuthors() {
        const conn = await connect();
        await conn.exec('DELETE FROM comic_meta_author');
        await conn.exec(`INSERT OR IGNORE INTO comic_meta_author(comic_id, author)
            SELECT c.id, TRIM(t.value) FROM comic_meta c, json_each(CASE WHEN json_valid(c.author) THEN c.author ELSE '[]' END) t`);
    }

    async function listWorks(query) {
        const conn = await connect();
        let rows;
        if (query) {
            rows = await conn.prepare('SELECT DISTINCT work FROM comic_work WHERE work LIKE ? AND work != \'\' ORDER BY work LIMIT 100').all(`%${query}%`);
        } else {
            rows = await conn.prepare('SELECT DISTINCT work FROM comic_work WHERE work != \'\' ORDER BY work').all({});
        }
        return rows.map(r => r.work);
    }

    async function syncAllWorks() {
        const conn = await connect();
        await conn.exec('DELETE FROM comic_work');
        await conn.exec(`INSERT OR IGNORE INTO comic_work(comic_id, work)
            SELECT c.id, TRIM(t.value) FROM comic_meta c, json_each(CASE WHEN json_valid(c.works) THEN c.works ELSE '[]' END) t`);
    }

    async function listActors(query) {
        if (!query) return [];
        const conn = await connect();
        const rows = await conn.prepare('SELECT DISTINCT actor FROM comic_meta_actor WHERE actor LIKE ? AND actor != \'\' LIMIT 100').all(`%${query}%`);
        return rows.map(r => r.actor);
    }

    async function syncAllActors() {
        const conn = await connect();
        await conn.exec('DELETE FROM comic_meta_actor');
        await conn.exec(`INSERT OR IGNORE INTO comic_meta_actor(comic_id, actor)
            SELECT c.id, TRIM(t.value) FROM comic_meta c, json_each(CASE WHEN json_valid(c.actors) THEN c.actors ELSE '[]' END) t`);
    }

    async function page(qo) {
        const conn = await connect();
        const { name, author, id, tags, works, actors, kind, banned, starred, sort, order, page, pageSize, availDir } = qo;

        const parts = ['1=1'];
        const params = {};

        if (id) {
            parts.push('CAST(id AS TEXT) LIKE @i');
            params.i = `%${id}%`;
        } else {
            parts.push("(series_id IS NULL OR series_id = '' OR series_id = '0' OR series_id = id)");
        }
        if (kind === 'single') {
            parts.push("(series IS NULL OR series = '' OR series = '[]' OR json_array_length(series) < 2)");
        }
        if (kind === 'series') {
            parts.push("json_array_length(COALESCE(series, '[]')) > 1");
        }
        if (banned === 'true') {
            parts.push('comic_meta.id IN (SELECT id FROM comic_ban)');
        } else {
            parts.push('comic_meta.id NOT IN (SELECT id FROM comic_ban)');
        }
        if (starred === 'true') {
            parts.push('comic_meta.id IN (SELECT id FROM comic_star)');
        }
        if (availDir) {
            const zipIds = listFiles(availDir)
                .filter(f => f.endsWith('.zip'))
                .map(f => Number.parseInt(getBaseName(f)))
                .filter(n => Number.isFinite(n));
            if (zipIds.length > 0) {
                const clauses = zipIds.map((_, i) => `@avail${i}`);
                parts.push(`id IN (${clauses.join(',')})`);
                zipIds.forEach((id, i) => { params[`avail${i}`] = id; });
            } else {
                parts.push('0');
            }
        }

        // 严格匹配 author（多个逗号分隔，AND 语义）
        if (author) {
            author.split(',').filter(Boolean).forEach((a, i) => {
                parts.push(`EXISTS (SELECT 1 FROM comic_meta_author WHERE comic_id = comic_meta.id AND author = @author${i})`);
                params[`author${i}`] = a.trim();
            });
        }
        // 严格匹配 tags（多个逗号分隔，AND 语义）
        if (tags) {
            tags.split(',').filter(Boolean).forEach((t, i) => {
                parts.push(`EXISTS (SELECT 1 FROM comic_meta_tag WHERE comic_id = comic_meta.id AND tag = @tag${i})`);
                params[`tag${i}`] = t.trim();
            });
        }
        // 严格匹配 works（多个逗号分隔，AND 语义）
        if (works) {
            works.split(',').filter(Boolean).forEach((w, i) => {
                parts.push(`EXISTS (SELECT 1 FROM comic_work WHERE comic_id = comic_meta.id AND work = @work${i})`);
                params[`work${i}`] = w.trim();
            });
        }
        // 严格匹配 actors（多个逗号分隔，AND 语义）
        if (actors) {
            actors.split(',').filter(Boolean).forEach((a, i) => {
                parts.push(`EXISTS (SELECT 1 FROM comic_meta_actor WHERE comic_id = comic_meta.id AND actor = @actor${i})`);
                params[`actor${i}`] = a.trim();
            });
        }
        // 关键词 LIKE 匹配（name/author/tags/description）
        if (name) {
            parts.push('(name LIKE @kw OR author LIKE @kw OR tags LIKE @kw OR description LIKE @kw)');
            params.kw = `%${name}%`;
        }

        const where = parts.join(' AND ');
        const orderBy = sort || 'update_time';
        const orderDir = order === 'ASC' ? 'ASC' : 'DESC';

        const sql = 'SELECT * FROM comic_meta';
        const countSQL = `SELECT COUNT(*) as c FROM (${sql} WHERE ${where})`;
        const dataSQL = `${sql} WHERE ${where} ORDER BY ${orderBy} ${orderDir} LIMIT @lim OFFSET @off`;
        const total = (await conn.prepare(countSQL).get(params)).c;
        const rows = await conn.prepare(dataSQL).all({ ...params, lim: pageSize, off: (page - 1) * pageSize });
        return { total, rows };
    }

    /**
     * 只读 SQL 查询（给 AI 自由查库用）。
     * 只允许 SELECT，拒绝多语句与写操作/元操作，行数截断到 maxRows。
     */
    async function rawQuery(sql, maxRows = 200) {
        const text = String(sql || '').trim();
        if (!/^select\b/i.test(text)) throw new Error('只允许 SELECT 查询');
        if (/;/.test(text.replace(/;\s*$/, ''))) throw new Error('不允许多条语句');
        if (/\b(insert|update|delete|drop|create|alter|attach|detach|pragma|vacuum|reindex|replace|begin|commit|rollback|savepoint)\b/i.test(text)) {
            throw new Error('只允许只读查询');
        }
        const conn = await connect();
        const rows = await conn.prepare(text).all();
        const capped = rows.slice(0, Math.max(1, Math.min(500, Number(maxRows) || 200)));
        return {rows: capped, returned: capped.length, truncated: rows.length > capped.length};
    }

    const comicMeta = {
        has,
        get,
        list,
        listTags,
        listWorks,
        listActors,
        page,
        rawQuery,
        syncAllTags,
        syncAllAuthors,
        syncAllWorks,
        syncAllActors,
        saveOrUpdate,
        saveOrUpdateBatch,
        setDownloadedAt,
    };

    // ============ comicRead sub-module ============

    async function saveRead(episodeId) {
        const conn = await connect();
        const existing = await conn.prepare('SELECT id FROM comic_read WHERE id = ?').get(episodeId);
        if (existing) return;
        await conn.prepare('INSERT INTO comic_read (id) VALUES (?)').run(episodeId);
    }

    async function checkReads(ids) {
        if (!Array.isArray(ids) || ids.length === 0) return [];
        const conn = await connect();
        const placeholders = ids.map(() => '?').join(',');
        const rows = await conn.prepare(`SELECT id FROM comic_read WHERE id IN (${placeholders})`).all(ids);
        return rows.map(r => (typeof r.id === 'bigint' ? Number(r.id) : r.id));
    }

    const comicRead = {
        saveRead,
        checkReads,
    };

    // ============ comicBan sub-module ============

    async function addBan(comicId) {
        const conn = await connect();
        const existing = await conn.prepare('SELECT id FROM comic_ban WHERE id = ?').get(comicId);
        if (existing) return false;
        await conn.prepare('INSERT INTO comic_ban (id) VALUES (?)').run(comicId);
        return true;
    }

    async function removeBan(comicId) {
        const conn = await connect();
        const existing = await conn.prepare('SELECT id FROM comic_ban WHERE id = ?').get(comicId);
        if (!existing) return false;
        await conn.prepare('DELETE FROM comic_ban WHERE id = ?').run(comicId);
        return true;
    }

    async function listBans() {
        const conn = await connect();
        const rows = await conn.prepare('SELECT id FROM comic_ban ORDER BY banned_time DESC').all({});
        return rows.map(r => (typeof r.id === 'bigint' ? Number(r.id) : r.id));
    }

    async function checkBans(ids) {
        if (!Array.isArray(ids) || ids.length === 0) return [];
        const conn = await connect();
        const placeholders = ids.map(() => '?').join(',');
        const rows = await conn.prepare(`SELECT id FROM comic_ban WHERE id IN (${placeholders})`).all(ids);
        return rows.map(r => (typeof r.id === 'bigint' ? Number(r.id) : r.id));
    }

    async function toggleBan(comicId) {
        const existing = await addBan(comicId);
        if (existing) return true;
        await removeBan(comicId);
        return false;
    }

    const comicBan = {
        addBan,
        removeBan,
        listBans,
        checkBans,
        toggleBan,
    };

    // ============ comicStar sub-module ============

    async function addStar(comicId) {
        const conn = await connect();
        const existing = await conn.prepare('SELECT id FROM comic_star WHERE id = ?').get(comicId);
        if (existing) return false;
        await conn.prepare('INSERT INTO comic_star (id) VALUES (?)').run(comicId);
        return true;
    }

    async function removeStar(comicId) {
        const conn = await connect();
        const existing = await conn.prepare('SELECT id FROM comic_star WHERE id = ?').get(comicId);
        if (!existing) return false;
        await conn.prepare('DELETE FROM comic_star WHERE id = ?').run(comicId);
        return true;
    }

    async function listStars() {
        const conn = await connect();
        const rows = await conn.prepare('SELECT id FROM comic_star ORDER BY star_time DESC').all({});
        return rows.map(r => (typeof r.id === 'bigint' ? Number(r.id) : r.id));
    }

    async function checkStars(ids) {
        if (!Array.isArray(ids) || ids.length === 0) return [];
        const conn = await connect();
        const placeholders = ids.map(() => '?').join(',');
        const rows = await conn.prepare(`SELECT id FROM comic_star WHERE id IN (${placeholders})`).all(ids);
        return rows.map(r => (typeof r.id === 'bigint' ? Number(r.id) : r.id));
    }

    async function toggleStar(comicId) {
        const existing = await addStar(comicId);
        if (existing) return true;
        await removeStar(comicId);
        return false;
    }

    const comicStar = {
        addStar,
        removeStar,
        listStars,
        checkStars,
        toggleStar,
    };

    // ============ comicHistory sub-module ============
    // 阅读历史按「作品(album)」聚合：同一作品重复阅读只更新时间与最后阅读的章节。

    async function saveHistory(albumId, episodeId) {
        const album = Math.floor(Number(albumId));
        if (!Number.isFinite(album) || album < 1) return;
        let ep = Math.floor(Number(episodeId));
        if (!Number.isFinite(ep) || ep < 1) ep = album;
        const conn = await connect();
        await conn.prepare(`
            INSERT INTO comic_history (album_id, episode_id, read_time)
            VALUES (@album, @ep, strftime('%s','now'))
            ON CONFLICT (album_id) DO UPDATE SET
                episode_id = excluded.episode_id,
                read_time = excluded.read_time
        `).run({album, ep});
    }

    async function listHistory({page = 1, pageSize = 20, q = '', sort = 'read'} = {}) {
        const conn = await connect();
        const limit = Math.min(100, Math.max(1, Number(pageSize) || 20));
        const offset = (Math.max(1, Number(page) || 1) - 1) * limit;
        const kw = String(q || '').trim();
        const params = {lim: limit, off: offset};
        let where = '';
        if (kw) {
            where = `WHERE (m.name LIKE @kw OR m.author LIKE @kw OR CAST(h.album_id AS TEXT) LIKE @kw)`;
            params.kw = `%${kw}%`;
        }
        const total = Number((await conn.prepare(`
            SELECT COUNT(*) AS c
            FROM comic_history h
            LEFT JOIN comic_meta m ON m.id = h.album_id
            ${where}
        `).get(params.kw ? {kw: params.kw} : {}))?.c || 0);
        const orderBy = sort === 'added' ? 'm.create_time DESC, h.read_time DESC' : 'h.read_time DESC';
        const rows = await conn.prepare(`
            SELECT h.album_id AS album_id, h.episode_id AS episode_id, h.read_time AS read_time, m.*
            FROM comic_history h
            LEFT JOIN comic_meta m ON m.id = h.album_id
            ${where}
            ORDER BY ${orderBy}
            LIMIT @lim OFFSET @off
        `).all(params);
        return {total, rows};
    }

    async function removeHistory(albumId) {
        const album = Math.floor(Number(albumId));
        if (!Number.isFinite(album)) return;
        const conn = await connect();
        await conn.prepare('DELETE FROM comic_history WHERE album_id = ?').run([album]);
    }

    async function clearHistory() {
        const conn = await connect();
        await conn.prepare('DELETE FROM comic_history').run();
    }

    const comicHistory = {
        save: saveHistory,
        list: listHistory,
        remove: removeHistory,
        clear: clearHistory,
    };

    async function runLocal2Db() {
        let startTime = new Date().getTime();
        message?.onMessage({
            phase: PHASE.SYNC_LOCAL_TO_DB,
            state: STATE.START,
            startTime,
            complete: 0,
            total: 0
        });
        const infoDir = path.join(config.dataDir, 'info');
        const files = listFiles(infoDir)
            .filter((f) => f.endsWith('.json'));
        let imported = 0;
        await saveOrUpdateBatch(files, async (file) => {
            try {
                let number = Number.parseInt(getBaseName(file));
                let info = JSON.parse(fs.readFileSync(file, 'utf-8'));
                if (!info) {
                    return null;
                }
                return jsonRowToDb(info);
            } catch (e) {
                message?.onMessage({
                    phase: PHASE.SYNC_LOCAL_TO_DB,
                    state: STATE.ERROR,
                    startTime,
                    error: e
                });
                return null;
            } finally {
                imported += 1;
                message?.onMessage({
                    phase: PHASE.SYNC_LOCAL_TO_DB,
                    state: STATE.RUNNING,
                    startTime,
                    complete: imported,
                    total: files.length
                });
            }
        });
        message?.onMessage({
            phase: PHASE.SYNC_LOCAL_TO_DB,
            state: STATE.SUCCESS,
            startTime,
            endTime: new Date().getTime(),
            complete: files.length,
            total: files.length
        });
        return imported;
    }

    async function runDb2Local() {
        let startTime = new Date().getTime();
        message?.onMessage({
            phase: PHASE.SYNC_DB_TO_LOCAL,
            state: STATE.START,
            startTime,
            complete: 0,
            total: 0
        });
        const infoDir = path.join(config.dataDir, 'info');
        mkdirSyncIfNotExists(infoDir);
        const rows = (await comicMeta.list()) || [];
        let imported = 0;
        for (const row of rows) {
            try {
                writeToFileSync(
                    path.join(infoDir, `${row.id}.json`),
                    JSON.stringify(dbRowToJson(row), null, 2),
                );
            } catch (e) {
                message?.onMessage({
                    phase: PHASE.SYNC_DB_TO_LOCAL,
                    state: STATE.ERROR,
                    startTime,
                    error: e
                });
            } finally {
                imported += 1;
                message?.onMessage({
                    phase: PHASE.SYNC_DB_TO_LOCAL,
                    state: STATE.RUNNING,
                    startTime,
                    complete: imported,
                    total: rows.length
                });
            }
        }
        message?.onMessage({
            phase: PHASE.SYNC_DB_TO_LOCAL,
            state: STATE.SUCCESS,
            startTime,
            endTime: new Date().getTime(),
            complete: rows.length,
            total: rows.length
        });
        return rows.length;
    }

    async function close() {
        if (database) {
            try {
                await database.close();
            } catch {
                /* */
            }
            database = null;
        }
    }

    /**
     * 作品简介（多来源）：一本漫画每个来源存一条
     * 排序：完整简介优先，其次 blurb，再按抓取时间倒序
     */
    const comicDescription = {
        async list(comicId) {
            const conn = await connect();
            return await conn.prepare(`
                SELECT comic_id, source, source_name, code, url, content, lang, quality, fetched_at,
                       checked_at, checked_status, checked_message
                FROM comic_description
                WHERE comic_id = ?
                ORDER BY CASE quality WHEN 'full' THEN 0 WHEN 'blurb' THEN 1 ELSE 2 END, fetched_at DESC
            `).all(Number(comicId));
        },

        async upsert(row) {
            const conn = await connect();
            await conn.prepare(`
                INSERT INTO comic_description
                    (comic_id, source, source_name, code, url, content, lang, quality, fetched_at,
                     checked_at, checked_status, checked_message)
                VALUES
                    (@comic_id, @source, @source_name, @code, @url, @content, @lang, @quality, @fetched_at,
                     @checked_at, @checked_status, @checked_message)
                ON CONFLICT (comic_id, source) DO UPDATE SET
                    source_name = EXCLUDED.source_name,
                    code = EXCLUDED.code,
                    url = EXCLUDED.url,
                    content = EXCLUDED.content,
                    lang = EXCLUDED.lang,
                    quality = EXCLUDED.quality,
                    fetched_at = EXCLUDED.fetched_at,
                    checked_at = EXCLUDED.checked_at,
                    checked_status = EXCLUDED.checked_status,
                    checked_message = EXCLUDED.checked_message
            `).run({
                comic_id: Number(row.comic_id),
                source: String(row.source),
                source_name: row.source_name == null ? '' : String(row.source_name),
                code: row.code == null ? '' : String(row.code),
                url: row.url == null ? '' : String(row.url),
                content: String(row.content || ''),
                lang: row.lang == null ? '' : String(row.lang),
                quality: row.quality == null ? '' : String(row.quality),
                fetched_at: Number(row.fetched_at) || Math.floor(Date.now() / 1000),
                checked_at: Number(row.checked_at) || Math.floor(Date.now() / 1000),
                checked_status: row.checked_status == null ? 'found' : String(row.checked_status),
                checked_message: row.checked_message == null ? '' : String(row.checked_message),
            });
        },

        /** 记录某个源查过这本：没抓到也落一行空内容，避免每次都重跑 */
        async markChecked(comicId, source, status, message = '') {
            const conn = await connect();
            await conn.prepare(`
                INSERT INTO comic_description
                    (comic_id, source, source_name, code, url, content, lang, quality, fetched_at,
                     checked_at, checked_status, checked_message)
                VALUES (?, ?, '', '', '', '', '', '', 0, ?, ?, ?)
                ON CONFLICT (comic_id, source) DO UPDATE SET
                    checked_at = excluded.checked_at,
                    checked_status = excluded.checked_status,
                    checked_message = excluded.checked_message
            `).run([
                Number(comicId), String(source),
                Math.floor(Date.now() / 1000), String(status), String(message || ''),
            ]);
        },

        async checkedCount(comicId) {
            const conn = await connect();
            const row = await conn.prepare("SELECT COUNT(1) AS c FROM comic_description WHERE comic_id = ? AND source <> 'manual' AND checked_status IN ('found','empty','error')")
                .get(Number(comicId));
            return Number(row?.c) || 0;
        },

        /** 各源累计抓取统计：成功 = 找到且正文非空 */
        async sourceStats() {
            const conn = await connect();
            const rows = await conn.prepare(`
                SELECT source,
                       SUM(CASE WHEN checked_status = 'found' AND TRIM(COALESCE(content, '')) <> '' THEN 1 ELSE 0 END) AS success,
                       COUNT(1) AS checked
                FROM comic_description
                WHERE source <> 'manual'
                GROUP BY source
            `).all();
            return rows.map((row) => ({
                source: String(row.source),
                success: Number(row.success) || 0,
                checked: Number(row.checked) || 0,
            }));
        },

        /** 共享导出用：指定源的「找到 / 确认没有」记录，不含失败与手写 */
        async listForShare(sourceIds = []) {
            const conn = await connect();
            const ids = (Array.isArray(sourceIds) ? sourceIds : []).filter(Boolean).map(String);
            if (!ids.length) return [];
            const marks = ids.map(() => '?').join(',');
            return await conn.prepare(`
                SELECT comic_id, source, source_name, code, url, content, lang, quality, fetched_at,
                       checked_status, checked_message
                FROM comic_description
                WHERE source IN (${marks}) AND checked_status IN ('found', 'empty')
                ORDER BY source ASC, comic_id ASC
            `).all(ids);
        },

        /**
         * 共享导入合并：只补缺，不覆盖本地已有正文。
         * - 本地没有该 (comic_id, source) → 新增
         * - 本地是空内容、导入有正文 → 补全
         * - 其余（本地已有正文 / 都是空）→ 跳过
         */
        async mergeShared(rows) {
            const conn = await connect();
            const now = Math.floor(Date.now() / 1000);
            const COLS = 'comic_id, source, source_name, code, url, content, lang, quality, fetched_at, checked_at, checked_status, checked_message';
            const VALUES = '(?,?,?,?,?,?,?,?,?,?,?,?)';
            const CHUNK = 200;
            const deduped = new Map();
            for (const row of (Array.isArray(rows) ? rows : [])) {
                deduped.set(`${row.comic_id}\u0000${row.source}`, row);
            }
            const bySource = new Map();
            for (const row of deduped.values()) {
                const key = String(row.source);
                if (!bySource.has(key)) bySource.set(key, []);
                bySource.get(key).push(row);
            }
            let inserted = 0;
            let upgraded = 0;
            let skipped = 0;
            const paramsOf = (r) => [
                Number(r.comic_id), String(r.source), r.source_name == null ? '' : String(r.source_name),
                r.code == null ? '' : String(r.code), r.url == null ? '' : String(r.url),
                String(r.content ?? ''), r.lang == null ? '' : String(r.lang), r.quality == null ? '' : String(r.quality),
                Number(r.fetched_at) || 0, now, String(r.checked_status || 'empty'),
                r.checked_message == null ? '' : String(r.checked_message),
            ];
            for (const [source, list] of bySource) {
                const existingRows = await conn.prepare(
                    "SELECT comic_id, TRIM(COALESCE(content, '')) AS content FROM comic_description WHERE source = ?"
                ).all(source);
                const existing = new Map(existingRows.map((r) => [Number(r.comic_id), String(r.content || '')]));
                const inserts = [];
                const upgrades = [];
                for (const row of list) {
                    if (!existing.has(Number(row.comic_id))) inserts.push(row);
                    else if (!existing.get(Number(row.comic_id)) && String(row.content || '').trim()) upgrades.push(row);
                    else skipped += 1;
                }
                for (let i = 0; i < inserts.length; i += CHUNK) {
                    const part = inserts.slice(i, i + CHUNK);
                    await conn.prepare(
                        `INSERT OR IGNORE INTO comic_description (${COLS}) VALUES ${part.map(() => VALUES).join(',')}`
                    ).run(part.flatMap(paramsOf));
                }
                for (let i = 0; i < upgrades.length; i += CHUNK) {
                    const part = upgrades.slice(i, i + CHUNK);
                    await conn.prepare(`
                        INSERT INTO comic_description (${COLS}) VALUES ${part.map(() => VALUES).join(',')}
                        ON CONFLICT (comic_id, source) DO UPDATE SET
                            source_name = excluded.source_name,
                            code = excluded.code,
                            url = excluded.url,
                            content = excluded.content,
                            lang = excluded.lang,
                            quality = excluded.quality,
                            fetched_at = excluded.fetched_at,
                            checked_at = excluded.checked_at,
                            checked_status = excluded.checked_status,
                            checked_message = excluded.checked_message
                        WHERE TRIM(COALESCE(comic_description.content, '')) = ''
                    `).run(part.flatMap(paramsOf));
                }
                inserted += inserts.length;
                upgraded += upgrades.length;
            }
            return {inserted, upgraded, skipped};
        },

        async remove(comicId, source) {
            const conn = await connect();
            await conn.prepare('DELETE FROM comic_description WHERE comic_id = ? AND source = ?')
                .run(Number(comicId), String(source));
        },

        async count(comicId) {
            const conn = await connect();
            const row = await conn.prepare('SELECT COUNT(1) AS c FROM comic_description WHERE comic_id = ?').get(Number(comicId));
            return Number(row?.c) || 0;
        },
    }

    /**
     * 单本刮削运行记录：每次「立即刮削」按源写一行，空态面板展示最近结果
     */
    const comicScrapeLog = {
        async add(row) {
            const conn = await connect();
            await conn.prepare(`
                INSERT INTO comic_scrape_log
                    (comic_id, source, status, message, code, url, detail, started_at, finished_at)
                VALUES (?,?,?,?,?,?,?,?,?)
            `).run([
                Number(row.comic_id), String(row.source), String(row.status),
                row.message == null ? '' : String(row.message),
                row.code == null ? '' : String(row.code),
                row.url == null ? '' : String(row.url),
                row.detail == null ? '' : String(row.detail),
                Number(row.started_at) || 0, Number(row.finished_at) || 0,
            ]);
        },

        async list(comicId, limit = 20) {
            const conn = await connect();
            const max = Math.max(1, Math.min(100, Number(limit) || 20));
            return await conn.prepare(`
                SELECT id, comic_id, source, status, message, code, url, detail, started_at, finished_at
                FROM comic_scrape_log
                WHERE comic_id = ?
                ORDER BY finished_at DESC, id DESC
                LIMIT ${max}
            `).all(Number(comicId));
        },
    }

    /**
     * 自动化任务：取下一本、完成状态缓存、运行记录
     * 取目标只反连接状态表，不更新 / 重写 comic_meta 任何行。
     */
    const automationSortMap = {
        id: 'id',
        addtime: 'addtime',
        create_time: 'create_time',
    }

    const comicAutomation = {
        async nextTargets({ sourceKey, sourceIds = [], sortBy = 'create_time', direction = 'asc', limit = 1, now = Math.floor(Date.now() / 1000) } = {}) {
            const conn = await connect();
            const isRandom = String(sortBy).toLowerCase() === 'random';
            const sortCol = automationSortMap[String(sortBy)] || 'create_time';
            const dir = String(direction).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
            const max = Math.max(1, Math.min(50, Number(limit) || 1));
            // 「处理过就算」：state 有记录（自动化跑过）或 description 有记录（手动刮过）的书
            // 一律不再入队，不再因源失败冷却重跑。
            const sql = (extraWhere, orderBy) => `
                SELECT c.id, c.name, c.author, c.images, c.addtime, c.create_time, c.update_time
                FROM comic_meta c
                WHERE (c.series_id IS NULL OR c.series_id = '' OR c.series_id = '0' OR c.series_id = c.id)
                  AND c.id NOT IN (SELECT id FROM comic_ban)
                  AND NOT EXISTS (SELECT 1 FROM comic_automation_state s WHERE s.comic_id = c.id)
                  AND NOT EXISTS (SELECT 1 FROM comic_description d WHERE d.comic_id = c.id)
                  ${extraWhere}
                ORDER BY ${orderBy}
                LIMIT @limit
            `;
            if (isRandom) {
                // 随机没有方向。用 create_time 索引上取随机起点再向后取，避免 ORDER BY RANDOM()
                // 对 20 万待处理行做全量随机排序（实测 3 秒+）。
                const bounds = await conn.prepare('SELECT MIN(create_time) AS lo, MAX(create_time) AS hi FROM comic_meta').get();
                const lo = Number(bounds?.lo) || 0;
                const hi = Number(bounds?.hi) || lo;
                const randomSql = sql('AND c.create_time >= @fromTime', 'c.create_time ASC, c.id ASC');
                const pick = async (fromTime) => await conn.prepare(randomSql).all({fromTime, limit: max});
                let rows = [];
                // 随机起点偶尔会落在待处理区间之后，重试几次；仍然没有就回到最早处兜底
                for (let i = 0; i < 4 && !rows.length; i++) {
                    const start = lo + Math.floor(Math.random() * Math.max(1, hi - lo + 1));
                    rows = await pick(start);
                }
                if (!rows.length) rows = await pick(lo);
                return rows;
            }
            return await conn.prepare(sql('', `c.${sortCol} ${dir}, c.id ASC`)).all({limit: max});
        },

        async getState(comicId) {
            const conn = await connect();
            return await conn.prepare('SELECT * FROM comic_automation_state WHERE comic_id = ?').get(Number(comicId));
        },

        async upsertState(row) {
            const conn = await connect();
            await conn.prepare(`
                INSERT INTO comic_automation_state
                    (comic_id, source_key, is_complete, source_total, found_count, empty_count, error_count,
                     last_attempt_at, last_complete_at, cooldown_until, updated_at)
                VALUES
                    (@comic_id, @source_key, @is_complete, @source_total, @found_count, @empty_count, @error_count,
                     @last_attempt_at, @last_complete_at, @cooldown_until, @updated_at)
                ON CONFLICT (comic_id) DO UPDATE SET
                    source_key = EXCLUDED.source_key,
                    is_complete = EXCLUDED.is_complete,
                    source_total = EXCLUDED.source_total,
                    found_count = EXCLUDED.found_count,
                    empty_count = EXCLUDED.empty_count,
                    error_count = EXCLUDED.error_count,
                    last_attempt_at = EXCLUDED.last_attempt_at,
                    last_complete_at = COALESCE(EXCLUDED.last_complete_at, comic_automation_state.last_complete_at),
                    cooldown_until = EXCLUDED.cooldown_until,
                    updated_at = EXCLUDED.updated_at
            `).run({
                comic_id: Number(row.comic_id),
                source_key: String(row.source_key || ''),
                is_complete: row.is_complete ? 1 : 0,
                source_total: Number(row.source_total) || 0,
                found_count: Number(row.found_count) || 0,
                empty_count: Number(row.empty_count) || 0,
                error_count: Number(row.error_count) || 0,
                last_attempt_at: Number(row.last_attempt_at) || 0,
                last_complete_at: row.last_complete_at == null ? null : Number(row.last_complete_at) || 0,
                cooldown_until: row.cooldown_until == null ? null : Number(row.cooldown_until) || 0,
                updated_at: Number(row.updated_at) || Math.floor(Date.now() / 1000),
            });
        },

        async stats({ sourceKey, sourceIds = [], dayStart, now = Math.floor(Date.now() / 1000) } = {}) {
            const conn = await connect();
            // 与列表页同一口径：只算主条目（排除系列分册）、排除已屏蔽。
            // 全表含 49 万分册行 + 81 万屏蔽记录，直接 COUNT 会让「待处理」虚高到 101 万。
            const mainClause = "(c.series_id IS NULL OR c.series_id = '' OR c.series_id = '0' OR c.series_id = c.id) AND c.id NOT IN (SELECT id FROM comic_ban)";
            const total = Number((await conn.prepare(`SELECT COUNT(1) AS c FROM comic_meta c WHERE ${mainClause}`).get())?.c) || 0;
            // 「已完成」按处理过就算：只要自动化跑过（state 有记录）或手动刮过（description 有记录），
            // 无论找到 / 404 / 失败都不再算待处理，也不再无限重跑。
            const complete = Number((await conn.prepare(`
                SELECT COUNT(1) AS c FROM (
                    SELECT s.comic_id AS comic_id
                    FROM comic_automation_state s
                    JOIN comic_meta c ON c.id = s.comic_id
                    WHERE ${mainClause}
                    UNION
                    SELECT d.comic_id AS comic_id
                    FROM comic_description d
                    JOIN comic_meta c ON c.id = d.comic_id
                    WHERE ${mainClause}
                ) t
            `).get())?.c) || 0;
            const todayComplete = Number((await conn.prepare(`
                SELECT COUNT(1) AS c FROM comic_automation_run
                WHERE outcome = 'complete' AND finished_at >= ?
            `).get(Number(dayStart) || 0))?.c) || 0;
            // 处理过即完成，不再有「冷却后重跑」的待办
            const cooling = 0;
            return {
                total,
                complete,
                pending: Math.max(0, total - complete),
                todayComplete,
                cooling,
                nextCooldownAt: null,
            };
        },

        async addRun(row) {
            const conn = await connect();
            await conn.prepare(`
                INSERT INTO comic_automation_run
                    (comic_id, source_key, started_at, finished_at, outcome,
                     source_total, found_count, empty_count, error_count, detail)
                VALUES (?,?,?,?,?,?,?,?,?,?)
            `).run([
                Number(row.comic_id), String(row.source_key || ''),
                Number(row.started_at) || 0, Number(row.finished_at) || 0,
                String(row.outcome || 'partial'),
                Number(row.source_total) || 0, Number(row.found_count) || 0,
                Number(row.empty_count) || 0, Number(row.error_count) || 0,
                row.detail == null ? '' : String(row.detail),
            ]);
        },

        async listRuns(limit = 20) {
            const conn = await connect();
            const max = Math.max(1, Math.min(200, Number(limit) || 20));
            return await conn.prepare(`
                SELECT r.id, r.comic_id, r.source_key, r.started_at, r.finished_at, r.outcome,
                       r.source_total, r.found_count, r.empty_count, r.error_count, r.detail,
                       c.name
                FROM comic_automation_run r
                LEFT JOIN comic_meta c ON c.id = r.comic_id
                ORDER BY r.finished_at DESC, r.id DESC
                LIMIT ${max}
            `).all();
        },

        async averageDuration(limit = 50) {
            const conn = await connect();
            const max = Math.max(1, Math.min(500, Number(limit) || 50));
            const row = await conn.prepare(`
                SELECT AVG(finished_at - started_at) AS avg
                FROM (
                    SELECT finished_at, started_at
                    FROM comic_automation_run
                    WHERE outcome = 'complete' AND finished_at > started_at
                    ORDER BY finished_at DESC
                    LIMIT ${max}
                )
            `).get();
            return Number(row?.avg) || 0;
        },

        async pruneRuns(keep = 2000) {
            const conn = await connect();
            const max = Math.max(200, Math.min(10000, Number(keep) || 2000));
            await conn.prepare(`
                DELETE FROM comic_automation_run
                WHERE id NOT IN (
                    SELECT id FROM comic_automation_run ORDER BY finished_at DESC, id DESC LIMIT ${max}
                )
            `).run();
        },
    }

    /**
     * 作品入库：块配置 + 运行记录
     *
     * 入库只「发现并新增」，写入走 insertIfMissing（INSERT OR IGNORE），
     * 绝不覆盖 comic_meta 已有行的完整元数据（列表项只有薄字段，覆盖会毁掉 series/tags）。
     */
    const ingestSortMap = {
        mr: '最新',
        tf: '最多爱心',
        mp: '最多图片',
        tr: '总排行',
        mv: '最多观看',
    }

    const comicIngest = {
        /** 全部块，按 sort_order、id 升序 */
        async listBlocks() {
            const conn = await connect();
            const rows = await conn.prepare('SELECT * FROM comic_ingest_block ORDER BY sort_order ASC, id ASC').all();
            return rows.map((row) => ({...row, params: parseJsonSafe(row.params, {})}));
        },

        async getBlock(id) {
            const conn = await connect();
            const row = await conn.prepare('SELECT * FROM comic_ingest_block WHERE id = ?').get(Number(id));
            if (!row) return null;
            return {...row, params: parseJsonSafe(row.params, {})};
        },

        /** 新建块；sort_order 默认追加到末尾 */
        async createBlock({type, params = {}, enabled = 1, pageLimit = 2, enrich = 0}) {
            const conn = await connect();
            const maxRow = await conn.prepare('SELECT MAX(sort_order) AS m FROM comic_ingest_block').get();
            const nextOrder = (Number(maxRow?.m) || 0) + 1;
            await conn.prepare(`
                INSERT INTO comic_ingest_block (type, params, enabled, page_limit, enrich, sort_order)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run([
                String(type), JSON.stringify(params || {}), enabled ? 1 : 0,
                Math.max(1, Number(pageLimit) || 2), enrich ? 1 : 0, nextOrder,
            ]);
            const row = await conn.prepare('SELECT * FROM comic_ingest_block ORDER BY id DESC LIMIT 1').get();
            return row ? {...row, params: parseJsonSafe(row.params, {})} : null;
        },

        /** 更新块的配置字段（只更新传入的字段，游标另行更新） */
        async updateBlock(id, fields = {}) {
            const allowed = ['type', 'enabled', 'page_limit', 'enrich', 'sort_order'];
            const sets = [];
            const values = [];
            for (const key of allowed) {
                if (!(key in fields)) continue;
                sets.push(`${key} = ?`);
                values.push(key === 'type' ? String(fields[key]) : (['enabled', 'enrich'].includes(key) ? (fields[key] ? 1 : 0) : Number(fields[key]) || 0));
            }
            if ('params' in fields) {
                sets.push('params = ?');
                values.push(JSON.stringify(fields.params || {}));
            }
            if (!sets.length) return;
            values.push(Number(id));
            const conn = await connect();
            await conn.prepare(`UPDATE comic_ingest_block SET ${sets.join(', ')} WHERE id = ?`).run(values);
        },

        async deleteBlock(id) {
            const conn = await connect();
            await conn.prepare('DELETE FROM comic_ingest_block WHERE id = ?').run(Number(id));
        },

        /** 写回游标与累计统计（每次跑完一块调用一次） */
        async saveCursor(id, {cursorPage, watermarkAt, lastSweepAt, totalFound, totalInserted, lastRunAt, lastError} = {}) {
            const conn = await connect();
            await conn.prepare(`
                UPDATE comic_ingest_block SET
                    cursor_page = COALESCE(?, cursor_page),
                    watermark_at = COALESCE(?, watermark_at),
                    last_sweep_at = COALESCE(?, last_sweep_at),
                    total_found = COALESCE(?, total_found),
                    total_inserted = COALESCE(?, total_inserted),
                    last_run_at = COALESCE(?, last_run_at),
                    last_error = ?
                WHERE id = ?
            `).run([
                cursorPage == null ? null : Number(cursorPage),
                watermarkAt == null ? null : Number(watermarkAt),
                lastSweepAt == null ? null : Number(lastSweepAt),
                totalFound == null ? null : Number(totalFound),
                totalInserted == null ? null : Number(totalInserted),
                lastRunAt == null ? null : Number(lastRunAt),
                lastError == null ? '' : String(lastError),
                Number(id),
            ]);
        },

        async addRun(row) {
            const conn = await connect();
            await conn.prepare(`
                INSERT INTO comic_ingest_run
                    (block_id, block_type, started_at, finished_at, pages, scanned, inserted, skipped, failed, outcome, message, cursor_after)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            `).run([
                Number(row.block_id), String(row.block_type || ''),
                Number(row.started_at) || 0, Number(row.finished_at) || 0,
                Number(row.pages) || 0, Number(row.scanned) || 0,
                Number(row.inserted) || 0, Number(row.skipped) || 0, Number(row.failed) || 0,
                String(row.outcome || 'partial'),
                row.message == null ? '' : String(row.message),
                row.cursor_after == null ? '' : String(row.cursor_after),
            ]);
        },

        async listRuns(limit = 50) {
            const conn = await connect();
            const max = Math.max(1, Math.min(200, Number(limit) || 50));
            return await conn.prepare(`
                SELECT r.*, b.type AS block_type_live
                FROM comic_ingest_run r
                LEFT JOIN comic_ingest_block b ON b.id = r.block_id
                ORDER BY r.finished_at DESC, r.id DESC
                LIMIT ${max}
            `).all();
        },

        async pruneRuns(keep = 2000) {
            const conn = await connect();
            const max = Math.max(200, Math.min(10000, Number(keep) || 2000));
            await conn.prepare(`
                DELETE FROM comic_ingest_run
                WHERE id NOT IN (
                    SELECT id FROM comic_ingest_run ORDER BY finished_at DESC, id DESC LIMIT ${max}
                )
            `).run();
        },

        /**
         * 入库薄快照：只在库里没有这本时插入，已有行一行不动。
         * 返回 true 表示是新增（用于统计「新增入库」）。
         */
        async insertIfMissing(item) {
            const id = Number(item?.id);
            if (!Number.isFinite(id) || id < 1) return false;
            const conn = await connect();
            const exists = await conn.prepare('SELECT 1 AS x FROM comic_meta WHERE id = ?').get(id);
            if (exists) return false;
            const images = (item.image || item.cover) ? [String(item.image || item.cover)] : [];
            await conn.prepare(`
                INSERT INTO comic_meta (id, name, images, addtime, description, total_views, likes, author, tags, series, series_id, comment_total, works, actors, related_list, price, purchased, create_time, update_time)
                VALUES (?, ?, ?, ?, '', '', '', ?, '[]', '[]', '0', '', '[]', '[]', '[]', 0, '', strftime('%s','now'), strftime('%s','now'))
            `).run([
                id,
                String(item.name || ''),
                JSON.stringify(images),
                String(item.update_at || item.addtime || ''),
                JSON.stringify(item.author ? (Array.isArray(item.author) ? item.author : [item.author]) : []),
            ]);
            return true;
        },

        /**
         * 批量入库：一次查出已存在的 id，只对缺的插入。
         * 返回 {inserted, skipped}，避免逐条跨线程查询。
         */
        async insertBatchIfMissing(items) {
            const list = (Array.isArray(items) ? items : [])
                .map((it) => ({...it, id: Number(it?.id)}))
                .filter((it) => Number.isFinite(it.id) && it.id > 0);
            if (!list.length) return {inserted: 0, skipped: 0};
            const conn = await connect();
            const ids = [...new Set(list.map((it) => it.id))];
            const placeholders = ids.map(() => '?').join(',');
            const existingRows = await conn.prepare(`SELECT id FROM comic_meta WHERE id IN (${placeholders})`).all(ids);
            const existing = new Set(existingRows.map((r) => Number(r.id)));
            let inserted = 0;
            let skipped = 0;
            const stmt = conn.prepare(`
                INSERT OR IGNORE INTO comic_meta (id, name, images, addtime, description, total_views, likes, author, tags, series, series_id, comment_total, works, actors, related_list, price, purchased, create_time, update_time)
                VALUES (?, ?, ?, ?, '', '', '', ?, '[]', '[]', '0', '', '[]', '[]', '[]', 0, '', strftime('%s','now'), strftime('%s','now'))
            `);
            for (const it of list) {
                if (existing.has(it.id)) { skipped += 1; continue; }
                const images = (it.image || it.cover) ? [String(it.image || it.cover)] : [];
                try {
                    await stmt.run([
                        it.id,
                        String(it.name || ''),
                        JSON.stringify(images),
                        String(it.update_at || it.addtime || ''),
                        JSON.stringify(it.author ? (Array.isArray(it.author) ? it.author : [it.author]) : []),
                    ]);
                    inserted += 1;
                    existing.add(it.id);
                } catch {
                    skipped += 1;
                }
            }
            return {inserted, skipped};
        },
    }

    function parseJsonSafe(text, fallback) {
        try {
            const v = JSON.parse(String(text == null ? '' : text));
            return v == null ? fallback : v;
        } catch {
            return fallback;
        }
    }

    return {
        jsonRowToDb,
        dbRowToJson,
        connect,
        saveOrUpdate,
        saveOrUpdateBatch,
        has,
        get,
        listAllComic: list,
        listAllTags: listTags,
        listAllWorks: listWorks,
        listAllActors: listActors,
        pageComic: page,
        comicMeta,
        comicDescription,
        comicScrapeLog,
        comicAutomation,
        comicIngest,
        comicRead,
        comicBan,
        comicStar,
        comicHistory,
        runLocal2Db,
        runDb2Local,
        close
    }
}

module.exports = {
    createStore
}
