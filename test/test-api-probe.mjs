/**
 * 验证 src/api-probe.js 的域名探测逻辑（真实联网）
 *
 * 用法：node test/test-api-probe.mjs
 */
import probe from '../packages/core/src/api-probe.js';

const DOMAINS = [
  'https://www.cdnbtd.cc',
  'https://www.cdnutc.cc',
  'https://www.cdngwc.net',
  'https://www.cdngwc.club',
  'https://www.cdnutc.me',
  'https://not-a-real-domain-114514.com',
  'www.cdnutc.cc',
  '',
];

for (const d of DOMAINS) {
  const r = await probe.testApiHost(d);
  console.log(
    JSON.stringify({input: d, ok: r.ok, host: r.host, message: r.message, albumName: r.albumName, durationMs: r.durationMs})
  );
}
