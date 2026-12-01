// 撤离阶段的验收脚本：清完区域自动点燃绿烟 → 指引走过去 → 踩雷（45%）→ 按 F 登机。
// 用法：node tools/exfiltest.mjs [布局 dock|maze] [输出前缀]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const layout = process.argv[2] || 'dock';
const tag = process.argv[3] || layout;
const mission = layout === 'maze' ? 'm03' : 'm01';
// 默认打开发服务器的地址；验收跑构建产物时用 EXFIL_BASE=http://127.0.0.1:8300
// 根路径已经交给行动地图，游戏本体在 /fps/ 下（开发服会回落到同一个入口，两处都能跑）
const base = process.env.EXFIL_BASE || 'http://127.0.0.1:5288';
mkdirSync('shots', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,800', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 800 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => page.screenshot({ path: `shots/${tag}-${n}.png` });
// 在页面里轮询条件，超时就给 false
const waitFor = (src, ms = 15000) => page.evaluate((body, limit) => new Promise((res) => {
  const f = new Function(`return (${body})`);
  const t0 = performance.now();
  const id = setInterval(() => {
    if (f()) { clearInterval(id); res(true); }
    else if (performance.now() - t0 > limit) { clearInterval(id); res(false); }
  }, 100);
}), src, ms);

await page.goto(`${base}/fps/?lite&mission=${mission}`, { waitUntil: 'load', timeout: 60000 });
for (let i = 0; i < 240; i++) { if (await page.evaluate(() => !!window.__dbg?.ready)) break; await sleep(500); }
const bootErr = await page.evaluate(() => window.__dbg?.error || null);
if (bootErr) console.log('[boot error]', bootErr.slice(0, 300));

// 开局
await page.evaluate(() => { __dbg.meta.hide(); __dbg.play('waves'); });
await waitFor('__dbg.game.state === "playing"', 20000);
await page.evaluate(() => { __dbg.god(); });
const pad = await page.evaluate(() => __dbg.game.padPoint());

// 1) 打完最后一波：自动进撤离阶段（绿烟点起来，不是直接播登机演出）
await waitFor('__dbg.game.waveActive', 15000);
await page.evaluate(() => {
  __dbg.game.cleared = __dbg.game.missionWaves - 1;
  __dbg.game.soldiers.clear();
  __dbg.game.drones.clear();
});
const autoOk = await waitFor('!!__dbg.game.exfil', 12000);
await shot('0-auto'); console.log('step1 auto');
const auto = await page.evaluate(() => ({
  state: __dbg.game.state,
  exfil: !!__dbg.game.exfil,
  smoke: !!__dbg.game.exfilPoint?.active,
  hud: document.querySelector('[data-ref="exfil"]')?.textContent.replace(/\s+/g, ' ').trim(),
  d: +__dbg.game.exfilPoint.distTo(__dbg.game.player.position).toFixed(1),
}));

// 2) 远处看绿烟
const far = layout === 'maze' ? { x: pad.x, z: pad.z + 16, yaw: 0 } : { x: 34, z: pad.z, yaw: 90 };
await page.evaluate(({ x, z, yaw }) => __dbg.view(x, z, yaw, 4), far);
await sleep(3200);
await shot('1-far'); console.log('step2 far');
const infoFar = await page.evaluate(() => ({
  mined: __dbg.game.exfilPoint.mined,
  d: +__dbg.game.exfilPoint.distTo(__dbg.game.player.position).toFixed(1),
  hud: document.querySelector('[data-ref="exfil"]')?.textContent.replace(/\s+/g, ' ').trim(),
  on: document.querySelector('[data-ref="exfil"]')?.hasAttribute('data-on'),
}));

// 3) 走到坪边：HUD 换成按 F
await page.evaluate(({ x, z }) => __dbg.view(x, z + 5, 0, 8), pad);
await sleep(1600);
await shot('2-near'); console.log('step3 near');
const infoNear = await page.evaluate(() => ({
  d: +__dbg.game.exfilPoint.distTo(__dbg.game.player.position).toFixed(1),
  hud: document.querySelector('[data-ref="exfil"]')?.textContent.replace(/\s+/g, ' ').trim(),
}));

// 4) 布雷：站在雷上会被判到；炸了就死（单机直接进失败结算）
await page.evaluate(({ x, z }) => {
  const ep = __dbg.game.exfilPoint;
  ep.mined = true;
  ep.clearMines();
  ep.layMines({ x, z: z + 14 });
}, pad);
const mines = await page.evaluate(() => __dbg.game.exfilPoint.mines.length);
const stepped = await page.evaluate(() => {
  const ep = __dbg.game.exfilPoint, m = ep.mines[0];
  const hit = ep.step({ x: m.x, z: m.z });
  m.armed = true;
  return !!hit;
});
const blast = await page.evaluate(() => {
  const ep = __dbg.game.exfilPoint, m = ep.mines[1] || ep.mines[0];
  __dbg.view(m.x, m.z + 3.6, 0, -14);
  __dbg.god(false);
  __dbg.game.blowMine(m);
  __dbg.freeze(true);
  __dbg.frame(3, 1 / 30);
  return { hp: Math.round(__dbg.game.player.health), state: __dbg.game.state, cause: __dbg.game.player.lastHit };
});
await shot('3-blast'); console.log('step4 blast');
await page.evaluate(() => __dbg.freeze(false));
await sleep(2600);
await shot('4-dead'); console.log('step4 dead');
const afterBlast = await page.evaluate(() => ({
  state: __dbg.game.state,
  hp: Math.round(__dbg.game.player.health),
  cause: __dbg.game.player.lastHit,
  result: !!document.querySelector('.meta-result'),
  title: document.querySelector('.meta-result h2')?.textContent,
  sub: document.querySelector('.meta-result p')?.textContent,
}));

// 5) 重开一局：不布雷，按 F 登机
await page.evaluate(() => { __dbg.meta.clearResult(); __dbg.meta.hide(); __dbg.game.request('start', 'waves'); });
await waitFor('__dbg.game.state === "playing"', 20000);
await page.evaluate(() => { __dbg.god(); __dbg.game.soldiers.clear(); __dbg.game.drones.clear(); });
await page.evaluate(({ x, z }) => {
  __dbg.view(x, z + 5, 0, 0);
  __dbg.game.startExfil();
  __dbg.game.exfilPoint.mined = false;
}, pad);
await sleep(900);
const beforeF = await page.evaluate(() => ({ d: +__dbg.game.exfilPoint.distTo(__dbg.game.player.position).toFixed(1), near: __dbg.game.exfilPoint.near(__dbg.game.player.position) }));
await page.evaluate(() => __dbg.tap('KeyF', 140));
await sleep(1500);
await shot('5-gather'); console.log('step5 gather');
await sleep(2600);
await shot('6-board'); console.log('step5 board');
const infoBoard = await page.evaluate(() => ({
  state: __dbg.game.state,
  exfil: !!__dbg.game.exfil,
  running: !!__dbg.game.extraction?.running,
  cine: document.querySelector('.hud')?.hasAttribute('data-cine'),
  cam: __dbg.camera.position.toArray().map((n) => +n.toFixed(1)),
  t: +(__dbg.game.extraction?.time || 0).toFixed(2),
}));

console.log(JSON.stringify({ autoOk, auto, infoFar, infoNear, mines, stepped, blast, afterBlast, beforeF, infoBoard, logs: logs.filter((l) => !/ERR_CONNECTION_REFUSED/.test(l)).slice(0, 20) }, null, 2));
await browser.close();
