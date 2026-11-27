'use strict';

/**
 * AI 找本路由
 *   GET  /api/ai/status   是否已配置（前端据此进入空态）
 *   POST /api/ai/test     最小请求验证地址 / 密钥 / 模型
 *   POST /api/ai/chat     一轮工具调用，返回 { answer, steps, comics }
 *
 * 设计取舍：
 * 1、不做流式输出。找本的关键信息是「调了哪些检索、拿到几本」，工具级步骤比逐字吐思维链
 *    更有用，也不会让界面一直跳动；前端在等待时显示计时即可。
 * 2、协议只实现 OpenAI 兼容与 Anthropic Messages 两种（都是标准形态），不猜私有格式。
 * 3、所有超时/网络错误都转成可读中文，前端直接展示在对话里。
 */
const path = require('node:path');
const {isNotEmptySync} = require('../../util/file');

const DEFAULT_PROMPT = `你是「AI 找本」，运行在用户的本地漫画管理器里。用户会用自然语言描述想看的漫画，
你的任务是调用检索工具，在本地库和他主站账号能看到的内容里找到合适的作品。

规则：
0. 输出格式是硬性要求：纯文本，禁止 Markdown 表格、| 管道符、## 标题、代码块。
   每本一行：1. 《书名》（作者）— 一句话理由。界面不渲染 Markdown，写了就是乱码。
1. 优先用 search_local 检索本地库。用户说的条件可以拆开：标题关键词、作者、标签分别试，
   不要一次塞进一个长句。整个回答最多检索 3 次，拿到像样的结果就直接给结论，
   不要为了「更全」反复换关键词重搜（本地库检索一次要好几秒）。
2. 本地结果不足，或用户明确要「新的 / 主站上的」，再用 search_online。
3. 需要确认能不能读、有几章时用 get_comic。
4. 最多推荐 {{max_results}} 本。先给一句结论，再列书名，每本附一句为什么适合他。
5. 绝不编造库里没有的作品。找不到就直说，并给一个相近的替代方向。
6. 用简体中文回答，简洁，不要复述工具原始 JSON。
7. 回答直接写给人看：不要用 Markdown 表格、管道符、代码块或井号标题（界面不渲染）。

当前本地库共 {{library_size}} 条作品。`;

/** UI 上的工具开关对应的工具名 */
const TOOL_DEFS = {
    local: {
        name: 'search_local',
        label: '检索本地库',
        description: '在本地漫画库检索作品。query 匹配标题/作者/标签，tags 为精确标签（AND），author 为精确作者。返回命中总数与前若干条。',
        parameters: {
            type: 'object',
            properties: {
                query: {type: 'string', description: '标题或任意关键词'},
                tags: {type: 'array', items: {type: 'string'}, description: '精确标签，多个为同时满足'},
                author: {type: 'string', description: '精确作者名'},
                sort: {type: 'string', enum: ['update_time', 'addtime', 'total_views', 'likes'], description: '排序字段，默认 update_time'},
                limit: {type: 'number', description: '返回条数，默认取设置里的上限'},
            },
            additionalProperties: false,
        },
    },
    comic: {
        name: 'get_comic',
        label: '读取作品信息',
        description: '按 JM 编码读取作品详情：章节列表、每章是否已下载、是否有可读 ZIP。',
        parameters: {
            type: 'object',
            properties: {
                ids: {type: 'array', items: {type: 'number'}, description: 'JM 编码，最多 8 个'},
            },
            required: ['ids'],
            additionalProperties: false,
        },
    },
    online: {
        name: 'search_online',
        label: '在线搜索主站',
        description: '用关键词到 JM 主站搜索（较慢，受网络与登录状态影响）。返回主站结果及是否已在本地库。',
        parameters: {
            type: 'object',
            properties: {
                keyword: {type: 'string', description: '搜索关键词'},
                page: {type: 'number', description: '页码，默认 1'},
            },
            required: ['keyword'],
            additionalProperties: false,
        },
    },
};

/** 取当前 AI 配置（允许前端传 override，用于「测试连接」不必先保存） */
function readAiConfig(config, override) {
    const c = typeof config.get === 'function' ? config.get() : {...config};
    const o = override && typeof override === 'object' ? override : {};
    // 测试连接时前端传的是表单里的短键名（baseUrl/apiKey/model/protocol），
    // 为空则回落到已保存的配置，避免「没保存就测」测到空值
    const pick = (shortKey, configValue, def) => {
        const ov = o[shortKey];
        if (ov !== undefined && ov !== null && String(ov).trim() !== '') return ov;
        return configValue === undefined || configValue === null ? def : configValue;
    };
    const baseUrl = String(pick('baseUrl', c.aiBaseUrl, '') || '').trim().replace(/\/+$/, '');
    return {
        protocol: String(pick('protocol', c.aiProtocol, 'openai')).toLowerCase() === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl,
        apiKey: String(pick('apiKey', c.aiApiKey, '') || '').trim(),
        model: String(pick('model', c.aiModel, '') || '').trim(),
        prompt: String(c.aiPrompt || '').trim(),
        temperature: clampNum(c.aiTemperature, 0, 2, 0.3),
        maxResults: clampNum(c.aiMaxResults, 1, 20, 8),
        maxSteps: clampNum(c.aiMaxSteps, 1, 12, 6),
        timeout: clampNum(c.aiTimeout, 5000, 300000, 60000),
        tools: {
            local: c.aiToolLocal !== false,
            comic: c.aiToolComic !== false,
            online: c.aiToolOnline !== false,
        },
    };
}

function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

function missingOf(cfg) {
    const missing = [];
    if (!cfg.baseUrl) missing.push('API 地址');
    if (!cfg.model) missing.push('模型 ID');
    return missing;
}

function isConfigured(cfg) {
    return missingOf(cfg).length === 0;
}

function chatUrlOf(cfg) {
    return `${cfg.baseUrl}/chat/completions`;
}

function messagesUrlOf(cfg) {
    return `${cfg.baseUrl}/messages`;
}

/** 把 schema 里的工具转成 OpenAI tools 数组 */
function openAiTools(cfg) {
    const out = [];
    if (cfg.tools.local) out.push(toOpenAi(TOOL_DEFS.local));
    if (cfg.tools.comic) out.push(toOpenAi(TOOL_DEFS.comic));
    if (cfg.tools.online) out.push(toOpenAi(TOOL_DEFS.online));
    return out;
}

function toOpenAi(def) {
    return {
        type: 'function',
        function: {name: def.name, description: def.description, parameters: def.parameters},
    };
}

function anthropicTools(cfg) {
    const out = [];
    if (cfg.tools.local) out.push({name: TOOL_DEFS.local.name, description: TOOL_DEFS.local.description, input_schema: TOOL_DEFS.local.parameters});
    if (cfg.tools.comic) out.push({name: TOOL_DEFS.comic.name, description: TOOL_DEFS.comic.description, input_schema: TOOL_DEFS.comic.parameters});
    if (cfg.tools.online) out.push({name: TOOL_DEFS.online.name, description: TOOL_DEFS.online.description, input_schema: TOOL_DEFS.online.parameters});
    return out;
}

function safeParse(json) {
    if (!json) return {};
    if (typeof json === 'object') return json;
    try { return JSON.parse(json); } catch { return {}; }
}

/** 统一的 HTTP 调用，带超时与中文错误 */
async function requestJson(url, init, timeout) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    try {
        const r = await fetch(url, {...init, signal: ac.signal});
        const text = await r.text();
        if (!r.ok) {
            let msg = text.slice(0, 800);
            try {
                const j = JSON.parse(text);
                msg = j.error?.message || j.message || msg;
            } catch { /* 原样截断 */ }
            throw new Error(`HTTP ${r.status}：${msg || '无响应内容'}`);
        }
        try { return JSON.parse(text); } catch { throw new Error('服务返回的不是 JSON（可能不是兼容接口）'); }
    } catch (e) {
        if (e && (e.name === 'AbortError' || String(e.message).includes('aborted'))) {
            throw new Error(`请求超时（${Math.round(timeout / 1000)}s）`);
        }
        const cause = e?.cause?.code || e?.cause?.message;
        throw new Error(`${e.message}${cause ? `（${cause}）` : ''}`);
    } finally {
        clearTimeout(timer);
    }
}

function headersOf(cfg) {
    const h = {'Content-Type': 'application/json'};
    if (cfg.apiKey) h.Authorization = `Bearer ${cfg.apiKey}`;
    return h;
}

/** 读取 SSE 流，每收到一个 data: JSON 就回调一次 */
async function requestStream(url, init, timeout, onJson) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    try {
        const r = await fetch(url, {...init, signal: ac.signal});
        if (!r.ok) {
            const text = await r.text().catch(() => '');
            let msg = text.slice(0, 500);
            try { msg = JSON.parse(text).error?.message || msg; } catch { /* 原样 */ }
            throw new Error(`HTTP ${r.status}：${msg || '无响应内容'}`);
        }
        const reader = r.body && r.body.getReader ? r.body.getReader() : null;
        if (!reader) throw new Error('服务没有返回可读的流');
        const decoder = new TextDecoder();
        let buf = '';
        // eslint-disable-next-line no-constant-condition
        while (true) {
            const {value, done} = await reader.read();
            if (done) break;
            buf += decoder.decode(value, {stream: true});
            let idx;
            while ((idx = buf.indexOf('\n\n')) >= 0) {
                const chunk = buf.slice(0, idx);
                buf = buf.slice(idx + 2);
                for (const line of chunk.split('\n')) {
                    const s = line.trim();
                    if (!s.startsWith('data:')) continue;
                    const data = s.slice(5).trim();
                    if (!data || data === '[DONE]') continue;
                    try { onJson(JSON.parse(data)); } catch { /* 坏包跳过 */ }
                }
            }
        }
    } catch (e) {
        if (e && (e.name === 'AbortError' || String(e.message).includes('aborted'))) {
            throw new Error(`请求超时（${Math.round(timeout / 1000)}s）`);
        }
        const cause = e?.cause?.code || e?.cause?.message;
        throw new Error(`${e.message}${cause ? `（${cause}）` : ''}`);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * OpenAI 兼容的流式请求：推理型模型的 reasoning_content 与正文都按增量回调，
 * tool_calls 分片自行拼回完整调用。
 */
async function callOpenAiStream(cfg, messages, tools, maxTokens, onDelta) {
    const body = {
        model: cfg.model,
        messages,
        temperature: cfg.temperature,
        max_tokens: maxTokens || 1536,
        stream: true,
    };
    if (tools && tools.length) { body.tools = tools; body.tool_choice = 'auto'; }
    const out = {content: '', reasoning_content: '', tool_calls: []};
    const calls = new Map();
    await requestStream(chatUrlOf(cfg), {method: 'POST', headers: headersOf(cfg), body: JSON.stringify(body)}, cfg.timeout, (j) => {
        const d = j?.choices?.[0]?.delta || {};
        if (typeof d.reasoning_content === 'string' && d.reasoning_content) {
            out.reasoning_content += d.reasoning_content;
            if (onDelta?.reason) onDelta.reason(d.reasoning_content);
        }
        if (typeof d.content === 'string' && d.content) {
            out.content += d.content;
            if (onDelta?.text) onDelta.text(d.content);
        }
        if (Array.isArray(d.tool_calls)) {
            for (const tc of d.tool_calls) {
                const i = Number.isFinite(Number(tc.index)) ? Number(tc.index) : 0;
                const cur = calls.get(i) || {id: '', type: 'function', function: {name: '', arguments: ''}};
                if (tc.id) cur.id = tc.id;
                if (tc.function?.name) cur.function.name += tc.function.name;
                if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
                calls.set(i, cur);
            }
        }
    });
    out.tool_calls = [...calls.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => ({id: v.id || `call_${Math.random().toString(36).slice(2, 8)}`, type: 'function', function: v.function}));
    return out;
}

/** OpenAI 兼容：一轮请求 */
async function callOpenAi(cfg, messages, tools, maxTokens) {
    const body = {
        model: cfg.model,
        messages,
        temperature: cfg.temperature,
        stream: false,
    };
    if (tools && tools.length) body.tools = tools;
    if (maxTokens) body.max_tokens = maxTokens;
    const j = await requestJson(chatUrlOf(cfg), {method: 'POST', headers: headersOf(cfg), body: JSON.stringify(body)}, cfg.timeout);
    const msg = j?.choices?.[0]?.message;
    if (!msg) throw new Error('响应里没有 choices[0].message');
    return msg;
}

/** Anthropic Messages：一轮请求 */
async function callAnthropic(cfg, messages, tools, maxTokens) {
    const system = messages.find((m) => m.role === 'system');
    const rest = messages.filter((m) => m.role !== 'system');
    const body = {
        model: cfg.model,
        max_tokens: maxTokens || 1536,
        temperature: cfg.temperature,
        messages: rest,
    };
    if (system) body.system = system.content;
    if (tools && tools.length) body.tools = tools;
    const h = {'Content-Type': 'application/json', 'anthropic-version': '2023-06-01'};
    if (cfg.apiKey) h['x-api-key'] = cfg.apiKey;
    const j = await requestJson(messagesUrlOf(cfg), {method: 'POST', headers: h, body: JSON.stringify(body)}, cfg.timeout);
    const blocks = j?.content;
    if (!Array.isArray(blocks)) throw new Error('响应里没有 content 数组');
    return blocks;
}

/** 本地库统计：给系统提示词用 */
async function librarySize(store) {
    try {
        const {total} = await store.comicMeta.page({
            sort: 'update_time', order: 'DESC', page: 1, pageSize: 1, banned: 'false',
        });
        return Number(total) || 0;
    } catch {
        return 0;
    }
}

/** DB 行 → 前端卡片需要的字段 */
function rowToComic(row, ctx) {
    const {store, rewriteComicMediaUrls, fmtDate} = ctx;
    const comicDir = path.join(ctx.config.dataDir, 'comic');
    const j = rewriteComicMediaUrls(store.dbRowToJson(row));
    const id = Number(j.id);
    return {
        id,
        name: String(j.name || `JM${id}`),
        cover: String(j.cover || ''),
        author: Array.isArray(j.author) ? j.author.map(String) : [],
        tags: Array.isArray(j.tags) ? j.tags.map(String).slice(0, 5) : [],
        kind: '',
        displayKindLabel: '',
        total_views: String(j.total_views ?? ''),
        likes: String(j.likes ?? ''),
        updateDate: j.update_time ? fmtDate(j.update_time) : '',
        inStore: true,
        canRead: isNotEmptySync(path.join(comicDir, `${id}.zip`)),
    };
}

/** 精简给模型看的字段，避免把整段简介塞进上下文 */
function slimForModel(c) {
    return {
        id: c.id,
        name: c.name,
        author: c.author,
        tags: c.tags,
        views: c.total_views,
        likes: c.likes,
        update: c.updateDate,
        downloaded: c.canRead,
    };
}

/**
 * 执行一个工具调用
 * @return {{payload:*, comics?:Array, count?:number}}
 */
async function execTool(name, args, cfg, ctx) {
    const {store, crawler} = ctx;
    const comicDir = path.join(ctx.config.dataDir, 'comic');

    if (name === TOOL_DEFS.local.name) {
        if (!cfg.tools.local) throw new Error('本地库检索工具已在设置里关闭');
        const qo = {
            name: String(args.query || '').trim(),
            author: String(args.author || '').trim(),
            tags: Array.isArray(args.tags) ? args.tags.map((s) => String(s).trim()).filter(Boolean).join(',') : '',
            sort: ['update_time', 'addtime', 'total_views', 'likes'].includes(args.sort) ? args.sort : 'update_time',
            order: 'DESC',
            banned: 'false',
            page: 1,
            pageSize: Math.min(20, Math.max(1, Math.floor(Number(args.limit) || cfg.maxResults))),
        };
        const {total, rows} = await store.comicMeta.page(qo);
        const comics = rows.map((row) => rowToComic(row, ctx));
        return {
            count: Number(total) || 0,
            comics,
            payload: {total: Number(total) || 0, returned: comics.length, items: comics.map(slimForModel)},
        };
    }

    if (name === TOOL_DEFS.comic.name) {
        if (!cfg.tools.comic) throw new Error('作品详情工具已在设置里关闭');
        const ids = (Array.isArray(args.ids) ? args.ids : [])
            .map((n) => Math.floor(Number(n)))
            .filter((n) => Number.isFinite(n) && n > 0)
            .slice(0, 8);
        if (!ids.length) throw new Error('ids 不能为空');
        const items = [];
        for (const id of ids) {
            const row = await store.comicMeta.get(id);
            if (!row) { items.push({id, found: false}); continue; }
            const comic = rowToComic(row, ctx);
            let rawSeries = [];
            try {
                rawSeries = Array.isArray(row.series) ? row.series : JSON.parse(row.series || '[]');
            } catch { rawSeries = []; }
            const series = (Array.isArray(rawSeries) ? rawSeries : []).map((e) => {
                const en = Number(e.id);
                return {id: en, name: String(e.name || ''), done: isNotEmptySync(path.join(comicDir, `${en}.zip`))};
            });
            items.push({
                id,
                found: true,
                name: comic.name,
                chapters: series.length || 1,
                readableNow: comic.canRead,
                downloaded: series.length ? series.filter((s) => s.done).length : (comic.canRead ? 1 : 0),
                series,
            });
        }
        return {count: ids.length, payload: {items}};
    }

    if (name === TOOL_DEFS.online.name) {
        if (!cfg.tools.online) throw new Error('在线搜索工具已在设置里关闭');
        const keyword = String(args.keyword || '').trim();
        if (!keyword) throw new Error('keyword 不能为空');
        const page = Math.max(1, Math.floor(Number(args.page) || 1));
        const r = await crawler.search.byKeyword(keyword, page);
        const comics = [];
        for (const item of (r.content || []).slice(0, cfg.maxResults)) {
            const id = Number(item.id);
            comics.push(ctx.rewriteComicMediaUrls({
                id,
                name: String(item.name || ''),
                cover: String(item.image || ''),
                author: Array.isArray(item.author) ? item.author.map(String) : (item.author ? [String(item.author)] : []),
                tags: Array.isArray(item.tags) ? item.tags.map(String).slice(0, 5) : [],
                displayKindLabel: String(item.category_sub?.title || item.category?.title || ''),
                total_views: String(item.total_views ?? ''),
                likes: String(item.likes ?? ''),
                updateDate: '',
                inStore: false,
                canRead: false,
            }));
        }
        // 统一判定「已收录 / 可读」
        await ctx.resolveLocalState(comics);
        return {count: Number(r.total) || comics.length, comics, payload: {total: Number(r.total) || comics.length, items: comics.map(slimForModel)}};
    }

    throw new Error(`未知工具：${name}`);
}

function stepDetail(name, args) {
    if (name === TOOL_DEFS.local.name) {
        const parts = [];
        if (args.query) parts.push(`关键词「${args.query}」`);
        if (args.tags?.length) parts.push(`标签「${[].concat(args.tags).join(' / ')}」`);
        if (args.author) parts.push(`作者「${args.author}」`);
        return parts.join('，') || '按更新时间浏览';
    }
    if (name === TOOL_DEFS.comic.name) return `JM${(args.ids || []).join(' / JM')}`;
    if (name === TOOL_DEFS.online.name) return `主站搜「${args.keyword || ''}」`;
    return '';
}

function stepLabel(name) {
    return Object.values(TOOL_DEFS).find((d) => d.name === name)?.label || name;
}

function buildSystemPrompt(cfg, size) {
    const base = cfg.prompt || DEFAULT_PROMPT;
    return base
        .replace(/\{\{max_results\}\}/g, String(cfg.maxResults))
        .replace(/\{\{library_size\}\}/g, size.toLocaleString('zh-CN'))
        .replace(/\{\{today\}\}/g, new Date().toISOString().slice(0, 10));
}

/** 归一化前端传来的历史（只保留 user/assistant 文本，截断过长内容） */
function normalizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .slice(-12)
        .map((m) => ({role: m.role, content: m.content.slice(0, 4000)}));
}

function dedupeComics(list, max) {
    const seen = new Set();
    const out = [];
    for (const c of list) {
        if (!c || !Number.isFinite(Number(c.id))) continue;
        const id = Number(c.id);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({...c, id});
        if (out.length >= max) break;
    }
    return out;
}

/**
 * 跑完整的一轮「模型 → 工具 → 模型」循环。
 * hooks.onStep(step) 每完成一个工具就回调一次，hooks.onReason(text) 在模型吐思考时回调，
 * 这样流式接口能把过程实时推给前端，不必等全部跑完。
 */
async function runChat({cfg, history, ctx, onStep, onReason, onText}) {
    const started = Date.now();
    const steps = [];
    const collected = [];
    let answer = '';
    const size = await librarySize(ctx.store);
    const system = buildSystemPrompt(cfg, size);
    const deadline = started + Math.max(cfg.timeout * 3, 120000);

    const pushStep = (s) => {
        steps.push(s);
        try { onStep && onStep(s); } catch { /* 推送失败不影响主流程 */ }
    };
    const pushReason = (text) => {
        const t = String(text || '');
        if (t) try { onReason && onReason(t); } catch { /* 同上 */ }
    };
    const pushText = (text) => {
        const t = String(text || '');
        if (t) try { onText && onText(t); } catch { /* 同上 */ }
    };
    const deltaHooks = {reason: pushReason, text: pushText};
    const stepOf = (name, args, t0, out, err) => (err
        ? {name, label: stepLabel(name), detail: stepDetail(name, args), count: null, ms: Date.now() - t0, ok: false, error: String(err.message || err)}
        : {name, label: stepLabel(name), detail: stepDetail(name, args), count: out.count ?? null, ms: Date.now() - t0, ok: true});

    // 同一轮对话里重复的同样调用直接复用结果：本地库检索单次要 5-10s，模型常会重复问
    const cache = new Map();
    const callTool = async (name, args) => {
        const key = `${name}:${JSON.stringify(args || {})}`;
        if (cache.has(key)) return cache.get(key);
        const out = await execTool(name, args, cfg, ctx);
        cache.set(key, out);
        return out;
    };

    if (cfg.protocol === 'anthropic') {
        const messages = [{role: 'system', content: system}, ...history];
        let finished = false;
        for (let i = 0; i < cfg.maxSteps && !finished && Date.now() < deadline; i++) {
            const blocks = await callAnthropic(cfg, messages, anthropicTools(cfg));
            const texts = blocks.filter((b) => b.type === 'text').map((b) => b.text);
            const uses = blocks.filter((b) => b.type === 'tool_use');
            if (uses.length) {
                messages.push({role: 'assistant', content: blocks});
                const results = [];
                for (const use of uses) {
                    const args = safeParse(use.input);
                    const t0 = Date.now();
                    let payload;
                    let ok = true;
                    let step;
                    try {
                        const out = await callTool(use.name, args);
                        payload = out.payload;
                        if (out.comics) collected.push(...out.comics);
                        step = stepOf(use.name, args, t0, out);
                    } catch (e) {
                        ok = false;
                        payload = {error: String(e.message || e)};
                        step = stepOf(use.name, args, t0, null, e);
                    }
                    pushStep(step);
                    results.push({type: 'tool_result', tool_use_id: use.id, content: JSON.stringify(payload), is_error: !ok});
                }
                messages.push({role: 'user', content: results});
                continue;
            }
            answer = texts.join('\n').trim();
            finished = true;
        }
        if (answer) pushText(answer);
        if (!answer) {
            // 轮次/时间耗尽时补一轮「只总结、不准再调工具」，避免空手而归
            const t0 = Date.now();
            try {
                const blocks = await callAnthropic(
                    cfg,
                    [...messages, {role: 'user', content: CLOSING_NUDGE}],
                    [],
                );
                answer = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
                if (answer) pushText(answer);
                pushStep({name: 'summarize', label: '整理结论', detail: '不再检索，直接总结', count: collected.length || null, ms: Date.now() - t0, ok: !!answer});
            } catch (e) {
                pushStep({name: 'summarize', label: '整理结论', detail: '不再检索，直接总结', count: null, ms: Date.now() - t0, ok: false, error: String(e.message || e)});
            }
        }
    } else {
        const messages = [{role: 'system', content: system}, ...history];
        let finished = false;
        for (let i = 0; i < cfg.maxSteps && !finished && Date.now() < deadline; i++) {
            const msg = await callOpenAiStream(cfg, messages, openAiTools(cfg), null, deltaHooks);
            pushReason(msg.reasoning_content);
            const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
            if (calls.length) {
                messages.push({role: 'assistant', content: msg.content || '', tool_calls: calls});
                for (const tc of calls) {
                    const name = tc.function?.name || '';
                    const args = safeParse(tc.function?.arguments);
                    const t0 = Date.now();
                    let payload;
                    let step;
                    try {
                        const out = await callTool(name, args);
                        payload = out.payload;
                        if (out.comics) collected.push(...out.comics);
                        step = stepOf(name, args, t0, out);
                    } catch (e) {
                        payload = {error: String(e.message || e)};
                        step = stepOf(name, args, t0, null, e);
                    }
                    pushStep(step);
                    messages.push({role: 'tool', tool_call_id: tc.id, content: JSON.stringify(payload)});
                }
                continue;
            }
            answer = String(msg.content || '').trim();
            if (!answer && msg.reasoning_content) {
                // 推理型模型把预算烧在 reasoning 上导致 content 为空：让它直接收尾
                messages.push({role: 'assistant', content: String(msg.reasoning_content)});
                messages.push({role: 'user', content: '直接给出最终回答，不要复述思考过程。'});
                continue;
            }
            finished = true;
        }
        if (!answer && collected.length) {
            // 检索到了作品但模型没给结论：关掉工具再补一轮总结
            const t0 = Date.now();
            try {
                const msg = await callOpenAiStream(cfg, [...messages, {role: 'user', content: CLOSING_NUDGE}], null, null, deltaHooks);
                answer = String(msg.content || '').trim();
                pushReason(msg.reasoning_content);
                pushStep({name: 'summarize', label: '整理结论', detail: '不再检索，直接总结', count: collected.length, ms: Date.now() - t0, ok: !!answer});
            } catch (e) {
                pushStep({name: 'summarize', label: '整理结论', detail: '不再检索，直接总结', count: null, ms: Date.now() - t0, ok: false, error: String(e.message || e)});
            }
        }
    }

    if (!answer) answer = '模型这轮没有给出结论，换个说法再问一次会更稳。';
    return {
        answer,
        steps,
        comics: dedupeComics(collected, cfg.maxResults),
        librarySize: size,
        elapsedMs: Date.now() - started,
    };
}

const CLOSING_NUDGE = '检索已经结束。请只根据上面工具返回的结果，直接给出最终回答：列出 1-3 本最贴近的作品，写清标题和为什么像；不要调用工具，不要复述思考过程。';

module.exports = function registerAiRoutes(app, ctx) {
    const {api, config, store, wrapHandler} = ctx;

    // ── 配置状态 ───────────────────────────────────────────────
    app.get(`${api}/ai/status`, (_req, res) => {
        try {
            const cfg = readAiConfig(config);
            const missing = missingOf(cfg);
            res.json({
                ok: true,
                configured: missing.length === 0,
                missing,
                model: cfg.model,
                protocol: cfg.protocol,
                hasKey: !!cfg.apiKey,
                promptIsCustom: !!cfg.prompt,
            });
        } catch (e) {
            res.json({ok: false, message: String(e.message || e)});
        }
    });

    // ── 刷新已下载状态：统一走 resolveLocalState（可读必然已收录）─────
    app.get(`${api}/ai/local-status`, wrapHandler(async (req, res) => {
        const ids = String(req.query.ids || '')
            .split(',')
            .map((s) => Number(String(s).trim()))
            .filter((n) => n > 0)
            .slice(0, 60);
        const items = ids.map((id) => ({id, canRead: false, inStore: false}));
        await ctx.resolveLocalState(items);
        res.json({ok: true, items});
    }));

    // ── 连接测试 ───────────────────────────────────────────────
    app.post(`${api}/ai/test`, wrapHandler(async (req, res) => {
        const cfg = readAiConfig(config, req.body || {});
        const missing = missingOf(cfg);
        if (missing.length) {
            res.json({ok: false, message: `还没配置：${missing.join('、')}`, missing});
            return;
        }
        const started = Date.now();
        try {
            if (cfg.protocol === 'anthropic') {
                const blocks = await callAnthropic(cfg, [{role: 'user', content: '你好，只回复 ok'}], [], 512);
                const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('') || 'ok';
                res.json({ok: true, message: '连接成功', reply: text.slice(0, 200), durationMs: Date.now() - started, model: cfg.model});
            } else {
                const msg = await callOpenAi(cfg, [{role: 'user', content: '你好，只回复 ok'}], null, 512);
                // 部分推理型模型会先把预算花在 reasoning_content 上，content 为空
                const text = String(msg.content || msg.reasoning_content || 'ok');
                res.json({ok: true, message: '连接成功', reply: text.slice(0, 200), durationMs: Date.now() - started, model: cfg.model});
            }
        } catch (e) {
            res.json({ok: false, message: String(e.message || e), durationMs: Date.now() - started});
        }
    }));

    // ── 对话（一轮工具调用后返回）──────────────────────────────
    app.post(`${api}/ai/chat`, wrapHandler(async (req, res) => {
        const cfg = readAiConfig(config);
        const missing = missingOf(cfg);
        if (missing.length) {
            res.json({ok: false, message: `请先在设置里配置：${missing.join('、')}`, missing});
            return;
        }
        const history = normalizeHistory(req.body?.messages);
        if (!history.length || history[history.length - 1].role !== 'user') {
            res.json({ok: false, message: '缺少用户消息'});
            return;
        }

        const started = Date.now();
        try {
            const out = await runChat({cfg, history, ctx});
            res.json({ok: true, ...out});
        } catch (e) {
            res.json({ok: false, message: String(e.message || e), elapsedMs: Date.now() - started});
        }
    }));

    // ── 流式对话：边跑工具边把步骤推给前端（SSE）──────────────
    app.post(`${api}/ai/chat/stream`, async (req, res) => {
        const cfg = readAiConfig(config);
        const fail = (message, extra = {}) => res.json({ok: false, message, ...extra});
        const missing = missingOf(cfg);
        if (missing.length) return fail(`请先在设置里配置：${missing.join('、')}`, {missing});
        const history = normalizeHistory(req.body?.messages);
        if (!history.length || history[history.length - 1].role !== 'user') return fail('缺少用户消息');

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') res.flushHeaders();

        let closed = false;
        const write = (obj) => {
            if (closed) return;
            try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch { closed = true; }
        };
        const started = Date.now();
        // 空闲心跳：本地推理模型单步可能几十秒，防止浏览器/代理判定连接死掉
        const heartbeat = setInterval(() => {
            if (closed) return;
            try { res.write(': ping\n\n'); } catch { closed = true; }
        }, 15000);
        // 注意监听 res 而不是 req：req 的 close 在请求体读完就会触发，会把后续推送全吞掉
        res.on('close', () => { closed = true; clearInterval(heartbeat); });

        write({type: 'start', model: cfg.model, at: started});
        try {
            const out = await runChat({
                cfg, history, ctx,
                onStep: (step) => write({type: 'step', step}),
                onReason: (text) => write({type: 'reason', text: text.slice(0, 2000)}),
                onText: (text) => write({type: 'text', text: text.slice(0, 2000)}),
            });
            write({type: 'done', ok: true, ...out});
        } catch (e) {
            write({type: 'error', ok: false, message: String(e.message || e), elapsedMs: Date.now() - started});
        } finally {
            clearInterval(heartbeat);
            closed = true;
            try { res.end(); } catch { /* 连接已断开 */ }
        }
    });
};

module.exports._test = {readAiConfig, buildSystemPrompt, normalizeHistory, dedupeComics, execTool, missingOf};
