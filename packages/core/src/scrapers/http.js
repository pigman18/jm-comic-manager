'use strict';

/**
 * 抓取用 HTTP 客户端。
 * 独立于 JM 主站爬虫，不复用 crawler 的登录/域名探测逻辑：
 * 这些刮削源都是公开页面，只需要 UA、超时、重试和按源限速。
 */

const axios = require('axios');

const DEFAULT_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 解析代理：
 * 1. 显式传入（探针 --proxy）
 * 2. 应用设置里的 proxy（setRuntimeProxy，单本刮削开始时写入）
 * 3. 环境变量 HTTP(S)_PROXY
 * 4. Windows 系统代理（WinINET 注册表）
 * 返回带协议的地址或空串。日本站（livedoor 等）在国内直连会被 reset，必须走代理。
 */
let cachedSystemProxy;
function resolveSystemProxy() {
    if (cachedSystemProxy !== undefined) return cachedSystemProxy;
    cachedSystemProxy = '';
    if (process.platform !== 'win32') return cachedSystemProxy;
    try {
        const {execSync} = require('node:child_process');
        // 先看 ProxyEnable：注册表里的 ProxyServer 常常是残留值，开关关了就不能再用它
        const enabledOut = execSync(
            'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyEnable',
            {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000}
        );
        const enabled = (enabledOut.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-f]+)/i) || [])[1];
        if (!enabled || parseInt(enabled, 16) === 0) return cachedSystemProxy;
        const out = execSync(
            'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyServer',
            {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000}
        );
        const match = out.match(/ProxyServer\s+REG_SZ\s+(\S+)/);
        if (match) {
            // 可能是 "http=127.0.0.1:10809;https=..." 这种分协议写法
            const parts = match[1].split(';');
            const httpPart = parts.find((p) => /^https?=/.test(p)) || parts[0];
            cachedSystemProxy = httpPart.includes('=') ? httpPart.split('=')[1] : httpPart;
        }
    } catch {
        cachedSystemProxy = '';
    }
    return cachedSystemProxy;
}

/** 单本刮削开始时写入应用设置里的代理；空串表示继续看环境变量和系统代理 */
let runtimeProxy = '';
function setRuntimeProxy(value) {
    runtimeProxy = value == null ? '' : String(value).trim();
}

/** 统一成带协议的代理地址。系统代理注册表只有 host:port，按 http 代理处理 */
function normalizeProxy(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (/^(https?|socks5h?):\/\//i.test(raw)) return raw;
    return `http://${raw.replace(/^\/\//, '')}`;
}

function resolveProxy(explicit) {
    if (explicit === false || explicit === 'direct') return '';
    if (typeof explicit === 'string' && explicit.trim()) return normalizeProxy(explicit);
    if (runtimeProxy) return normalizeProxy(runtimeProxy);
    const env = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
    if (env && env.trim()) return normalizeProxy(env);
    return normalizeProxy(resolveSystemProxy());
}

function createProxyAgent(proxyUrl) {
    if (!proxyUrl) return undefined;
    if (/^socks/i.test(proxyUrl)) {
        const {SocksProxyAgent} = require('socks-proxy-agent');
        return new SocksProxyAgent(proxyUrl);
    }
    const {HttpsProxyAgent} = require('https-proxy-agent');
    return new HttpsProxyAgent(proxyUrl);
}

/**
 * 应用和系统代理都没开、直连又被重置时，改走本机已经开着的代理。
 * 只认回环地址。探测结果缓存，避免每个请求都再连一次端口。
 */
let cachedLocalProxy;
function probePort(port) {
    const net = require('node:net');
    return new Promise((resolve) => {
        const socket = net.connect({host: '127.0.0.1', port});
        const done = (open) => {
            socket.removeAllListeners();
            socket.destroy();
            resolve(open);
        };
        socket.setTimeout(200);
        socket.once('connect', () => done(true));
        socket.once('timeout', () => done(false));
        socket.once('error', () => done(false));
    });
}

async function detectLocalProxy() {
    if (cachedLocalProxy !== undefined) return cachedLocalProxy;
    cachedLocalProxy = '';
    if (await probePort(10809)) cachedLocalProxy = 'http://127.0.0.1:10809';
    else if (await probePort(10808)) cachedLocalProxy = 'socks5://127.0.0.1:10808';
    return cachedLocalProxy;
}

function isResetError(error) {
    const code = String(error?.code || error?.cause?.code || '');
    // ENOTFOUND 和重置一样，国内直连日本站时会出现。改走本机代理再试一次。
    return code === 'ECONNRESET' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'ENOTFOUND';
}

/**
 * 解码响应体：这些老博客大量使用 EUC-JP / Shift_JIS，
 * 统一按 <meta charset> 或 Content-Type 选 TextDecoder，避免日文变乱码。
 */
function decodeBody(buffer, contentType) {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
    const head = buf.subarray(0, 4096).toString('latin1');
    const charset =
        (/charset=["']?\s*([\w-]+)/i.exec(contentType || '') || [])[1] ||
        (/<meta[^>]+charset=["']?\s*([\w-]+)/i.exec(head) || [])[1] ||
        '';
    const label = String(charset || '').toLowerCase().replace('shift-jis', 'shift_jis');
    if (!label || label === 'utf-8' || label === 'utf8') {
        return buf.toString('utf8');
    }
    try {
        return new TextDecoder(label, {fatal: false}).decode(buf);
    } catch {
        return buf.toString('utf8');
    }
}

/**
 * 按源限速的取页器：concurrency 个 worker，每个 worker 两次请求间隔 delayMs。
 * 不引 p-queue（v9 是 ESM，打包链路里没必要再添变量）。
 */
function createFetcher({concurrency = 2, delayMs = 300, timeout = 30000, retries = 2, proxy} = {}) {
    let active = 0;
    const waiting = [];

    async function acquire() {
        if (active < concurrency) {
            active++;
            return;
        }
        await new Promise((resolve) => waiting.push(resolve));
        active++;
    }

    function release() {
        active--;
        const next = waiting.shift();
        if (next) next();
    }

    let cachedProxy = '';
    let cachedAgent;

    return async function fetchText(url, opts = {}) {
        await acquire();
        try {
            let lastError = null;
            const explicit = opts.proxy !== undefined ? opts.proxy : proxy;
            let proxyUrl = resolveProxy(explicit);
            let usedLocalFallback = false;

            const requestOnce = async (currentProxy) => {
                let proxyAgent;
                if (currentProxy) {
                    if (cachedProxy !== currentProxy || !cachedAgent) {
                        cachedProxy = currentProxy;
                        cachedAgent = createProxyAgent(currentProxy);
                    }
                    proxyAgent = cachedAgent;
                }
                return axios.get(url, {
                    timeout,
                    // 关掉 axios 自带的环境变量代理，只走上面解析出的那一个
                    proxy: false,
                    httpsAgent: proxyAgent,
                    httpAgent: proxyAgent || opts.httpAgent,
                    // 有些日本站（livedoor）对 IPv6 / 压缩协商不友好，允许调用方强制 IPv4 或关压缩
                    family: opts.family,
                    decompress: opts.decompress !== false,
                    maxRedirects: 3,
                    responseType: 'arraybuffer',
                    transitional: {silentJSONParsing: true},
                    headers: {
                        'User-Agent': opts.userAgent || DEFAULT_UA,
                        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                        'Accept-Language': 'ja,en;q=0.8,zh-CN;q=0.6',
                        ...(opts.headers || {}),
                    },
                });
            };

            for (let attempt = 0; attempt <= retries; attempt++) {
                try {
                    const res = await requestOnce(proxyUrl);
                    const contentType = res.headers?.['content-type'] || '';
                    return {url, status: res.status, body: decodeBody(res.data, contentType)};
                } catch (error) {
                    const status = error?.response?.status;
                    if (status === 503) {
                        lastError = new Error('站点返回 503，当前不可用');
                        break;
                    }
                    lastError = error;
                    // 直连被重置时，立刻改走本机已经开着的代理，不另外占一次重试名额
                    if (!proxyUrl && !usedLocalFallback && isResetError(error)) {
                        const local = await detectLocalProxy();
                        if (local) {
                            proxyUrl = local;
                            usedLocalFallback = true;
                            try {
                                const res = await requestOnce(proxyUrl);
                                const contentType = res.headers?.['content-type'] || '';
                                return {url, status: res.status, body: decodeBody(res.data, contentType)};
                            } catch (fallbackError) {
                                const fallbackStatus = fallbackError?.response?.status;
                                lastError = fallbackStatus === 503
                                    ? new Error('站点返回 503，当前不可用')
                                    : fallbackError;
                                if (fallbackStatus === 503 || fallbackStatus === 404 || fallbackStatus === 403) break;
                            }
                        }
                    }
                    // 404/403 不重试，省时间也避免继续打
                    if (status === 404 || status === 403) break;
                    if (attempt < retries) await sleep(1200 * (attempt + 1));
                }
            }
            throw lastError || new Error('fetch failed: ' + url);
        } finally {
            if (delayMs > 0) await sleep(delayMs);
            release();
        }
    };
}

/** 去掉多余空白，保留段落换行 */
function normalizeWhitespace(text) {
    return String(text || '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t\u00a0]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** html 转纯文本（保留换行，供简介段落使用） */
function htmlToText(html) {
    const {load} = require('cheerio');
    const $ = load('<div id="__root__">' + String(html || '') + '</div>');
    const root = $('#__root__');
    root.find('br').replaceWith('\n');
    root.find('p,div,blockquote,li,h1,h2,h3').each((_, el) => {
        $(el).append('\n');
    });
    return normalizeWhitespace(root.text());
}

module.exports = {
    DEFAULT_UA,
    createFetcher,
    htmlToText,
    normalizeWhitespace,
    resolveProxy,
    detectLocalProxy,
    setRuntimeProxy,
    sleep,
};
