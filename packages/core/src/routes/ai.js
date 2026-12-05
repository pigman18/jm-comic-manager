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

/** 固定的操作规则：即使用户写了自定义提示词，也要把这段拼在后面，保证工具与数量上限生效 */
const OPERATING_RULES = `规则：
0. 输出格式是硬性要求：纯文本，禁止 Markdown 表格、| 管道符、## 标题、代码块、** 加粗。
   推荐作品时每本一行：1. 《书名》（作者）— 一句话理由。界面不渲染 Markdown，写了就是乱码。
1. 优先用 search_local 检索本地库。用户说的条件可以拆开：标题关键词、作者、标签分别试，
   不要一次塞进一个长句。除关键词检索外，还可以把 query 留空、用 page 翻页，按热度/更新时间
   顺序浏览全库书名（每页最多 20 条）；
   最多调用 {{max_steps}} 次工具；不要把额度用满，查到可用结果后立刻收尾写结论。
2. 想按任意条件组合检索、或按剧情关键词扫全库时，优先用 query_local 自己写只读 SQL
   （单条 SELECT，最多 200 行）：标题、标签、作者、播放量都能组合，比一页页翻快得多。
   注意 tags/author 是 JSON 文本数组，精确过滤可用 comic_meta_tag / comic_meta_author。
3. 返回结果里的 desc 是库里已有的简介；desc 为空时只能根据标题、标签推断剧情，
   理由里必须写明「按标题/标签推断」，绝不能当成官方简介。
4. 本地结果不足，或用户明确要「新的 / 主站上的」，再用 search_online。
5. 需要确认能不能读、有几章时用 get_comic。
6. 用户说「下载 / 帮我下这几本」时直接调用 download_comic；已在队列或已下载的会跳过。
   说「收藏 / 加入收藏」用 favorite_comic。执行完在回答里说明入队/收藏了几本、跳过了哪些。
   用户没明确要求下载或收藏时，不要自作主张批量下载。
7. 最多推荐 {{max_results}} 本。先给一句结论，再列书名，每本附一句为什么适合他。
   推荐之后必须调用 show_comics，把要展示的编码一次传齐（最多 20 个）——右侧卡片区只显示它给的本，
   不调用它右侧就不会出新卡片；传的编码必须真实存在于检索结果里。
   回答里列出的书名条数必须和传给 show_comics 的编码数量完全一致：列几本、就传几个编码，
   不要多列也不要少列，否则左右两边对不上。
8. 绝不编造库里没有的作品。找不到就直说，并给一个相近的替代方向。
9. 用简体中文回答，简洁，不要复述工具原始 JSON。
10. 回答直接写给人看：不要用 Markdown 表格、管道符、代码块或井号标题（界面不渲染）。
11. 用户说「匹配简介 / 补简介 / 刮削简介」时，先用 search_local 确认真实 JM 编码，
    再调用 scrape_description（1~3 本，真实联网、每本可能数十秒）。它只做简介匹配并写库，
    不返回作品列表；跑完说明每个源是否找到、写入了哪些源，不要编造没找到的源。

当前本地库共 {{library_size}} 条作品。`;

const DEFAULT_PROMPT = `你是「AI 助手」，运行在用户的本地漫画管理器里，权限完整：可以检索本地库与主站、
读作品详情、自由查库（全部表结构可读），也可以直接执行操作（加入下载队列、收藏/取消收藏、
调用第三方源匹配并写入作品简介）。
用户会用自然语言描述需求，你要自己决定用什么工具去完成，并在结束后说清做了什么。

${OPERATING_RULES}`;

/** UI 上的工具开关对应的工具名 */
const TOOL_DEFS = {
    local: {
        name: 'search_local',
        label: '检索本地库',
        description: '在本地漫画库检索作品。query 匹配标题/作者/标签/简介；query 留空时按 sort 分页浏览全部作品名（用 page 翻页）。tags 为精确标签（AND），author 为精确作者。返回命中总数与前若干条（含简介摘要）。',
        parameters: {
            type: 'object',
            properties: {
                query: {type: 'string', description: '标题/作者/标签/简介关键词，可留空用于「翻全库」'},
                tags: {type: 'array', items: {type: 'string'}, description: '精确标签，多个为同时满足'},
                author: {type: 'string', description: '精确作者名'},
                sort: {type: 'string', enum: ['update_time', 'addtime', 'total_views', 'likes'], description: '排序字段，默认 update_time'},
                page: {type: 'number', description: '页码（与 limit 配合翻页），默认 1'},
                limit: {type: 'number', description: '返回条数，默认取设置里的上限，最大 20'},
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
    db: {
        name: 'query_local',
        label: '自由查库（SQL）',
        description: '对本地库执行只读 SQL（只允许单条 SELECT，最多返回 200 行）。适合任意组合条件、模糊查剧情、统计题材。'
            + '表结构（全部可查）：'
            + 'comic_meta(id,name,author,tags,series,series_id,description,total_views,likes,addtime,update_time,images,works,actors,comment_total,liked,is_favorite,price,purchased,create_time)，'
            + '其中 tags/author/works/actors 是 JSON 文本数组（JSON_VALID 后可 json_each 拆分），description 是主站原文、多数为空；'
            + 'comic_description(comic_id,source,source_name,code,url,content,lang,quality,fetched_at,checked_at,checked_status,checked_message) 存第三方源刮到的简介，content 为正文；'
            + 'comic_scrape_log(comic_id,source,status,message,code,url,started_at,finished_at) 为逐源刮削记录；'
            + 'comic_history(album_id,episode_id,read_time) 阅读历史；comic_read(id) 已读、comic_ban(id) 屏蔽、comic_star(id) 收藏（均已含时间戳列）；'
            + 'comic_automation_state/comic_automation_run 自动化状态与运行记录，comic_ingest_block/comic_ingest_run 入库块与运行记录；'
            + 'comic_meta_tag(comic_id,tag)、comic_meta_author(comic_id,author)、comic_work(comic_id,work)、comic_meta_actor(comic_id,actor) 可精确过滤。'
            + '示例：SELECT id,name,total_views FROM comic_meta WHERE name LIKE \'%关键词%\' ORDER BY total_views DESC LIMIT 50；'
            + '查有第三方简介的作品：SELECT comic_id,source,length(content) FROM comic_description WHERE length(content)>50 LIMIT 50。',
        parameters: {
            type: 'object',
            properties: {
                sql: {type: 'string', description: '单条只读 SELECT 语句，建议自己带 LIMIT'},
                maxRows: {type: 'number', description: '返回行数上限，默认 200，最大 500'},
            },
            required: ['sql'],
            additionalProperties: false,
        },
    },
    show: {
        name: 'show_comics',
        label: '显示卡片',
        description: '把指定作品显示到右侧卡片区（按 JM 编码，最多 20 个）。这是决定「右侧看到什么」的唯一开关：'
            + '推荐几本就传几个编码，一次传齐；不调用它右侧就不会出新卡片。编码必须来自本地库或检索结果。',
        parameters: {
            type: 'object',
            properties: {
                ids: {type: 'array', items: {type: 'number'}, description: '要展示的 JM 编码，1~20 个'},
            },
            required: ['ids'],
            additionalProperties: false,
        },
    },
    download: {
        name: 'download_comic',
        label: '加入下载队列',
        description: '把作品加入下载队列（等价于界面上的下载按钮）。ids 为 JM 编码，最多 8 个；已在队列或已可读的会跳过。会真的开始下载，调用前确认用户要下这几本。',
        parameters: {
            type: 'object',
            properties: {
                ids: {type: 'array', items: {type: 'number'}, description: 'JM 编码，最多 8 个'},
            },
            required: ['ids'],
            additionalProperties: false,
        },
    },
    favorite: {
        name: 'favorite_comic',
        label: '收藏 / 取消收藏',
        description: '收藏或取消收藏作品（写入本地收藏列表）。value=true 收藏，false 取消收藏。',
        parameters: {
            type: 'object',
            properties: {
                ids: {type: 'array', items: {type: 'number'}, description: 'JM 编码，最多 8 个'},
                value: {type: 'boolean', description: 'true 收藏，false 取消收藏，默认 true'},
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
    scrape: {
        name: 'scrape_description',
        label: '第三方简介匹配',
        description: '对指定的本地作品运行第三方简介源匹配（与详情页「立即刮削」同一套逻辑）：'
            + '按启用源顺序站内搜索或按品番直取，匹配成功后把简介写入该作品的简介库（comic_description）。'
            + '会真实联网，每本可能耗时数十秒。返回每个源的状态（success/empty/error）与写入结果。'
            + '这是补全简介的唯一工具，不返回作品列表；想先确认目标先用 search_local。',
        parameters: {
            type: 'object',
            properties: {
                ids: {type: 'array', items: {type: 'number'}, description: '要匹配简介的 JM 编码，1~3 个（每本都要联网，别一次传太多）'},
            },
            required: ['ids'],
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
            scrape: c.aiToolScrape !== false,
            action: c.aiToolAction !== false,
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
    if (cfg.tools.local) out.push(toOpenAi(TOOL_DEFS.show));
    if (cfg.tools.local) out.push(toOpenAi(TOOL_DEFS.db));
    if (cfg.tools.comic) out.push(toOpenAi(TOOL_DEFS.comic));
    if (cfg.tools.online) out.push(toOpenAi(TOOL_DEFS.online));
    if (cfg.tools.scrape) out.push(toOpenAi(TOOL_DEFS.scrape));
    if (cfg.tools.action) out.push(toOpenAi(TOOL_DEFS.download));
    if (cfg.tools.action) out.push(toOpenAi(TOOL_DEFS.favorite));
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
    if (cfg.tools.local) out.push({name: TOOL_DEFS.show.name, description: TOOL_DEFS.show.description, input_schema: TOOL_DEFS.show.parameters});
    if (cfg.tools.local) out.push({name: TOOL_DEFS.db.name, description: TOOL_DEFS.db.description, input_schema: TOOL_DEFS.db.parameters});
    if (cfg.tools.comic) out.push({name: TOOL_DEFS.comic.name, description: TOOL_DEFS.comic.description, input_schema: TOOL_DEFS.comic.parameters});
    if (cfg.tools.online) out.push({name: TOOL_DEFS.online.name, description: TOOL_DEFS.online.description, input_schema: TOOL_DEFS.online.parameters});
    if (cfg.tools.scrape) out.push({name: TOOL_DEFS.scrape.name, description: TOOL_DEFS.scrape.description, input_schema: TOOL_DEFS.scrape.parameters});
    if (cfg.tools.action) out.push({name: TOOL_DEFS.download.name, description: TOOL_DEFS.download.description, input_schema: TOOL_DEFS.download.parameters});
    if (cfg.tools.action) out.push({name: TOOL_DEFS.favorite.name, description: TOOL_DEFS.favorite.description, input_schema: TOOL_DEFS.favorite.parameters});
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
    const signal = init.signal ? AbortSignal.any([ac.signal, init.signal]) : ac.signal;
    try {
        const r = await fetch(url, {...init, signal});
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
    const signal = init.signal ? AbortSignal.any([ac.signal, init.signal]) : ac.signal;
    try {
        const r = await fetch(url, {...init, signal});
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
    await requestStream(chatUrlOf(cfg), {method: 'POST', headers: headersOf(cfg), body: JSON.stringify(body), signal: cfg.signal}, cfg.timeout, (j) => {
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
    const j = await requestJson(chatUrlOf(cfg), {method: 'POST', headers: headersOf(cfg), body: JSON.stringify(body), signal: cfg.signal}, cfg.timeout);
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
    const j = await requestJson(messagesUrlOf(cfg), {method: 'POST', headers: h, body: JSON.stringify(body), signal: cfg.signal}, cfg.timeout);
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
        description: cleanDesc(j.description, j.name),
        inStore: true,
        canRead: isNotEmptySync(path.join(comicDir, `${id}.zip`)),
    };
}

/** 简介清洗：空、'0'、与标题重复都视为「没有简介」，避免模型把标题当剧情 */
function cleanDesc(desc, name) {
    const d = String(desc ?? '').replace(/\s+/g, ' ').trim();
    const n = String(name ?? '').replace(/\s+/g, ' ').trim();
    if (!d || d === '0' || d === n) return '';
    return d.slice(0, 160);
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
        desc: c.description || '',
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
            page: Math.min(200, Math.max(1, Math.floor(Number(args.page) || 1))),
            pageSize: Math.min(20, Math.max(1, Math.floor(Number(args.limit) || cfg.maxResults))),
        };
        const {total, rows} = await store.comicMeta.page(qo);
        const comics = rows.map((row) => rowToComic(row, ctx));
        return {
            count: Number(total) || 0,
            comics,
            payload: {total: Number(total) || 0, page: qo.page, returned: comics.length, items: comics.map(slimForModel)},
        };
    }

    if (name === TOOL_DEFS.db.name) {
        if (!cfg.tools.local) throw new Error('自由查库工具已在设置里关闭');
        const sql = String(args.sql || '').trim();
        if (!sql) throw new Error('sql 不能为空');
        const {rows, returned, truncated} = await store.comicMeta.rawQuery(sql, args.maxRows);
        const items = rows.map((r) => {
            const o = {};
            for (const [k, v] of Object.entries(r)) o[k] = typeof v === 'bigint' ? Number(v) : v;
            return o;
        });
        // 行里带 id 的，补成完整作品，前端才能出卡片
        const comics = [];
        for (const row of rows.slice(0, 60)) {
            const id = Math.floor(Number(row.id));
            if (!Number.isFinite(id) || id <= 0) continue;
            const full = await store.comicMeta.get(id);
            if (full) comics.push(rowToComic(full, ctx));
        }
        return {
            count: returned,
            comics,
            payload: {rows: items, returned, truncated, hint: truncated ? '结果被截断，可加 WHERE 或减小 LIMIT 再查' : ''},
        };
    }

    if (name === TOOL_DEFS.show.name) {
        const ids = (Array.isArray(args.ids) ? args.ids : [])
            .map((n) => Math.floor(Number(n)))
            .filter((n) => Number.isFinite(n) && n > 0)
            .slice(0, 20);
        if (!ids.length) throw new Error('ids 不能为空');
        const comics = [];
        const missing = [];
        for (const id of ids) {
            const row = await store.comicMeta.get(id);
            if (!row) { missing.push(id); continue; }
            comics.push(rowToComic(row, ctx));
        }
        if (comics.length && typeof ctx.resolveLocalState === 'function') await ctx.resolveLocalState(comics);
        return {
            count: comics.length,
            comics,
            payload: {
                shown: comics.length,
                missing,
                hint: missing.length ? `${missing.join('、')} 本地库里没有，别在回答里提它们` : '',
            },
        };
    }

    if (name === TOOL_DEFS.download.name) {
        if (!cfg.tools.action) throw new Error('动作类工具已在设置里关闭');
        const ids = (Array.isArray(args.ids) ? args.ids : [])
            .map((n) => Math.floor(Number(n)))
            .filter((n) => Number.isFinite(n) && n > 0)
            .slice(0, 8);
        if (!ids.length) throw new Error('ids 不能为空');
        if (!ctx.taskManager) throw new Error('下载队列不可用');
        const results = [];
        for (const id of ids) {
            const row = await store.comicMeta.get(id);
            if (!row) { results.push({id, ok: false, message: '本地库里没有这本，先 fetch-meta 或去主站搜'}); continue; }
            if (isNotEmptySync(path.join(comicDir, `${id}.zip`))) { results.push({id, ok: true, skipped: 'already', message: '已经下载过了'}); continue; }
            const comic = rowToComic(row, ctx);
            const labels = [comic.name, ...(comic.tags || [])].filter(Boolean);
            try {
                const r = await ctx.taskManager.addTask(id, labels, {
                    displayTitle: comic.name,
                    episodeNumber: id,
                    withMeta: true,
                });
                results.push({id, ok: !!(r && r.ok !== false), message: String(r?.message || '已加入下载队列')});
            } catch (e) {
                results.push({id, ok: false, message: String(e.message || e)});
            }
        }
        const queued = results.filter((r) => r.ok && !r.skipped).length;
        return {
            count: queued,
            comics: [],
            payload: {queued, results, hint: '下载在后台进行，界面「下载任务」里能看到进度'},
        };
    }

    if (name === TOOL_DEFS.favorite.name) {
        if (!cfg.tools.action) throw new Error('动作类工具已在设置里关闭');
        const ids = (Array.isArray(args.ids) ? args.ids : [])
            .map((n) => Math.floor(Number(n)))
            .filter((n) => Number.isFinite(n) && n > 0)
            .slice(0, 8);
        if (!ids.length) throw new Error('ids 不能为空');
        const value = args.value !== false;
        const results = [];
        for (const id of ids) {
            try {
                if (value) await store.comicStar.addStar(id);
                else await store.comicStar.removeStar(id);
                results.push({id, ok: true, starred: value});
            } catch (e) {
                results.push({id, ok: false, message: String(e.message || e)});
            }
        }
        return {count: results.filter((r) => r.ok).length, comics: [], payload: {results}};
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
                desc: comic.description || '',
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

    if (name === TOOL_DEFS.scrape.name) {
        if (!cfg.tools.scrape) throw new Error('第三方简介匹配工具已在设置里关闭');
        if (!ctx.descriptionScraper) throw new Error('简介刮削服务不可用');
        const ids = (Array.isArray(args.ids) ? args.ids : [])
            .map((n) => Math.floor(Number(n)))
            .filter((n) => Number.isFinite(n) && n > 0)
            .slice(0, 3);
        if (!ids.length) throw new Error('ids 不能为空');
        const results = [];
        for (const id of ids) {
            const row = await store.comicMeta.get(id);
            if (!row) { results.push({id, ok: false, message: '本地库里没有这本，先 search_online 或 fetch-meta'}); continue; }
            try {
                const logs = await ctx.descriptionScraper.runForComic(rowToComic(row, ctx), {});
                const saved = await store.comicDescription.list(id).catch(() => []);
                const stored = saved.filter((d) => String(d.content || '').trim());
                results.push({
                    id,
                    ok: true,
                    name: row.name,
                    matched: logs.filter((l) => l.status === 'success').length,
                    storedSources: stored.map((d) => ({source: d.source_name || d.source, chars: String(d.content).length, lang: d.lang || ''})),
                    sources: logs.map((l) => ({source: l.source_name || l.source, status: l.status, message: l.message})),
                });
            } catch (e) {
                results.push({id, ok: false, message: String(e.message || e)});
            }
        }
        const done = results.filter((r) => r.ok).length;
        return {
            count: done,
            comics: [],
            payload: {
                done,
                results,
                hint: done
                    ? '简介已写入 comic_description；部分源为空/出错属正常，可在回答里说明哪些源找到了。'
                    : '所有目标都没跑成功，检查简介源配置或网络。',
            },
        };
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
    if (name === TOOL_DEFS.download.name) return `JM${(args.ids || []).join(' / JM')}`;
    if (name === TOOL_DEFS.favorite.name) return `${args.value === false ? '取消收藏' : '收藏'} JM${(args.ids || []).join(' / JM')}`;
    if (name === TOOL_DEFS.db.name) return String(args.sql || '').slice(0, 60);
    if (name === TOOL_DEFS.online.name) return `主站搜「${args.keyword || ''}」`;
    if (name === TOOL_DEFS.scrape.name) return `匹配简介 JM${(args.ids || []).join(' / JM')}`;
    return '';
}

function stepLabel(name) {
    return Object.values(TOOL_DEFS).find((d) => d.name === name)?.label || name;
}

function buildSystemPrompt(cfg, size) {
    // 自定义提示词只决定「人设/语气」，操作规则始终追加，否则数量上限和工具用法会失效
    const base = cfg.prompt ? `${cfg.prompt}\n\n${OPERATING_RULES}` : DEFAULT_PROMPT;
    return base
        .replace(/\{\{max_results\}\}/g, String(cfg.maxResults))
        .replace(/\{\{max_steps\}\}/g, String(cfg.maxSteps))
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

/** 答案清洗：模型常无视「纯文本」要求，输出去掉 Markdown 痕迹，避免界面出现 ** 和表格竖线 */
function sanitizeAnswer(text) {
    let t = String(text || '');
    // 表格分隔行整行删掉
    t = t.split('\n').filter((line) => !/^\s*\|?\s*[-: ]+\|/.test(line) || !line.includes('|')).join('\n');
    // 表格行：去掉首尾竖线，内部竖线换成「·」，保持可读
    t = t.split('\n').map((line) => {
        if (!line.includes('|')) return line;
        return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((s) => s.trim()).join(' · ');
    }).join('\n');
    // 加粗 / 斜体 / 行首井号
    t = t.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1')
        .replace(/^\s{0,3}#{1,6}\s+/gm, '')
        .replace(/`([^`]+)`/g, '$1');
    return t.trim();
}

/**
 * 让右侧卡片跟最终答案对齐：只保留答案里真正点名过的作品。
 * 认《书名》、认 JM12345、也认表格里的裸编码；命中不到再退回整批检索结果。
 */
function alignComicsToAnswer(answer, comics) {
    const text = String(answer || '');
    const names = [...text.matchAll(/《([^》]{2,})》/g)].map((m) => m[1].trim());
    const ids = [
        ...[...text.matchAll(/\bJM(\d{3,})\b/gi)].map((m) => Number(m[1])),
        ...[...text.matchAll(/\b(\d{5,7})\b/g)].map((m) => Number(m[1])),
    ];
    const norm = (s) => String(s || '').toLowerCase()
        .replace(/[\s\-_·・:：,，。.、!！?？"'“”‘’【】[\]（）()<>《》]/g, '');
    const out = [];
    const seen = new Set();
    const push = (c) => {
        const id = Number(c.id);
        if (seen.has(id)) return;
        seen.add(id);
        out.push(c);
    };
    for (const c of comics) if (ids.includes(Number(c.id))) push(c);
    for (const nm of names) {
        const target = norm(nm);
        if (target.length < 2) continue;
        const hit = comics.find((c) => {
            const cn = norm(c.name);
            if (!cn) return false;
            return cn === target || cn.includes(target) || (target.length >= 6 && target.includes(cn));
        });
        if (hit) push(hit);
    }
    return out;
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
async function runChat({cfg, history, ctx, onStep, onReason, onText, onCards, signal}) {
    const started = Date.now();
    const steps = [];
    const collected = [];
    // 模型通过 show_comics 明确点名要展示的作品，优先级最高（最后一次调用为准）
    let presented = [];
    let answer = '';
    if (signal) cfg.signal = signal;
    const aborted = () => !!(cfg.signal && cfg.signal.aborted);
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
        for (let i = 0; i < cfg.maxSteps && !finished && !aborted() && Date.now() < deadline; i++) {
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
                        if (out.comics) {
                            collected.push(...out.comics);
                            if (use.name === TOOL_DEFS.show.name) {
                                presented = out.comics;
                                try { onCards && onCards(out.comics); } catch { /* 推送失败不影响主流程 */ }
                            }
                        }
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
        for (let i = 0; i < cfg.maxSteps && !finished && !aborted() && Date.now() < deadline; i++) {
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
                        if (out.comics) {
                            collected.push(...out.comics);
                            if (name === TOOL_DEFS.show.name) {
                                presented = out.comics;
                                try { onCards && onCards(out.comics); } catch { /* 推送失败不影响主流程 */ }
                            }
                        }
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
        if (!answer && !aborted() && (collected.length || steps.length)) {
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

    if (!answer) answer = aborted() ? '已停止。' : '模型这轮没有给出结论，换个说法再问一次会更稳。';
    answer = sanitizeAnswer(answer);
    const aligned = alignComicsToAnswer(answer, collected);
    // 优先级：模型显式点名的（show_comics）> 答案里提到的 > 检索到的整批
    const finalComics = presented.length ? presented : (aligned.length ? aligned : collected);
    return {
        answer,
        steps,
        comics: dedupeComics(finalComics, 20),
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
        // 前端点「停止」会断开连接：这里同步中断上游模型请求，别让它继续烧额度
        const abort = new AbortController();
        // 注意监听 res 而不是 req：req 的 close 在请求体读完就会触发，会把后续推送全吞掉
        res.on('close', () => { closed = true; clearInterval(heartbeat); abort.abort(); });

        write({type: 'start', model: cfg.model, at: started});
        try {
            const out = await runChat({
                cfg, history, ctx, signal: abort.signal,
                onStep: (step) => write({type: 'step', step}),
                onReason: (text) => write({type: 'reason', text: text.slice(0, 2000)}),
                onText: (text) => write({type: 'text', text: text.slice(0, 2000)}),
                onCards: (comics) => write({type: 'cards', comics: comics.slice(0, 20)}),
            });
            write({type: 'done', ok: true, ...out});
        } catch (e) {
            if (!abort.signal.aborted) {
                write({type: 'error', ok: false, message: String(e.message || e), elapsedMs: Date.now() - started});
            }
        } finally {
            clearInterval(heartbeat);
            closed = true;
            try { res.end(); } catch { /* 连接已断开 */ }
        }
    });
};

module.exports._test = {readAiConfig, buildSystemPrompt, normalizeHistory, dedupeComics, execTool, missingOf, TOOL_DEFS, openAiTools, anthropicTools};
