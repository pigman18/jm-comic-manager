'use strict';
/**
 * 下载守卫：状态码 / 内容类型 / 长度 / 文件魔数
 * 运行：node test/download-guard.test.js
 *
 * 背景：偶发把 404 或错误页存成几十字节的「zip/图片」，任务却标记完成。
 * 这里用本地 HTTP 服务复现四种坏响应，确认全部被拦下且不留下坏文件。
 */
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const {downloadResume, fileMatches} = require('../packages/core/util/http');

let pass = 0;
let fail = 0;
async function test(name, fn) {
    try {
        await fn();
        console.log(`  ✓ ${name}`);
        pass++;
    } catch (e) {
        console.error(`  ✗ ${name}\n    ${e.message}`);
        fail++;
    }
}

const ZIP = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.alloc(1200, 7)]);
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(1200, 9)]);

const server = http.createServer((req, res) => {
    if (req.url === '/ok.zip') {
        res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': ZIP.length});
        res.end(ZIP);
        return;
    }
    if (req.url === '/ok.png') {
        res.writeHead(200, {'Content-Type': 'image/png', 'Content-Length': PNG.length});
        res.end(PNG);
        return;
    }
    if (req.url === '/json-error') {
        const body = Buffer.from('{"code":404,"msg":"无效A漫连结或下载已关闭"}');
        res.writeHead(200, {'Content-Type': 'application/json', 'Content-Length': body.length});
        res.end(body);
        return;
    }
    if (req.url === '/html-as-zip') {
        const body = Buffer.from('<html><body>404 Not Found</body></html>');
        res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': body.length});
        res.end(body);
        return;
    }
    if (req.url === '/notfound') {
        res.writeHead(404, {'Content-Type': 'text/html'});
        res.end('<html>404</html>');
        return;
    }
    if (req.url === '/short') {
        res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': 100});
        res.end(Buffer.alloc(50, 1));
        return;
    }
    res.writeHead(500);
    res.end();
});

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jm-dl-'));

    await test('正常 zip 能落盘并通过魔数校验', async () => {
        const f = path.join(dir, 'a.zip');
        await downloadResume(`${base}/ok.zip`, f);
        assert.ok(fs.existsSync(f));
        assert.equal(fileMatches(f, 'zip'), true);
    });

    await test('正常图片能落盘并通过魔数校验', async () => {
        const f = path.join(dir, 'a.png');
        await downloadResume(`${base}/ok.png`, f);
        assert.ok(fs.existsSync(f));
        assert.equal(fileMatches(f, 'image'), true);
    });

    await test('200 + JSON 错误页被拦下，不留文件', async () => {
        const f = path.join(dir, 'b.zip');
        await assert.rejects(() => downloadResume(`${base}/json-error`, f), /错误页|有效文件/);
        assert.equal(fs.existsSync(f), false);
    });

    await test('octet-stream 伪装的 HTML 被魔数拦下，不留文件', async () => {
        const f = path.join(dir, 'c.zip');
        await assert.rejects(() => downloadResume(`${base}/html-as-zip`, f), /有效文件/);
        assert.equal(fs.existsSync(f), false);
    });

    await test('404 带上状态码抛出，便于上层跳过重试', async () => {
        const f = path.join(dir, 'd.zip');
        const err = await downloadResume(`${base}/notfound`, f).then(() => null, (e) => e);
        assert.ok(err, '应当抛错');
        assert.equal(err.status, 404);
        assert.equal(fs.existsSync(f), false);
    });

    await test('长度不足不落成成品，保留 .tmp 供续传', async () => {
        const f = path.join(dir, 'e.zip');
        await assert.rejects(() => downloadResume(`${base}/short`, f), /不完整|aborted/);
        assert.equal(fs.existsSync(f), false);
    });

    await test('已存在的 51 字节坏文件会被删掉并重新下载', async () => {
        const f = path.join(dir, 'f.zip');
        fs.writeFileSync(f, Buffer.from('{"code":404,"msg":"无效A漫连结或下载已关闭"}'));
        await downloadResume(`${base}/ok.zip`, f);
        assert.equal(fileMatches(f, 'zip'), true);
        assert.ok(fs.statSync(f).size > 1024);
    });

    console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
    server.close();
    fs.rmSync(dir, {recursive: true, force: true});
    process.exit(fail > 0 ? 1 : 0);
})();
