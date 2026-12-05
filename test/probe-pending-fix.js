'use strict';

/**
 * 只读验证：新的「待处理/已完成」统计口径与队列口径是否一致。
 *   node test/probe-pending-fix.js
 */

const {DatabaseSync} = require('node:sqlite');

const db = new DatabaseSync('F:/jm/jm.bundle.sqlite', {readOnly: true});
const mainClause = "(c.series_id IS NULL OR c.series_id = '' OR c.series_id = '0' OR c.series_id = c.id) AND c.id NOT IN (SELECT id FROM comic_ban)";

const total = Number(db.prepare(`SELECT COUNT(1) AS c FROM comic_meta c WHERE ${mainClause}`).get()?.c) || 0;
console.log('待处理分母（主条目且未屏蔽）:', total);

const keys = db.prepare('SELECT source_key, COUNT(1) AS n FROM comic_automation_state GROUP BY source_key ORDER BY n DESC').all();
for (const {source_key: key, n} of keys) {
    const ids = String(key || '').split('|').filter(Boolean);
    const params = {sourceKey: String(key || ''), sourceTotal: ids.length};
    ids.forEach((id, i) => { params[`src${i}`] = id; });
    const srcNames = ids.map((_id, i) => `@src${i}`).join(',');
    const prechecked = ids.length
        ? `UNION
           SELECT d.comic_id AS comic_id
           FROM comic_description d
           JOIN comic_meta c ON c.id = d.comic_id
           WHERE d.source IN (${srcNames})
             AND (
               d.checked_status = 'found'
               OR (COALESCE(d.checked_status, '') = '' AND TRIM(COALESCE(d.content, '')) <> '')
             )
             AND ${mainClause}
           GROUP BY d.comic_id
           HAVING COUNT(DISTINCT d.source) >= @sourceTotal`
        : '';
    const complete = Number(db.prepare(`
        SELECT COUNT(1) AS c FROM (
            SELECT s.comic_id AS comic_id
            FROM comic_automation_state s
            JOIN comic_meta c ON c.id = s.comic_id
            WHERE s.source_key = @sourceKey AND s.is_complete = 1
              AND ${mainClause}
            ${prechecked}
        ) t
    `).get(params)?.c) || 0;

    const queueCount = Number(db.prepare(`
        SELECT COUNT(1) AS c FROM comic_meta c
        WHERE (c.series_id IS NULL OR c.series_id = '' OR c.series_id = '0' OR c.series_id = c.id)
          AND c.id NOT IN (SELECT id FROM comic_ban)
          AND NOT EXISTS (
            SELECT 1 FROM comic_automation_state s
            WHERE s.comic_id = c.id
              AND (
                (s.source_key = @sourceKey AND s.is_complete = 1)
                OR (s.cooldown_until IS NOT NULL AND s.cooldown_until > @now)
              )
          )
    `).get({sourceKey: String(key || ''), now: Math.floor(Date.now() / 1000)})?.c) || 0;

    console.log(`key=${key || '(空)'} state行=${n} 已完成=${complete} 待处理=${total - complete} 队列候选=${queueCount}`);
}

db.close();
