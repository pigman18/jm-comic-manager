// 临时：测量「下载任务」整个弹窗的几何（用完即删）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9224;
const URL = 'http://127.0.0.1:47310/index.html';
const userDataDir = path.join(os.tmpdir(), 'jm-shot', 'profile3');
fs.mkdirSync(userDataDir, { recursive: true });

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-proxy-server',
  '--window-size=1440,900', '--hide-scrollbars', URL,
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let msgId = 0; const pending = new Map();
function send(ws, method, params = {}) {
  const id = ++msgId; ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { resolve: res, reject: rej }));
}

(async () => {
  let page = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 15000 && !page) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch {}
    if (!page) await sleep(300);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id); pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    }
  };
  await send(ws, 'Runtime.enable');
  await sleep(3500);
  await send(ws, 'Runtime.evaluate', { expression: `[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('下载任务'))?.click()` });
  await sleep(1800);

      const r = await send(ws, 'Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const box = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
          const shell = document.querySelector('.tm-shell');
          const cs = shell ? getComputedStyle(shell) : null;
          const closeBtn = box('.tm-close');
          const search = box('.tm-group--search .n-input');
          const overlap = (a, b) => a && b && !(a[0]+a[2] <= b[0] || b[0]+b[2] <= a[0] || a[1]+a[3] <= b[1] || b[1]+b[3] <= a[1]);
          const chips = document.querySelector('.tm-chips');
          const chipEls = [...document.querySelectorAll('.tm-chip')];
          const table = document.querySelector('.tm-table');
          const nameHead = document.querySelector('.tm-hcell--name');
          return JSON.stringify({
            closeBtn, search,
            closeOverlapsSearch: overlap(closeBtn, search),
            shell: { radius: cs?.borderRadius, bg: cs?.backgroundColor, border: cs?.borderColor },
            header: box('.tm-header'),
            chipsBox: box('.tm-chips'),
            chipLabels: chipEls.map(x => x.textContent.trim()),
            chipsScrollW: chips ? chips.scrollWidth : null,
            chipsClientW: chips ? chips.clientWidth : null,
            chipsOverflow: chips ? chips.scrollWidth > chips.clientWidth + 1 : null,
            activeChip: document.querySelector('.tm-chip--active')?.textContent.trim() ?? null,
            labelSelect: box('.tm-label-select'),
            headerChildren: [...document.querySelectorAll('.tm-header .tm-title, .tm-header .tm-group, .tm-header .tm-close')].map(x => [x.className.split(' ')[0], Math.round(x.getBoundingClientRect().x), Math.round(x.getBoundingClientRect().width)]),
            tableW: table ? Math.round(table.getBoundingClientRect().width) : null,
            nameColW: nameHead ? Math.round(nameHead.getBoundingClientRect().width) : null,
            rowsVisible: Math.floor(document.querySelector('.tm-body').clientHeight / 38),
          }, null, 2);
        })()`,
      });
      console.log(r.result?.value);

      // 交互验证：点 chips 是否真的筛选
      const clickChip = async (text) => {
        await send(ws, 'Runtime.evaluate', { expression:
          `[...document.querySelectorAll('.tm-chip')].find(x=>x.textContent.trim().startsWith(${JSON.stringify(text)}))?.click()` });
        await sleep(400);
        const s = await send(ws, 'Runtime.evaluate', { returnByValue: true, expression:
          `JSON.stringify({ active: document.querySelector('.tm-chip--active')?.textContent.trim(), rows: document.querySelectorAll('.tm-row').length, empty: !!document.querySelector('.tm-empty') })` });
        return s.result?.value;
      };
      console.log('click 错误 ->', await clickChip('错误'));
      console.log('click 错误(取消) ->', await clickChip('错误'));
      console.log('click 已完成 ->', await clickChip('已完成'));
      console.log('click 全部 ->', await clickChip('全部'));

      // 交互验证：标签下拉
      await send(ws, 'Runtime.evaluate', { expression:
        `(()=>{const el=document.querySelector('.tm-label-select .n-base-selection')||document.querySelector('.tm-label-select');const r=el.getBoundingClientRect();const o={bubbles:true,cancelable:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2};el.dispatchEvent(new MouseEvent('mousedown',o));el.dispatchEvent(new MouseEvent('mouseup',o));el.dispatchEvent(new MouseEvent('click',o));})()` });
      await sleep(600);
      const opt = await send(ws, 'Runtime.evaluate', { returnByValue: true, expression:
        `JSON.stringify({ optionCount: document.querySelectorAll('.n-base-select-option').length, first: document.querySelector('.n-base-select-option')?.textContent?.trim() })` });
      console.log('标签下拉 ->', opt.result?.value);
      await send(ws, 'Runtime.evaluate', { expression: `document.querySelectorAll('.n-base-select-option')[0]?.click()` });
      await sleep(500);
      const after = await send(ws, 'Runtime.evaluate', { returnByValue: true, expression:
        `JSON.stringify({ rows: document.querySelectorAll('.tm-row').length, selectText: document.querySelector('.tm-label-select')?.textContent?.trim() })` });
      console.log('选中标签后 ->', after.result?.value);
      ws.close(); chrome.kill(); process.exit(0);
})().catch((e) => { console.error('FAIL', e); try { chrome.kill(); } catch {} process.exit(1); });
