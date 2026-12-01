// 给 dev/plane.html 拍六视图，用来判断模型的朝向和体量。用法：node tools/planeshot.mjs [url] [前缀]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] || 'http://127.0.0.1:5288/dev/plane.html?src=/models/plane_raw.glb';
const prefix = process.argv[3] || 'plane';
mkdirSync('shots', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=900,700', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 900, height: 700 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });

let ready = false;
for (let i = 0; i < 240; i++) {
  ready = await page.evaluate(() => !!window.__p?.ready);
  if (ready) break;
  await sleep(500);
}
if (!ready) { console.log('模型没load起来，日志：', logs.slice(0, 5)); await browser.close(); process.exit(1); }

const info = await page.evaluate(() => ({
  size: window.__p.size.toArray().map((n) => +n.toFixed(2)),
  tris: Math.round(window.__p.tris),
  meshes: window.__p.meshes,
  title: document.title,
}));
console.log(JSON.stringify(info));

const views = await page.evaluate(() => window.__p.views);
for (const [name, yaw, pitch] of views) {
  await page.evaluate((y, p) => { window.__p.view(y, p); window.__h.frame(3); }, yaw, pitch);
  await sleep(200);
  await page.screenshot({ path: `shots/${prefix}_${name}.png` });
}
console.log('错误：', logs.slice(0, 6));
await browser.close();
