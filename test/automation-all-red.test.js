'use strict';
// 回归测试：自动化「处理过就算」——跑过（含全 404/失败）的书不再进重跑队列。
// 直接复刻 store.nextTargets 的 SQL 语义，对临时库验证筛选结果。
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const dbPath = path.join(os.tmpdir(), `jm-auto-test-${process.pid}.sqlite`);
try { fs.unlinkSync(dbPath); } catch {}
const db = new DatabaseSync(dbPath);

db.exec(`CREATE TABLE comic_meta(id INTEGER PRIMARY KEY, name TEXT, series_id TEXT, create_time INTEGER, update_time INTEGER, images TEXT, author TEXT);`);
db.exec(`CREATE TABLE comic_description(comic_id INTEGER, source TEXT, checked_status TEXT, checked_message TEXT, content TEXT, PRIMARY KEY(comic_id,source));`);
db.exec(`CREATE TABLE comic_automation_state(comic_id INTEGER PRIMARY KEY, source_key TEXT, is_complete INTEGER, cooldown_until INTEGER);`);
db.exec(`CREATE TABLE comic_ban(id INTEGER PRIMARY KEY);`);

// 六本书
db.exec(`INSERT INTO comic_meta VALUES (1,'甲全空但跑过','',0,0,'[]','[]')`);
db.exec(`INSERT INTO comic_meta VALUES (2,'乙全找到','',0,0,'[]','[]')`);
db.exec(`INSERT INTO comic_meta VALUES (3,'丙没跑过','',0,0,'[]','[]')`);
db.exec(`INSERT INTO comic_meta VALUES (4,'丁手动刮过','',0,0,'[]','[]')`);
db.exec(`INSERT INTO comic_meta VALUES (5,'戊被屏蔽','',0,0,'[]','[]')`);
db.exec(`INSERT INTO comic_meta VALUES (6,'己系列分册','1',0,0,'[]','[]')`);

// 甲：3 源全 empty（全红），state 有记录但 is_complete=0 —— 新策略下仍算处理过
for (const s of ['a','b','c']) db.exec(`INSERT INTO comic_description VALUES (1,'${s}','empty','x','')`);
db.exec(`INSERT INTO comic_automation_state VALUES (1,'a|b|c',0,NULL)`);

// 乙：3 源全 found
for (const s of ['a','b','c']) db.exec(`INSERT INTO comic_description VALUES (2,'${s}','found','x','正文')`);
db.exec(`INSERT INTO comic_automation_state VALUES (2,'a|b|c',1,NULL)`);

// 丙：无任何描述，无状态 —— 唯一应纳入的
// 丁：只有 description 记录（手动刮过），无 state
db.exec(`INSERT INTO comic_description VALUES (4,'a','found','x','正文')`);

// 戊：被屏蔽，且没跑过 —— 不应纳入
db.exec(`INSERT INTO comic_ban VALUES (5)`);

// 己：系列分册（series_id 指向主条目 1）—— 不应纳入

const sql = `SELECT c.id,c.name FROM comic_meta c
  WHERE (c.series_id IS NULL OR c.series_id = '' OR c.series_id = '0' OR c.series_id = c.id)
    AND c.id NOT IN (SELECT id FROM comic_ban)
    AND NOT EXISTS (SELECT 1 FROM comic_automation_state s WHERE s.comic_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM comic_description d WHERE d.comic_id = c.id)
  ORDER BY c.id LIMIT 100`;
const rows = db.prepare(sql).all();
const included = rows.map(r => r.id);
console.log('纳入计划的书:', included);
assert.deepStrictEqual(included, [3], '只有没跑过的丙应纳入计划');
assert.ok(!included.includes(1), '甲(全空但跑过)应排除，不再重跑');
assert.ok(!included.includes(2), '乙(全找到)应排除');
assert.ok(!included.includes(4), '丁(手动刮过)应排除');
assert.ok(!included.includes(5), '戊(屏蔽)应排除');
assert.ok(!included.includes(6), '己(系列分册)应排除');

db.close();
try { fs.unlinkSync(dbPath); } catch {}
console.log('✓ 自动化「处理过就算」逻辑测试通过');
