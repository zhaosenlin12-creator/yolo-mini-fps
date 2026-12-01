// 进局实测：启动 → 开局 → 跑帧 → 量帧耗时和 draw call → 截图。
//
// 用途有两个：
//   1. 对比不同 ANGLE 后端（D3D11 / Vulkan）的加载耗时与运行帧率，
//      确认换后端不会掉帧；
//   2. 留一张同机位截图，两边各一张，用来比对画质没有变化。
//
// 用法：node tools/play_bench.mjs [url] [d3d11|vulkan|auto] [输出名]
//   auto：不加任何显卡开关，测的就是「用户直接双击浏览器」时 Chrome 自己挑的那张卡
//   BENCH_W / BENCH_H 环境变量改视口尺寸（默认 1280×720）
//   BENCH_QUALITY=low|medium|high|ultra 改画质档（默认不碰，按设置里的高）
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] || 'http://127.0.0.1:8300/fps/';
const backend = process.argv[3] || 'd3d11';
const name = process.argv[4] || backend;
const W = Number(process.env.BENCH_W || 1280);
const H = Number(process.env.BENCH_H || 720);

const gpuArgs = backend === 'vulkan'
  ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu']
  : backend === 'auto'
    ? []
    : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'];

mkdirSync('shots', { recursive: true });
mkdirSync('.run', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [...gpuArgs, `--window-size=${W},${H}`, '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: W, height: H },
});
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e.stack || e.message).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') logs.push('ERROR ' + m.text().slice(0, 300)); });

const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

const waitReady = async (limit = 240000) => {
  while (Date.now() - t0 < limit) {
    const s = await page.evaluate(() => ({
      ready: !!window.__dbg?.ready,
      err: window.__dbg?.error || '',
    }));
    if (s.err) throw new Error(s.err);
    if (s.ready) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('启动超时');
};
await waitReady();
const bootMs = Date.now() - t0;

const info = await page.evaluate(() => ({
  gpu: window.__dbg.gpu?.name || '',
  programs: window.__dbg.renderer?.info?.programs?.length ?? null,
  mission: window.__dbg.mission?.id ?? null,
}));

// 开局：waves 模式是把目标区域逐个肃清的那种常规玩法
await page.evaluate(() => {
  window.__dbg.meta?.hide?.();
  window.__dbg.play('waves');
});
const quality = process.env.BENCH_QUALITY;
if (quality) await page.evaluate((q) => window.__dbg.game.setQuality(q), quality);
await new Promise((r) => setTimeout(r, 1200));

// 摆一个固定机位，两边截图才对得上
const pose = await page.evaluate(() => {
  const d = window.__dbg;
  d.view(6, 26, 18, -4, 1.7);
  d.frame(20);
  return d.frame(1);
});

const bench = await page.evaluate(() => {
  const d = window.__dbg;
  d.frame(30);
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(d.bench(60));
  return runs;
});

await page.screenshot({ path: `shots/play-${name}.png` });
const fps = 1000 / Math.min(...bench.map((b) => b.ms));

const out = { backend, bootMs, gpu: info.gpu, programs: info.programs, mission: info.mission, pose, bench, fps: +fps.toFixed(1), logs };
writeFileSync(`.run/play-${name}.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));

const proc = browser.process();
await browser.close();
proc?.kill('SIGKILL');
