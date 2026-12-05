'use strict';

/**
 * 漫画相关路由
 *   GET  /api/comics                       本地列表（分页/筛选/排序）
 *   GET  /api/comics/:num                  本地详情
 *   POST /api/comics/:num/fetch-meta       拉取元数据
 *   POST /api/comics/:num/buy              金币购买
 *   GET  /api/search/comics                在线搜索
 *   GET  /api/search/hot-tags              热门标签
 *   GET  /api/search/random-recommend      随机推荐
 */
const path = require('node:path');
const {isNotEmptySync} = require('../../util/file');
const scraperRegistry = require('../scrapers');
const {createDescriptionScraper} = require('../services/description-scraper');

module.exports = function registerComicsRoutes(app, ctx) {
    const {
        api, config, store, crawler, wrapHandler,
        rewriteComicMediaUrls, buildZipStatusMap, fmtDate,
        sendMessage,
    } = ctx;

    // 简介刮削逻辑与自动化任务共用；旧调用方仍可直接把 sendMessage 当 onEvent 传进来
    const descriptionScraper = ctx.descriptionScraper || createDescriptionScraper({config, store, log: ctx.log});
    const {
        readScraperConfig,
        runForComic: runScrapeForComic,
        sourceSummary: scrapeSourceSummary,
        checkedCount: scrapeCheckedCount,
        enabledIds: scrapeEnabledIds,
    } = descriptionScraper;

    const comicDirOf = () => path.join(config.dataDir, 'comic');

    /**
     * 一本作品的简介按来源汇总：
     * 「JM 主站」用 comic_meta.description 兜底（该字段是主站可选填的敘述，很多本为空），
     * 其余来源来自 comic_description（刮削写入）。详情弹窗按来源 tab 展示。
     */
    const collectDescriptions = async (comic) => {
        const descriptions = [];
        if (String(comic.description || '').trim()) {
            descriptions.push({
                source: 'jm',
                source_name: 'JM 主站',
                code: '',
                url: `${String(config.host || '').replace(/\/+$/, '')}/album/${comic.id}/`,
                content: String(comic.description),
                lang: 'zh',
                quality: 'official',
                fetched_at: Number(comic.update_time) || Number(comic.addtime) || 0,
            });
        }
        try {
            // 设置里已关掉的源，不在详情接口返回简介；重新启用后 DB 里的内容还会回来
            const enabledIds = new Set(scraperRegistry.listSources()
                .filter((s) => (readScraperConfig()[s.id] || {}).enabled !== false)
                .map((s) => s.id));
            for (const row of await store.comicDescription.list(comic.id)) {
                // 空的 checked 记录只表示「查过但没找到」，不当作来源 tab
                if (!String(row?.content || '').trim()) continue;
                if (row.source !== 'manual' && !enabledIds.has(row.source)) continue;
                descriptions.push(row);
            }
        } catch (e) {
            // 迁移未跑完或表不存在时不影响详情返回
            if (typeof ctx?.log === 'function') ctx.log({level: 'warn', msg: `读取简介失败: ${e.message}`});
        }
        return descriptions;
    };

    // ── 本地列表 ───────────────────────────────────────────────
    const sortMap = {
        id: 'id',
        name: 'name',
        total_views: 'total_views',
        likes: 'likes',
        addtime: 'addtime',
        create_time: 'create_time',
        update_time: 'update_time',
    };

    app.get(`${api}/comics`, wrapHandler(async (req, res) => {
        const qo = {
            name: String(req.query.title || req.query.name || '').trim(),
            author: String(req.query.author || '').trim(),
            id: String(req.query.number || req.query.id || '').trim(),
            tags: String(req.query.tags || '').trim(),
            works: String(req.query.works || '').trim(),
            actors: String(req.query.actors || '').trim(),
            kind: String(req.query.kind || '').trim(),
            banned: String(req.query.banned || '').trim(),
            starred: String(req.query.starred || '').trim(),
            sort: sortMap[String(req.query.sort || 'update_time')] || 'update_time',
            order: String(req.query.order || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC',
            page: Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1),
            pageSize: Math.min(50, Math.max(1, parseInt(String(req.query.pageSize || '10'), 10) || 10)),
            availDir: req.query.available === 'true' ? comicDirOf() : null,
        };
        const {total, rows} = await store.comicMeta.page(qo);
        const comicDir = comicDirOf();
        const list = rows.map((row) => {
            const j = rewriteComicMediaUrls(store.dbRowToJson(row));
            j.inStore = true; // 这条记录的来源就是本地库
            j.canRead = isNotEmptySync(path.join(comicDir, `${j.id}.zip`));
            return j;
        });
        res.json({ok: true, list, total});
    }));

    // ── 拉取元数据 ─────────────────────────────────────────────
    app.post(`${api}/comics/:num/fetch-meta`, wrapHandler(async (req, res) => {
        const n = Math.floor(Number(req.params.num));
        const info = await crawler.comic.getMeta(n);
        if (!info) {
            res.json({ok: false, message: '无可用信息或 JM 编码无效'});
            return;
        }
        await store.comicMeta.saveOrUpdate(store.jsonRowToDb(info));
        const row = await store.comicMeta.get(n);
        const comic = row ? rewriteComicMediaUrls(store.dbRowToJson(row)) : null;
        if (!comic) {
            res.json({ok: false, message: '获取信息失败'});
            return;
        }
        const eps = Array.isArray(comic.series) && comic.series.length ? comic.series : [];
        const comicDir = comicDirOf();
        const allSeries = eps.map((e) => {
            const en = Number(e.id);
            return {
                id: String(e.id),
                name: String(e.name || ''),
                done: isNotEmptySync(path.join(comicDir, `${en}.zip`)),
            };
        });
        comic.series = allSeries;
        const singleDone = allSeries.length === 0 && isNotEmptySync(path.join(comicDir, `${n}.zip`));
        const allDone = (allSeries.length > 0 && allSeries.every((e) => e.done)) || singleDone;
        const zipStatus = {};
        for (const ep of allSeries) {
            zipStatus[String(ep.id)] = {exists: ep.done};
        }
        if (allSeries.length === 0) {
            zipStatus[String(n)] = {exists: singleDone};
        }
        const descriptions = await collectDescriptions(comic);
        res.json({ok: true, comic, zipStatus, allDone, descriptions});
    }));

    // ── 金币购买 ───────────────────────────────────────────────
    app.post(`${api}/comics/:num/buy`, wrapHandler(async (req, res) => {
        const n = Math.floor(Number(req.params.num));
        const result = await crawler.comic.buyAlbum(n);
        let memberInfo = null;
        if (result?.data?.coin !== undefined) {
            memberInfo = config.memberInfo;
            if (memberInfo) {
                memberInfo.coin = result.data.coin;
                config.setValue('memberInfo', memberInfo);
            }
        } else {
            const loginResult = await crawler.account.login();
            memberInfo = loginResult?.memberInfo || null;
        }
        const info = await crawler.comic.getMeta(n);
        if (info) {
            await store.comicMeta.saveOrUpdate(store.jsonRowToDb(info));
        }
        const row = await store.comicMeta.get(n);
        const comic = row ? rewriteComicMediaUrls(store.dbRowToJson(row)) : null;
        res.json({ok: true, comic, memberInfo});
    }));

    // ── 本地详情 ───────────────────────────────────────────────
    app.get(`${api}/comics/:num`, wrapHandler(async (req, res) => {
        const n = Math.floor(Number(req.params.num));
        const row = await store.comicMeta.get(n);
        if (!row) {
            res.json({ok: false, message: '未找到漫画'});
            return;
        }
        const comic = rewriteComicMediaUrls(store.dbRowToJson(row));
        const eps = Array.isArray(comic.series) && comic.series.length ? comic.series : [];
        const comicDir = comicDirOf();
        comic.series = eps.map((e) => {
            const en = Number(e.id);
            return {
                id: String(e.id),
                name: String(e.name || ''),
                done: isNotEmptySync(path.join(comicDir, `${en}.zip`)),
            };
        });
        const zipStatus = await buildZipStatusMap(comic);

        // 简介按来源给出，详情页用 tab 切换
        const descriptions = await collectDescriptions(comic);
        res.json({ok: true, comic, zipStatus, descriptions});
    }));

    // ── 作品简介：单本刮削 / 记录 / 手动补录 ───────────────────
    app.get(`${api}/comics/:num/scrape-status`, wrapHandler(async (req, res) => {
        const n = Math.floor(Number(req.params.num));
        const sources = scrapeSourceSummary();
        const enabledIds = new Set((sources.list || []).map((s) => s.id));
        // 多取一些，过滤掉已关闭来源的旧日志后再截断，避免旧源把有效记录挤掉
        const rawLogs = await store.comicScrapeLog.list(n, 100);
        const logs = rawLogs.filter((l) => enabledIds.has(l.source)).slice(0, 20);
        // 含空内容行：前端据此判断每个源是「没找过 / 没找到 / 找到」来画 tab 状态
        const checks = await store.comicDescription.list(n);
        res.json({ok: true, logs, checks, sources: {...sources, checked: scrapeCheckedCount(sources, checks)}});
    }));

    app.post(`${api}/comics/:num/scrape-desc`, wrapHandler(async (req, res) => {
        const n = Math.floor(Number(req.params.num));
        const row = await store.comicMeta.get(n);
        if (!row) {
            res.json({ok: false, message: '未找到漫画'});
            return;
        }
        const comic = store.dbRowToJson(row);
        // 底层自动站内搜索（标题 / 作者），不需要用户填品番或页面地址
        const logs = await runScrapeForComic(comic, sendMessage);
        const comicDto = rewriteComicMediaUrls(comic);
        const descriptions = await collectDescriptions(comicDto);
        const sources = scrapeSourceSummary();
        const checks = await store.comicDescription.list(n);
        res.json({ok: true, logs, descriptions, checks, sources: {...sources, checked: scrapeCheckedCount(sources, checks)}});
    }));

    app.post(`${api}/comics/:num/descriptions`, wrapHandler(async (req, res) => {
        const n = Math.floor(Number(req.params.num));
        const row = await store.comicMeta.get(n);
        if (!row) {
            res.json({ok: false, message: '未找到漫画'});
            return;
        }
        const content = String(req.body?.content || '').trim();
        if (!content) {
            res.json({ok: false, message: '简介不能为空'});
            return;
        }
        await store.comicDescription.upsert({
            comic_id: n,
            source: 'manual',
            source_name: String(req.body?.source_name || '手动补录'),
            code: String(req.body?.code || ''),
            url: String(req.body?.url || ''),
            content,
            lang: 'zh',
            quality: 'manual',
            fetched_at: Math.floor(Date.now() / 1000),
        });
        const comic = rewriteComicMediaUrls(store.dbRowToJson(row));
        const descriptions = await collectDescriptions(comic);
        res.json({ok: true, descriptions});
    }));

    // ── 在线搜索 ───────────────────────────────────────────────
    app.get(`${api}/search/comics`, wrapHandler(async (req, res) => {
        const keyword = String(req.query.keyword || '').trim();
        if (!keyword) {
            res.json({ok: false, message: '请输入搜索关键词'});
            return;
        }
        const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
        const sort = String(req.query.sort || '');
        const result = await crawler.search.byKeyword(keyword, page, sort);
        const comicDir = comicDirOf();
        const list = await Promise.all((result.content || []).map(async (item) => {
            const id = Number(item.id);
            const o = {
                ...item,
                id,
                name: String(item.name || ''),
                cover: String(item.image || ''),
                author: Array.isArray(item.author) ? item.author : (item.author ? [String(item.author)] : []),
                tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
                description: String(item.description || ''),
                total_views: String(item.total_views ?? ''),
                likes: String(item.likes ?? ''),
                kind: String((item.category || {}).title || (item.category_sub || {}).title || ''),
                displayKindLabel: String((item.category_sub || {}).title || (item.category || {}).title || ''),
                updateDate: item.update_at ? fmtDate(item.update_at) : '',
                inStore: false,
                canRead: false,
            };
            return rewriteComicMediaUrls(o);
        }));
        // 用统一判定：库里有记录或有可读 zip 都算已收录
        await ctx.resolveLocalState(list);
        res.json({ok: true, list, total: result.total || 0, pages: result.pages || 1});
    }));

    const hotTagCache = { data: [], at: 0 };
    let hotTagPending = null;
    const recCache = { data: [], at: 0 };
    let recPending = null;
    const CACHE_TTL = 120000;

    app.get(`${api}/search/hot-tags`, wrapHandler(async (req, res) => {
        const fresh = req.query?.fresh === '1';
        if (!fresh && hotTagCache.data.length && Date.now() - hotTagCache.at < CACHE_TTL) {
            return res.json({ok: true, list: hotTagCache.data});
        }
        if (!hotTagPending) {
            hotTagPending = crawler.search.hotTags().finally(() => { hotTagPending = null; });
        }
        try {
            const list = await hotTagPending;
            hotTagCache.data = list || [];
            hotTagCache.at = Date.now();
            res.json({ok: true, list: hotTagCache.data});
        } catch (e) {
            if (hotTagCache.data.length) return res.json({ok: true, list: hotTagCache.data});
            throw e;
        }
    }));

    app.get(`${api}/search/random-recommend`, wrapHandler(async (req, res) => {
        const fresh = req.query?.fresh === '1';
        const cloneItems = (items) => items.map((x) => ({...x, author: Array.isArray(x.author) ? [...x.author] : []}));
        if (fresh || !recCache.data.length || Date.now() - recCache.at >= CACHE_TTL) {
            if (!recPending) {
                recPending = (async () => {
                    const list = await crawler.search.randomRecommend();
                    return (list || []).map((item) => {
                        const id = Number(item.id);
                        return rewriteComicMediaUrls({
                            ...item,
                            id,
                            name: String(item.name || ''),
                            cover: String(item.image || ''),
                            author: Array.isArray(item.author) ? item.author : (item.author ? [String(item.author)] : []),
                            description: String(item.description || ''),
                            category: item.category || null,
                            category_sub: item.category_sub || null,
                            liked: !!item.liked,
                            is_favorite: !!item.is_favorite,
                            update_at: item.update_at || 0,
                            inStore: false,
                            canRead: false,
                        });
                    });
                })().finally(() => { recPending = null; });
            }
            try {
                const items = await recPending;
                recCache.data = items;
                recCache.at = Date.now();
            } catch (e) {
                if (!recCache.data.length) throw e;
            }
        }
        const items = cloneItems(recCache.data);
        await ctx.resolveLocalState(items);
        res.json({ok: true, list: items});
    }));
};
