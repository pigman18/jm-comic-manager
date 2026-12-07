#!/usr/bin/env node
/**
 * 从 CHANGELOG.md 提取指定版本（默认 package.json 的 version）的发布说明。
 * 用法：node scripts/extract-release-notes.mjs [version]
 * 输出到 stdout；找不到该版本时退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const version = process.argv[2]
    || JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const text = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');

const lines = text.split(/\r?\n/);
const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
if (start < 0) {
    console.error(`✗ CHANGELOG.md 中找不到版本 ${version} 的段落`);
    process.exit(1);
}

let end = lines.length;
for (let i = start + 1; i < lines.length; i += 1) {
    if (/^## \[/.test(lines[i])) { end = i; break; }
}

process.stdout.write(`${lines.slice(start, end).join('\n').trim()}\n`);
