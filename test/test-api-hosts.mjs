/**
 * 探测 API 域名是否可用
 *
 * 判定标准：GET {host}/album?id=114514 返回 code=200，且解密后能拿到 id=114514 的元信息。
 *
 * 用法：node test/test-api-hosts.mjs [--proxy http://127.0.0.1:10809]
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const axios = require('axios');
const { HttpsProxyAgent } = require('https-proxy-agent');

const ROOT = path.resolve(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '..');
const { decideHeadersAndTs, decodeRespData, JmMagicConstants } = await import(
  'file://' + path.join(ROOT, 'packages/core/src/mobile.js').replace(/\\/g, '/')
);

const DOMAINS = [
  'https://www.cdnbtd.cc',
  'https://www.cdnutc.cc',
  'https://www.cdngwc.net',
  'https://www.cdngwc.club',
  'https://www.cdnutc.me',
];

const ALBUM_ID = '114514';
const proxyArgIdx = process.argv.indexOf('--proxy');
const proxy = proxyArgIdx > -1 ? process.argv[proxyArgIdx + 1] : '';

const UA = 'Mozilla/5.0 (Linux; Android 8.0.0; LG-US998 Build/OPR1.170623.026; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36';

async function probe(host) {
  const url = `${host.replace(/\/+$/, '')}/album?id=${ALBUM_ID}`;
  const ts = Date.now();
  const { headers } = decideHeadersAndTs('/album');
  const cfg = {
    adapter: 'http',
    proxy: false,
    timeout: 20000,
    validateStatus: () => true,
    headers: {
      'user-agent': UA,
      'accept': 'text/html,application/json,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
      ...headers,
    },
  };
  if (proxy) cfg.httpsAgent = new HttpsProxyAgent(proxy);
  const resp = await axios.get(url, cfg);
  const body = resp.data;
  const out = { url, httpStatus: resp.status, code: body?.code };
  if (body?.code === 200 && typeof body.data === 'string' && body.data) {
    try {
      const decoded = decodeRespData(body.data, ts);
      out.decodedKeys = Object.keys(decoded || {}).slice(0, 12);
      out.name = decoded?.name;
      out.id = decoded?.id;
      out.usable = String(decoded?.id || '') === ALBUM_ID;
    } catch (e) {
      out.decodeError = String(e.message || e);
      out.usable = false;
    }
  } else {
    out.raw = typeof body === 'string' ? body.slice(0, 200) : JSON.stringify(body).slice(0, 200);
    out.usable = false;
  }
  return out;
}

for (const d of DOMAINS) {
  try {
    const r = await probe(d);
    console.log(JSON.stringify({ domain: d, ...r }, null, 1));
  } catch (e) {
    console.log(JSON.stringify({ domain: d, usable: false, error: String(e.message || e) }, null, 1));
  }
}
