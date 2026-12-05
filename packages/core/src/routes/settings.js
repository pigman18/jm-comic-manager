'use strict';

/**
 * 配置与同步路由
 *   GET/PUT /api/settings   业务设置（和谐模式等）
 *   GET/POST /api/config    应用配置（schema 驱动，首启引导与设置页使用）
 *   POST /api/sync/*        本地↔数据库同步
 */
const path = require('node:path');
const fs = require('node:fs');
const {FIELD_MAP, visibleFields, coerceValue} = require('../config-schema');
const {testApiHost} = require('../api-probe');
const scraperRegistry = require('../scrapers');
const scrapeShare = require('../services/scrape-share');

module.exports = function registerSettingsRoutes(app, ctx) {
    const {api, config, manifest, store, wrapHandler} = ctx;

    // ── 刮削源列表（设置页「刮削源」tab）────────────────────────
    // 返回每个源的元信息 + 用户配置（enabled / token / proxy）
    const readScraperConfig = () => {
        const raw = typeof config.get === 'function' ? config.get().scraperSources : config.scraperSources;
        return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    };

    app.get(`${api}/scrapers`, wrapHandler(async (_req, res) => {
        const saved = readScraperConfig();
        let stats = [];
        try {
            stats = await store.comicDescription.sourceStats();
        } catch {
            stats = [];
        }
        const successById = new Map(stats.map((s) => [s.source, s.success]));
        const list = scraperRegistry.listSources().map((s) => {
            const cur = saved[s.id] && typeof saved[s.id] === 'object' ? saved[s.id] : {};
            const fields = Array.isArray(s.fields) ? s.fields : [];
            const values = {};
            for (const f of fields) values[f.key] = String(cur[f.key] || '');
            return {
                id: s.id,
                label: s.label,
                baseUrl: s.baseUrl,
                capabilities: s.capabilities,
                rateLimit: s.rateLimit,
                description: s.description || '',
                // 源声明的配置字段；空数组表示不需要任何鉴权 / 代理
                fields,
                enabled: cur.enabled !== false,
                values,
                // 累计成功抓到简介的本数（comic_description 中 status=found 且正文非空）
                success: Number(successById.get(s.id)) || 0,
            };
        });
        res.json({ok: true, list});
    }));

    app.post(`${api}/scrapers/config`, wrapHandler(async (req, res) => {
        const id = String(req.body?.id || '').trim();
        if (!scraperRegistry.sourceIds().includes(id)) {
            return res.json({ok: false, message: `未知刮削源：${id}`});
        }
        const source = scraperRegistry.getSource(id);
        const declared = new Set((Array.isArray(source.fields) ? source.fields : []).map((f) => f.key));
        const saved = {...readScraperConfig()};
        const cur = saved[id] && typeof saved[id] === 'object' ? saved[id] : {};
        const next = {...cur};
        if (typeof req.body?.enabled === 'boolean') next.enabled = req.body.enabled;
        // 只接受该源声明过的字段，避免给不需要鉴权的源塞 token / proxy
        const values = req.body?.values && typeof req.body.values === 'object' ? req.body.values : {};
        for (const [key, value] of Object.entries(values)) {
            if (!declared.has(key)) continue;
            next[key] = String(value ?? '').trim();
        }
        saved[id] = next;
        config.setValue('scraperSources', saved);
        res.json({ok: true});
    }));

    // ── 刮削简介共享（导出 / 导入 JSONL，放进 git 复用）─────────────
    app.get(`${api}/scrapers/share`, (_req, res) => {
        const all = typeof config.get === 'function' ? config.get() : config;
        const custom = typeof all.scrapeShareDir === 'string' ? all.scrapeShareDir.trim() : '';
        const dir = scrapeShare.resolveSharedDir(config);
        res.json({ok: true, dir, custom, defaultDir: path.join(path.resolve(String(all.dataDir || '.')), 'scrape-share'), exists: fs.existsSync(dir)});
    });

    app.post(`${api}/scrapers/share`, wrapHandler(async (req, res) => {
        const dir = typeof req.body?.dir === 'string' ? req.body.dir.trim() : '';
        if (dir && !path.isAbsolute(dir)) {
            return res.json({ok: false, message: '共享目录必须是绝对路径'});
        }
        config.setValue('scrapeShareDir', dir);
        res.json({ok: true, dir: scrapeShare.resolveSharedDir(config)});
    }));

    app.post(`${api}/scrapers/share/export`, wrapHandler(async (_req, res) => {
        const result = await scrapeShare.exportShared({store, config});
        res.json({ok: true, ...result});
    }));

    app.post(`${api}/scrapers/share/import`, wrapHandler(async (_req, res) => {
        const result = await scrapeShare.importShared({store, config});
        res.json({ok: true, ...result});
    }));

    // ── 业务设置 ────────────────────────────────────────────────
    app.get(`${api}/settings`, (_req, res) => {
        const bundleConfig = typeof config.get === 'function' ? config.get() : {...config};
        res.json({ok: true, bundleConfig});
    });

    app.put(`${api}/settings`, (req, res, next) => {
        try {
            const body = req.body || {};
            const bc = body.bundleConfig;
            if (bc && typeof bc === 'object') {
                for (const [k, v] of Object.entries(bc)) {
                    config.setValue(k, v);
                }
                config.trigger(manifest);
            }
            res.json({ok: true});
        } catch (e) {
            next(e);
        }
    });

    // ── 应用配置（schema 驱动）──────────────────────────────────
    app.get(`${api}/config`, (_req, res) => {
        try {
            const cur = typeof config.get === 'function' ? config.get() : {...config};
            const fields = visibleFields().map((f) => ({
                key: f.key,
                label: f.label,
                type: f.type,
                group: f.group,
                ui: f.ui,
                placeholder: f.placeholder,
                hint: f.hint,
                options: f.options,
                requiresRestart: !!f.requiresRestart,
                min: f.min,
                max: f.max,
            }));
            const values = {};
            for (const f of visibleFields()) {
                const v = cur[f.key];
                // 密码不在 GET 中回传明文，只回传是否已设置
                if (f.type === 'password') {
                    values[f.key] = '';
                    values[`${f.key}__hasValue`] = !!(v && String(v).length);
                } else if (f.type === 'string[]') {
                    // 数组型字段始终返回数组，前端 n-dynamic-tags 拿到 null 会退化成空数组
                    values[f.key] = Array.isArray(v) ? v : [];
                } else {
                    values[f.key] = v == null ? null : v;
                }
            }
            res.json({
                ok: true,
                fields,
                values,
                setupCompleted: !!cur.setupCompleted,
            });
        } catch (e) {
            res.json({ok: false, message: String(e.message || e)});
        }
    });

    app.post(`${api}/config`, (req, res) => {
        try {
            const body = req.body && typeof req.body === 'object' ? req.body : {};
            const patch = body.values && typeof body.values === 'object' ? body.values : body;
            const saved = [];
            const errors = [];
            for (const [k, raw] of Object.entries(patch)) {
                const field = FIELD_MAP[k];
                // 只允许写入 schema 中可见的字段（内部字段走各自的业务接口）
                if (!field || field.hidden) continue;
                const r = coerceValue(field, raw);
                if (!r.ok) { errors.push(r.message); continue; }
                // 密码留空表示"不修改"
                if (field.type === 'password' && r.value === '') continue;
                config.setValue(k, r.value);
                saved.push(k);
            }
            if (body.setupCompleted === true) config.setValue('setupCompleted', true);
            if (errors.length) {
                res.json({ok: false, message: errors.join('；'), saved});
                return;
            }
            config.trigger(manifest);
            res.json({ok: true, saved});
        } catch (e) {
            res.json({ok: false, message: String(e.message || e)});
        }
    });

    // ── 域名连通性测试 ─────────────────────────────────────────
    // 用 /album?id=114514 探测：能返回并解密出这一本的元信息才算可用
    // 允许前端传入「当前填写的代理」：测试立刻按输入框里的值走，不必先保存配置
    app.post(`${api}/config/test-api-host`, wrapHandler(async (req, res) => {
        const host = req.body && req.body.host;
        const bodyProxy = req.body && req.body.proxy;
        const proxy = typeof bodyProxy === 'string' && bodyProxy.trim()
            ? bodyProxy.trim()
            : config.proxy;
        const result = await testApiHost(host, {proxy});
        res.json({ok: !!result.ok, host: result.host, message: result.message, albumName: result.albumName, durationMs: result.durationMs, proxy: proxy || ''});
    }));

    // ── 本地 ↔ 数据库同步 ──────────────────────────────────────
    app.post(`${api}/sync/local2db`, wrapHandler(async (_req, res) => {
        const count = await store.runLocal2Db();
        res.json({ok: true, count});
    }));

    app.post(`${api}/sync/db2local`, wrapHandler(async (_req, res) => {
        const count = await store.runDb2Local();
        res.json({ok: true, count});
    }));

    app.post(`${api}/sync/rebuild-cache`, wrapHandler(async (_req, res) => {
        await store.comicMeta.syncAllTags();
        await store.comicMeta.syncAllAuthors();
        res.json({ok: true});
    }));
};
