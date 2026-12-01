// 撤离开始时（绿烟亮起）会不会卡死：量 startExfil 前后一帧的耗时与着色器程序数
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.env.EXFIL_BASE || 'http://127.0.0.1:8300';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,800', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 800 },
});
const page = await browser.newPage();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto(`${base}/fps/?lite&mission=m01`, { waitUntil: 'load', timeout: 60000 });
for (let i = 0; i < 200; i++) { if (await page.evaluate(() => !!window.__dbg?.ready)) break; await sleep(500); }
console.log('ready');

const out = await page.evaluate(async () => {
  const R = () => __dbg.game.pipeline.renderer;
  __dbg.meta.hide();
  __dbg.play('waves');
  await new Promise((r) => setTimeout(r, 1200));
  __dbg.god();
  __dbg.game.soldiers.clear();
  __dbg.game.drones.clear();
  __dbg.frame(2);
  const before = { programs: R().info.programs.length };
  const t0 = performance.now();
  __dbg.game.startExfil();
  const tCall = performance.now() - t0;
  const t1 = performance.now();
  __dbg.frame(1);
  const tFrame = performance.now() - t1;
  const t2 = performance.now();
  __dbg.frame(1);
  const tFrame2 = performance.now() - t2;
  const after = { programs: R().info.programs.length };
  // 登机：走到坪边按 F，看演出第一帧的耗时（直升机和演员第一次出现）
  const pad = __dbg.game.padPoint();
  __dbg.view(pad.x, pad.z + 5, 0, 0);
  __dbg.game.exfilPoint.mined = false;
  __dbg.tap('KeyF', 140);
  await new Promise((r) => setTimeout(r, 300));
  const t3 = performance.now();
  __dbg.frame(3);
  const tBoard = (performance.now() - t3) / 3;
  const boarding = { state: __dbg.game.state, programs: R().info.programs.length, tFrame: Math.round(tBoard) };
  return { before, after, boarding, tCall: Math.round(tCall), tFrame1: Math.round(tFrame), tFrame2: Math.round(tFrame2) };
});
console.log(JSON.stringify(out, null, 2));
await browser.close();
