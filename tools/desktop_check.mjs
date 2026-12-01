// 桌面版验收：把打好的桌面程序跑起来，看它是不是真能进游戏、跑在什么显卡上。
//
// 用法：node tools/desktop_check.mjs [--exe=release/desktop/win-unpacked/零号码头 DOCK ZERO.exe] [--port=9333]
// 截图落在 shots/desktop-*.png
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const arg = (n, d) => {
  const hit = args.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(n.length + 3) : d;
};

const EXE = arg('exe', 'release/desktop/win-unpacked/零号码头 DOCK ZERO.exe');
const PORT = Number(arg('port', '9333'));
// 独立的一份用户数据目录：冷启动（第一次装、第一次跑）和热启动（缓存热了）都能量
const PROFILE = arg('profile', '.run/electron-profile');
const FRESH = args.includes('--fresh');

if (!existsSync(EXE)) {
  console.error(`[desktop] 找不到 ${EXE}，先在 desktop/ 里跑 npm run dist`);
  process.exit(1);
}
mkdirSync('shots', { recursive: true });
if (FRESH && existsSync(PROFILE)) rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(PROFILE, { recursive: true });

console.log(`[desktop] 启动 ${EXE}`);
const app = spawn(EXE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`], { stdio: 'ignore', detached: false });

const cleanup = () => { try { app.kill(); } catch { /* 已经退了 */ } };
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(1); });

// 等调试端口起来
let ws = null;
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 500));
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    if (res.ok) { ws = (await res.json()).webSocketDebuggerUrl; break; }
  } catch { /* 还没起来 */ }
}
if (!ws) {
  console.error('[desktop] 桌面程序没起来（调试端口没响应）');
  cleanup();
  process.exit(1);
}

const browser = await puppeteer.connect({ browserWSEndpoint: ws });
const pages = await browser.pages();
const page = pages[0] || (await browser.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });

const url = page.url();
// 桌面程序打开的是战区地图（入口页），游戏本体在 /fps/：验收要看游戏那一页
await page.goto(url.replace(/\/$/, '') + '/fps/', { waitUntil: 'domcontentloaded', timeout: 60000 });
const t0 = Date.now();
let ready = false;
for (let i = 0; i < 120; i++) {
  ready = await page.evaluate(() => !!window.__dbg?.ready).catch(() => false);
  if (ready) break;
  await new Promise((r) => setTimeout(r, 500));
}

const info = await page.evaluate(() => {
  const d = window.__dbg;
  if (!d) return null;
  return {
    gpu: d.gpu?.name || null,
    gpuApi: d.gpuApi || null,
    weak: !!d.gpu?.weak,
    parallelCompile: !!d.parallelCompile,
    programs: d.renderer?.info?.programs?.length ?? null,
    bootTotal: d.boot?.total ?? null,
    frameTimes: d.frameTimes || [],
  };
});

await page.screenshot({ path: 'shots/desktop-boot.png' });
console.log(JSON.stringify({ url, ready, readyAfterMs: Date.now() - t0, info, errors }, null, 2));

await browser.disconnect();
cleanup();
process.exit(ready ? 0 : 1);
