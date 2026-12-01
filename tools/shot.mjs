// 验收脚本：无头浏览器打开游戏，收控制台错误，截图。
// 用法：node tools/shot.mjs [url] [输出名] [动作...]
// 动作：wait=毫秒 / click=选择器 / press=键名 / eval=表达式
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] || 'http://127.0.0.1:5288/?lite';
const name = process.argv[3] || 'shot';
const actions = process.argv.slice(4);
mkdirSync('shots', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,800', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 800 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning' || t.startsWith('DBG')) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: 'load', timeout: 60000 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 等游戏启动（__dbg.ready）。这台机器首次进图要一分多钟（贴着色器编译），给足两分钟
for (let i = 0; i < 240; i++) {
  const ok = await page.evaluate(() => !!window.__dbg?.ready);
  if (ok) break;
  await sleep(500);
}

for (const a of actions) {
  const i0 = a.indexOf('=');
  const k = i0 < 0 ? a : a.slice(0, i0), v = i0 < 0 ? '' : a.slice(i0 + 1);
  if (k === 'wait') await sleep(Number(v));
  else if (k === 'click') await page.click(v).catch((e) => logs.push(`[click] ${v} ${e.message}`));
  else if (k === 'press') await page.keyboard.press(v);
  else if (k === 'eval') { const r = await page.evaluate(v).catch((e) => logs.push(`[eval] ${e.message}`)); if (r !== undefined) logs.push(`[ret] ${JSON.stringify(r)}`); }
  else if (k === 'shot') await page.screenshot({ path: `shots/${v}.png` });
}
await sleep(600);
await page.screenshot({ path: `shots/${name}.png` });
const info = await page.evaluate(() => ({
  ready: !!window.__dbg?.ready,
  error: window.__dbg?.error || null,
  state: window.__dbg?.game?.state,
  layout: window.__dbg?.level?.layout,
  mission: window.__dbg?.mission?.id,
  coins: window.__dbg?.profile?.coins,
  fps: Math.round(window.__dbg?.fps || 0),
  pos: window.__dbg?.game?.player?.position?.toArray().map((n) => +n.toFixed(1)),
  meta: !!document.querySelector('.meta[data-on]'),
}));
console.log(JSON.stringify({ info, logs: logs.slice(0, 30) }, null, 2));
await browser.close();
