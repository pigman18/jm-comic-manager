'use strict';

/**
 * API 域名探测
 *
 * 判定标准：GET {host}/album?id=114514 能正常返回并解密出这一本的元信息。
 * 114514 是一个长期存在的漫画 ID，用它做探针既能验证域名连通性，
 * 也能一并验证签名头与响应解密链路是否正常。
 */

const axios = require('axios');
const net = require('net');
const {HttpsProxyAgent} = require('https-proxy-agent');
const {SocksProxyAgent} = require('socks-proxy-agent');

const {decideHeadersAndTs, decodeRespData} = require('./mobile');
const {normalizeHost} = require('./config-schema');
const UserAgents = require('../build/userAgents.json');

/** 探针漫画 ID */
const PROBE_ALBUM_ID = '114514';

/** 探测超时（毫秒）：设置页里的「测试」按钮必须几秒内出结果 */
const PROBE_TIMEOUT_MS = 10000;

function pickUserAgent() {
    const keys = Object.keys(UserAgents);
    return UserAgents[keys[Math.floor(Math.random() * keys.length)]];
}

function createAgent(proxy = '') {
    let p = String(proxy || '').trim();
    if (!p) return null;
    // 允许只填 host:port（如 127.0.0.1:10809），默认按 http 代理处理
    if (/^[^\s/:]+:\d+$/.test(p)) p = `http://${p}`;
    if (p.startsWith('socks5://') || p.startsWith('socks5h://')) return new SocksProxyAgent(p);
    if (p.startsWith('http://') || p.startsWith('https://')) return new HttpsProxyAgent(p);
    return null;
}

/** 代理地址 → {host, port}，用于先探一下代理本身通不通 */
function proxyEndpoint(proxy = '') {
    let p = String(proxy || '').trim();
    if (!p) return null;
    if (/^[^\s/:]+:\d+$/.test(p)) p = `http://${p}`;
    try {
        const u = new URL(p);
        const port = Number(u.port) || (u.protocol === 'https:' ? 443 : u.protocol === 'socks5:' || u.protocol === 'socks5h:' ? 1080 : 80);
        if (!u.hostname) return null;
        return {host: u.hostname, port};
    } catch (e) {
        return null;
    }
}

/** 只做 TCP 连接测试：代理本身连不上时，先明确告诉用户是代理的问题 */
function probeTcp(host, port, timeoutMs = 1500) {
    return new Promise((resolve) => {
        const socket = net.connect({host, port});
        let settled = false;
        const finish = (ok) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve(ok);
        };
        socket.setTimeout(timeoutMs);
        socket.once('connect', () => finish(true));
        socket.once('timeout', () => finish(false));
        socket.once('error', () => finish(false));
    });
}

/**
 * 测试一个 API 域名是否可用
 * @param {string} host     域名（可省略协议，内部会补 https://）
 * @param {object} [options]
 * @param {string} [options.proxy]    代理地址（沿用 config.proxy）
 * @param {number} [options.timeout]  超时毫秒
 * @return {Promise<{ok: boolean, host: string, message: string, albumName?: string, status?: number, durationMs: number}>}
 */
async function testApiHost(host, options = {}) {
    const normalized = normalizeHost(host);
    const started = Date.now();
    const done = (payload) => ({host: normalized, durationMs: Date.now() - started, ...payload});

    if (!normalized) {
        return done({ok: false, message: '域名不能为空'});
    }
    if (!/^https?:\/\/[^\s/]+/i.test(normalized)) {
        return done({ok: false, message: '域名格式不正确'});
    }

    const agent = createAgent(options.proxy);
    const timeout = Math.max(1000, Number(options.timeout) || PROBE_TIMEOUT_MS);

    // 有代理时先确认代理本身连得上，否则「域名不可用」会误导成站点的问题
    const endpoint = proxyEndpoint(options.proxy);
    if (endpoint && agent) {
        const alive = await probeTcp(endpoint.host, endpoint.port);
        if (!alive) {
            return done({ok: false, message: `代理不可用：连不上 ${endpoint.host}:${endpoint.port}（端口没有在监听，确认代理客户端已启动）`});
        }
    }

    /** 单次请求；retryable 表示值得再试一次（5xx / 超时 / 连接中断） */
    async function attempt() {
        // 必须用 decideHeadersAndTs 返回的 ts 去解密：请求头里的 token 就是按这个 ts 生成的
        const {headers, ts} = decideHeadersAndTs('/album');
        try {
            const resp = await axios.get(`${normalized}/album?id=${PROBE_ALBUM_ID}`, {
                adapter: 'http',
                proxy: false,
                httpAgent: agent,
                httpsAgent: agent,
                timeout,
                validateStatus: () => true,
                headers: {
                    'user-agent': pickUserAgent(),
                    'accept': 'text/html,application/json,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                    ...headers,
                },
            });

            if (resp.status !== 200) {
                return {ok: false, retryable: resp.status >= 500, message: `HTTP ${resp.status}`, status: resp.status};
            }

            const body = resp.data;
            if (!body || typeof body !== 'object' || body.code !== 200) {
                return {
                    ok: false,
                    retryable: true,
                    message: `接口返回异常（code=${body && body.code != null ? body.code : '未知'}）`,
                    status: resp.status,
                };
            }

            let decoded;
            try {
                decoded = decodeRespData(body.data, ts);
            } catch (e) {
                return {ok: false, retryable: false, message: '返回数据解密失败', status: resp.status};
            }

            if (String(decoded && decoded.id) !== PROBE_ALBUM_ID) {
                return {ok: false, retryable: false, message: `返回内容不是 ${PROBE_ALBUM_ID} 的元信息`, status: resp.status};
            }

            return {ok: true, message: '可用', albumName: decoded.name || '', status: resp.status};
        } catch (e) {
            const code = e && e.code;
            let msg = (e && e.message) || '请求失败';
            if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(msg)) {
                msg = `超时（${timeout}ms）`;
            } else if (code === 'ENOTFOUND') {
                msg = '域名解析失败';
            } else if (code === 'ECONNREFUSED') {
                msg = '连接被拒绝';
            } else if (/CONNECT response/i.test(msg)) {
                // 常见于把 SOCKS5 端口当成 HTTP 代理填
                msg = '代理协议不匹配：这个端口像是 SOCKS5，请把地址写成 socks5://host:port';
            }
            return {ok: false, retryable: true, message: msg};
        }
    }

    // 站点偶发 5xx / 抖动，重试一次能把「真不可用」和「刚好抽风」区分开
    let result = await attempt();
    if (!result.ok && result.retryable) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        result = await attempt();
    }

    return done(result);
}

module.exports = {
    PROBE_ALBUM_ID,
    PROBE_TIMEOUT_MS,
    testApiHost,
};
