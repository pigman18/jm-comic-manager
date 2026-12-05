'use strict';

/**
 * 对比わくてか几种连法，定位 read ECONNRESET。
 * 用法：node test/probe-wakusoku-reset.js
 */

const axios = require('axios');
const {createFetcher, resolveProxy, setRuntimeProxy} = require('../packages/core/src/scrapers/http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const URL = 'http://blog.livedoor.jp/wakusoku/sitemap.xml';

function loadAppProxy() {
    try {
        const file = path.join(os.homedir(), 'AppData', 'Roaming', 'JmComicManager', 'config.json');
        const config = JSON.parse(fs.readFileSync(file, 'utf8'));
        return String(config.proxy || '').trim();
    } catch {
        return '';
    }
}

function brief(error) {
    const code = error?.code || error?.cause?.code || '';
    const msg = String(error?.message || error).split('\n')[0];
    return [code, msg].filter(Boolean).join(' ');
}

async function once(label, run) {
    const started = Date.now();
    try {
        const res = await run();
        const len = typeof res === 'string' ? res.length : (res?.data?.length || res?.body?.length || 0);
        console.log(JSON.stringify({label, ok: true, ms: Date.now() - started, bytes: len}));
    } catch (error) {
        console.log(JSON.stringify({label, ok: false, ms: Date.now() - started, error: brief(error)}));
    }
}

async function main() {
    const appProxy = loadAppProxy();
    setRuntimeProxy(appProxy);
    const resolved = resolveProxy();
    console.log(JSON.stringify({
        appProxy: appProxy ? 'set' : 'empty',
        resolved: resolved ? resolved.replace(/\/\/.*@/, '//***@') : 'direct',
    }));

    const current = createFetcher({concurrency: 1, delayMs: 0, timeout: 20000, retries: 0});
    await once('current-fetcher', () => current(URL, {
        httpAgent: new (require('node:http').Agent)({keepAlive: false}),
        headers: {Connection: 'close'},
    }));

    await once('direct-ipv4', () => axios.get(URL, {
        timeout: 20000,
        proxy: false,
        responseType: 'arraybuffer',
        family: 4,
        headers: {'User-Agent': 'Mozilla/5.0', Connection: 'close'},
    }));

    if (resolved && /^https?:/i.test(resolved)) {
        const endpoint = resolved.replace(/^https?:\/\//, '');
        const [host, port] = endpoint.split(':');
        await once('axios-http-proxy', () => axios.get(URL, {
            timeout: 20000,
            proxy: {protocol: 'http', host, port: Number(port) || 80},
            responseType: 'arraybuffer',
            headers: {'User-Agent': 'Mozilla/5.0', Connection: 'close'},
        }));
    }

    await once('https-url', () => axios.get('https://blog.livedoor.jp/wakusoku/sitemap.xml', {
        timeout: 20000,
        proxy: false,
        responseType: 'arraybuffer',
        family: 4,
        headers: {'User-Agent': 'Mozilla/5.0'},
    }));
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
