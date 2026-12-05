'use strict'

/**
 * 配置项唯一来源（Single Source of Truth）
 *
 * 桌面端首启引导、Web 设置页、CLI config 命令都从这里渲染，
 * 服务端的 /api/config 读写也以此白名单校验，避免三处各写一套字段。
 *
 * 字段说明：
 *   key            配置键名（写入 config.json）
 *   label          UI 显示名
 *   type           string | password | number | boolean | string[] | dir | file
 *   group          basic | network | advanced（UI 分组）
 *   default        默认值（可为函数，运行时求值）
 *   hidden         true = 不参与 UI 渲染（内部字段）
 *   requiresRestart true = 修改后需要重启应用生效
 *   placeholder    输入框占位符
 *   min/max        number 类型范围
 *   ui             前端特殊渲染方式（api-hosts = 域名单选列表；none = 只参与读写、不渲染）
 *   hosts          true = 值按域名归一化（补协议、去尾部斜杠）
 */
const FIELDS = [
    // ── 基本设置 ───────────────────────────────────────────────
    {
        key: 'username',
        label: '用户名',
        type: 'string',
        group: 'basic',
        default: '',
        placeholder: '输入 JM 账号',
    },
    {
        key: 'password',
        label: '密码',
        type: 'password',
        group: 'basic',
        default: '',
        placeholder: '输入 JM 密码',
    },
    {
        key: 'dataDir',
        label: '数据目录',
        type: 'dir',
        group: 'basic',
        default: null, // 由 config.js 注入 appDataDir()/data
        requiresRestart: true,
        placeholder: '如 D:\\JM_Data',
    },
    {
        key: 'port',
        label: '端口',
        type: 'number',
        group: 'basic',
        default: 47310,
        requiresRestart: true,
        min: 1024,
        max: 65535,
    },
    {
        key: 'listenHost',
        label: '监听地址',
        type: 'string',
        group: 'network',
        default: '127.0.0.1',
        requiresRestart: true,
        placeholder: '127.0.0.1（默认，仅本机）或 0.0.0.0（允许局域网访问）',
    },
    {
        key: 'comicViewer',
        label: '漫画阅读器',
        type: 'file',
        group: 'basic',
        default: 'linux' === process.platform ? '' : 'C:\\Program Files\\ComicRack\\ComicRack.exe',
        placeholder: 'C:\\Program Files\\...',    },

    // ── 网络设置 ───────────────────────────────────────────────
    {
        key: 'host',
        label: 'JM 主站',
        type: 'string',
        group: 'network',
        default: 'https://18comic.vip',
    },
    {
        // 候选域名列表：前端渲染成单选列表，每行带「测试」按钮，可追加新域名
        key: 'apiHosts',
        label: 'API 域名',
        type: 'string[]',
        group: 'network',
        ui: 'api-hosts',
        hosts: true,
        default: [
            'https://www.cdnbtd.cc',
            'https://www.cdnutc.cc',
            'https://www.cdngwc.net',
            'https://www.cdngwc.club',
            'https://www.cdnutc.me',
        ],
        // 旧版本默认值：值完全等于这些集合时，视为用户从未改过，迁移到新默认值
        legacyDefaults: [
            ['https://www.cdnhjk.cc/'],
            ['https://www.cdnhjk.cc'],
            [
                'https://www.cdnhjk.net',
                'https://www.cdngwc.cc',
                'https://www.cdngwc.net',
                'https://www.cdngwc.club',
            ],
        ],
        placeholder: '输入 API 域名',
    },
    {
        // 实际生效的那一个域名，由 apiHosts 列表单选产生，不在表单里单独渲染
        key: 'apiHost',
        label: '当前 API 域名',
        type: 'string',
        group: 'network',
        ui: 'none',
        hosts: true,
        default: '',
    },
    {
        key: 'timeout',
        label: '请求超时（ms）',
        type: 'number',
        group: 'network',
        default: 86400000,
        min: 1000,
    },
    {
        key: 'proxy',
        label: '代理地址',
        type: 'string',
        group: 'network',
        default: null,
        placeholder: 'socks5://127.0.0.1:10808 或 http://127.0.0.1:10809',
    },

    // ── 高级设置 ───────────────────────────────────────────────
    {
        key: 'debug',
        label: '启用调试日志',
        type: 'boolean',
        group: 'advanced',
        default: false,
        requiresRestart: true,
    },
    {
        key: 'toast',
        label: '下载完成后弹出系统通知',
        type: 'boolean',
        group: 'advanced',
        default: false,
    },

    // ── 下载设置 ───────────────────────────────────────────────
    {
        key: 'maxConcurrentDownloads',
        label: '同时下载数',
        type: 'number',
        group: 'download',
        default: 5,
        min: 1,
        max: 20,
        placeholder: '同时进行的下载任务数',
    },
    {
        key: 'maxRetries',
        label: '失败自动重试次数',
        type: 'number',
        group: 'download',
        default: 3,
        min: 0,
        max: 10,
        placeholder: '任务失败后的自动重试次数（0 = 不重试）',
    },
    {
        key: 'retryBackoffMs',
        label: '重试初始间隔（毫秒）',
        type: 'number',
        group: 'download',
        default: 3000,
        min: 500,
        placeholder: '指数退避的初始间隔，每次翻倍',
    },
    {
        key: 'rateLimitKBps',
        label: '单任务限速（KB/s）',
        type: 'number',
        group: 'download',
        default: 0,
        min: 0,
        placeholder: '0 表示不限速',
    },

    // ── AI 找本 ───────────────────────────────────────────────
    {
        key: 'aiProtocol',
        label: 'API 协议',
        type: 'select',
        group: 'ai',
        default: 'openai',
        options: [
            {label: 'OpenAI 兼容（/chat/completions）', value: 'openai'},
            {label: 'Anthropic Messages（/messages）', value: 'anthropic'},
        ],
        hint: '绝大多数中转 / 本地服务都用 OpenAI 兼容',
    },
    {
        key: 'aiModel',
        label: '模型 ID',
        type: 'string',
        group: 'ai',
        default: '',
        placeholder: '如 deepseek-flash',
        hint: '填服务端实际支持的模型名',
    },
    {
        key: 'aiBaseUrl',
        label: 'API 地址',
        type: 'string',
        group: 'ai',
        default: '',
        placeholder: 'http://127.0.0.1:8787/v1',
        hint: '填到 /v1 为止，程序自动拼 /chat/completions',
    },
    {
        key: 'aiApiKey',
        label: 'API 密钥',
        type: 'password',
        group: 'ai',
        default: '',
        placeholder: '本地服务可留空',
        hint: '加密保存在本机 config.json，留空表示不修改',
    },
    {
        key: 'aiTemperature',
        label: '温度',
        type: 'number',
        group: 'ai',
        default: 0.3,
        min: 0,
        max: 2,
        hint: '找本建议 0.2 ~ 0.4，越低越稳定',
    },
    {
        key: 'aiMaxResults',
        label: '单次最多返回',
        type: 'number',
        group: 'ai',
        default: 8,
        min: 1,
        max: 20,
        hint: '给模型的上限，也是卡片最多显示的数量',
    },
    {
        key: 'aiMaxSteps',
        label: '最大工具调用轮次',
        type: 'number',
        group: 'ai',
        default: 6,
        min: 1,
        max: 12,
        hint: '防止模型在库里反复检索不收敛；翻页浏览全库时 6 轮左右比较合适',
    },
    {
        key: 'aiTimeout',
        label: '请求超时（ms）',
        type: 'number',
        group: 'ai',
        default: 60000,
        min: 5000,
        max: 300000,
    },
    {
        key: 'aiToolLocal',
        label: '检索本地库',
        type: 'boolean',
        group: 'ai',
        default: true,
        hint: '标题 / 作者 / 标签关键词检索',
    },
    {
        key: 'aiToolComic',
        label: '读取章节与下载状态',
        type: 'boolean',
        group: 'ai',
        default: true,
        hint: '确认能不能直接读、有几章已下载',
    },
    {
        key: 'aiToolOnline',
        label: '在线搜索主站',
        type: 'boolean',
        group: 'ai',
        default: true,
        hint: '本地没有时再联网，受网络与登录状态影响',
    },
    {
        key: 'aiToolScrape',
        label: '第三方简介匹配',
        type: 'boolean',
        group: 'ai',
        default: true,
        hint: '允许 AI 对指定作品运行刮削源、把匹配到的简介写入库里（真实联网，每本数十秒）',
    },
    {
        key: 'aiPrompt',
        label: '提示词',
        type: 'text',
        group: 'ai',
        default: '',
        placeholder: '留空使用内置提示词',
        hint: '支持 {{max_results}}、{{library_size}}、{{today}} 占位符',
    },

    // ── 内部字段（不参与 UI）────────────────────────────────────
    {
        // 刮削源配置：{ [sourceId]: {enabled, token, proxy} }
        // 由「刮削源」面板单独渲染（支持未来接入需要 token 的特殊站点），不进通用表单
        key: 'scraperSources',
        label: '刮削源配置',
        type: 'object',
        group: 'internal',
        default: {},
        hidden: true,
    },
    {
        // 刮削简介共享目录：导出/导入 JSONL 时使用；留空 = <dataDir>/scrape-share
        // 由「刮削源」面板里的共享简介块单独读写
        key: 'scrapeShareDir',
        label: '刮削共享目录',
        type: 'dir',
        group: 'internal',
        default: '',
        hidden: true,
    },
    {
        // 自动化任务配置：目前只有「作品简介刮削」，由自动化任务面板单独读写
        key: 'automationTask',
        label: '自动化任务配置',
        type: 'object',
        group: 'internal',
        default: () => ({
            enabled: false,
            sortBy: 'create_time',
            direction: 'asc',
            batchSize: 1,
            cooldownMinutes: 30,
            intervalSeconds: 20,
            idleCheckSeconds: 300,
        }),
        hidden: true,
    },
    {
        // 作品入库任务配置：块存在数据库表里，这里只存开关与节奏
        key: 'ingestTask',
        label: '作品入库任务配置',
        type: 'object',
        group: 'internal',
        default: () => ({
            enabled: false,
            intervalSeconds: 20,
            idleCheckSeconds: 300,
        }),
        hidden: true,
    },
    { key: 'token', label: '登录 Token', type: 'string', group: 'internal', default: '', hidden: true },
    { key: 'cookie', label: '登录 Cookie', type: 'string', group: 'internal', default: '', hidden: true },
    { key: 'memberInfo', label: '会员信息', type: 'object', group: 'internal', default: null, hidden: true },
    { key: 'harmony', label: '和谐模式', type: 'boolean', group: 'internal', default: false, hidden: true },
    { key: 'harmonyThreshold', label: '和谐阈值', type: 'number', group: 'internal', default: 50, hidden: true },
    { key: 'harmonyUseCover', label: '和谐使用封面图', type: 'boolean', group: 'internal', default: false, hidden: true },
    { key: 'setupCompleted', label: '已完成首启引导', type: 'boolean', group: 'internal', default: false, hidden: true },
];

/** 按 key 索引 */
const FIELD_MAP = Object.freeze(
    FIELDS.reduce((acc, f) => { acc[f.key] = f; return acc }, {})
);

/** 参与 UI 渲染的字段 */
function visibleFields() {
    return FIELDS.filter((f) => !f.hidden)
}

/** 按 group 分组的可见字段 */
function fieldsByGroup() {
    const out = { basic: [], network: [], advanced: [], download: [], ai: [] }
    for (const f of visibleFields()) {
        if (out[f.group]) out[f.group].push(f)
    }
    return out
}

/** 生成默认配置对象 */
function buildDefaults(dataDirFallback) {
    const out = {}
    for (const f of FIELDS) {
        let v = typeof f.default === 'function' ? f.default() : f.default
        if (f.key === 'dataDir' && v == null) v = dataDirFallback
        // 深拷贝数组，避免多处共享同一引用
        out[f.key] = Array.isArray(v) ? [...v] : v
    }
    return out
}

/**
 * 域名归一化：补 https:// 前缀，去掉尾部斜杠与首尾空白
 * @param {*} v
 * @return {string}
 */
function normalizeHost(v) {
    let s = String(v ?? '').trim();
    if (!s) return '';
    if (!/^http(s)?:\/\//i.test(s)) s = `https://${s}`;
    return s.replace(/\/+$/, '')
}

/**
 * 按 schema 校验并转换单个值。
 * @returns {{ok: true, value: *} | {ok: false, message: string}}
 */
function coerceValue(field, raw) {
    if (!field) return { ok: false, message: '未知配置项' }
    switch (field.type) {
        case 'boolean':
            return { ok: true, value: !!raw }
        case 'number': {
            const n = Number(raw)
            if (!Number.isFinite(n)) return { ok: false, message: `${field.label} 必须是数字` }
            if (field.min != null && n < field.min) return { ok: false, message: `${field.label} 不能小于 ${field.min}` }
            if (field.max != null && n > field.max) return { ok: false, message: `${field.label} 不能大于 ${field.max}` }
            return { ok: true, value: n }
        }
        case 'string[]': {
            const arr = Array.isArray(raw)
                ? raw
                : String(raw ?? '').split(/[\n,]/)
            let cleaned = arr.map((s) => String(s).trim()).filter(Boolean)
            if (field.hosts) cleaned = cleaned.map(normalizeHost).filter(Boolean)
            return { ok: true, value: cleaned }
        }
        case 'object':
            return { ok: true, value: raw ?? null }
        case 'select': {
            const s = String(raw ?? '').trim()
            if (field.options && !field.options.some((o) => o.value === s)) {
                return {ok: false, message: `${field.label} 取值无效`}
            }
            return {ok: true, value: s}
        }
        case 'password':
        case 'dir':
        case 'file':
        case 'text':
        case 'string':
        default: {
            let s = raw == null ? '' : String(raw)
            if (field.hosts) s = normalizeHost(s)
            return { ok: true, value: s }
        }
    }
}

module.exports = {
    FIELDS,
    FIELD_MAP,
    visibleFields,
    fieldsByGroup,
    buildDefaults,
    coerceValue,
    normalizeHost,
}
