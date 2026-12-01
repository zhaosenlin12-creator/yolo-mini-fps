// 启动性能剖析：把加载页每一阶段的真实耗时、网络资源体积、渲染器状态打出来。
//
// 用法：node tools/perf_boot.mjs [url] [超时毫秒]
//   node tools/perf_boot.mjs http://127.0.0.1:8300/fps/ 300000
//
// 采样靠加载页上的提示文字（准备中/生成贴图/布置关卡/载入直升机/编译着色器/拍反射探针/收尾），
// 不往源码里插桩，所以测的就是线上那份构建产物。
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] || 'http://127.0.0.1:8300/fps/';
const limit = Number(process.argv[3] || 300000);
// 采样模式：开 Chrome 的 CPU 采样器，把主线程的时间花在哪些函数上抓出来
const profile = process.argv.includes('--profile');
// 默认强制走独显：这台是双显卡笔记本，Chrome 默认挑了 Intel 集显，
// 不加这个开关测出来的是集显成绩，比用户实际体验还慢一大截。
const gpu = process.env.PERF_GPU || 'd3d11';
const gpuArgs = gpu === 'default'
  ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
  : gpu === 'vulkan'
    ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu']
  : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'];

mkdirSync('shots', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [...gpuArgs, '--window-size=1280,720', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 720 },
});

const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e.stack || e.message).slice(0, 400)));
page.on('console', (m) => logs.push(`${m.type().toUpperCase()} ${m.text().slice(0, 240)}`));

const t0 = Date.now();
let cdp = null;
if (profile) {
  cdp = await page.createCDPSession();
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
}
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
const tHtml = Date.now() - t0;

const phases = [];
const progTimeline = [];
let ready = false;
let readyAt = 0;
let lastKey = '';
let lastNote = '';

while (Date.now() - t0 < limit) {
  const s = await page.evaluate(() => {
    const hud = document.querySelector('.hud');
    const pct = document.querySelector('.hud-load-pct');
    const note = document.querySelector('.hud-load-note');
    return {
      ready: !!window.__dbg?.ready,
      menu: hud?.getAttribute('data-menu') ?? null,
      pct: pct?.textContent?.trim() ?? null,
      note: note?.textContent?.trim() ?? null,
      programs: window.__dbg?.pipeline?.renderer?.info?.programs?.length ?? null,
      calls: window.__dbg?.pipeline?.renderer?.info?.render?.calls ?? null,
    };
  });
  const at = Date.now() - t0;
  // 程序数什么时候涨的：编译是分几个阶段发生的，这条时间线能看出哪一段在编程序
  if (s.programs != null && (progTimeline.length === 0 || progTimeline[progTimeline.length - 1].n !== s.programs)) {
    progTimeline.push({ ms: at, n: s.programs, note: s.note });
  }
  // 阶段以「提示文字」为准；同一句话里的秒数跳动不算新阶段
  const key = s.note ? s.note.replace(/已 \d+ 秒/g, '已 N 秒') : '';
  if (key && key !== lastKey) {
    phases.push({ ms: at, phase: key, pct: s.pct, programs: s.programs });
    lastKey = key;
  }
  if (s.note && s.note !== lastNote) lastNote = s.note;
  if (s.ready) { ready = true; readyAt = at; break; }
  await new Promise((r) => setTimeout(r, 100));
}

const net = await page.evaluate(() => performance.getEntriesByType('resource')
  .map((r) => ({ name: r.name.replace(location.origin, ''), ms: Math.round(r.duration), kb: Math.round((r.transferSize || 0) / 1024) }))
  .sort((a, b) => b.kb - a.kb));
const totalKb = net.reduce((s, r) => s + r.kb, 0);
// 启动分段：源码里用 performance.measure 记的（名字 boot:xxx / sky:xxx）
const measures = await page.evaluate(() => performance.getEntriesByType('measure')
  .map((m) => ({ name: m.name, ms: Math.round(m.duration) })));
const marks = await page.evaluate(() => window.__dbg?.boot?.marks ?? null);
// 贴图每一批的链接耗时和烘图耗时
const texBatches = await page.evaluate(() => window.__dbg?.mats?.stats?.batches ?? null);
// 编译诊断：浏览器有没有并行链接扩展、每个程序多少个 uniform、取表花了多久
const compileStat = await page.evaluate(() => ({
  parallel: window.__dbg?.parallelCompile ?? null,
  stat: window.__dbg?.compileStat ?? null,
  uniforms: (window.__dbg?.pipeline?.renderer?.info?.programs ?? []).map((p) => ({
    name: p.name, u: p.getUniforms().seq.length,
  })),
}));
const total = await page.evaluate(() => Math.round(window.__dbg?.boot?.total ?? 0));
// 再等半秒，让前十几帧都跑出来
await new Promise((r) => setTimeout(r, 700));
// 就绪后第一次真正画到画布的那一帧（后处理链在这里现编）
const firstRenderMs = await page.evaluate(() => window.__dbg?.firstRenderMs ?? null);
const frameTimes = await page.evaluate(() => window.__dbg?.frameTimes ?? null);
// 程序缓存键：两个键逐项比，能定位是哪个参数变了（灯数、贴图、色彩空间……）
const progKeys = await page.evaluate(() => (window.__dbg?.pipeline?.renderer?.info?.programs ?? [])
  .map((p) => ({ name: p.name, key: p.cacheKey })));
// 场景里的材质 → 程序的对应关系：程序数比材质数多，说明有材质各编了一份程序
const matPrograms = await page.evaluate(() => {
  const seen = new Map();
  window.__dbg?.scene?.traverse?.((o) => {
    const m = o.material;
    if (!m) return;
    for (const mm of Array.isArray(m) ? m : [m]) {
      const p = window.__dbg.pipeline.renderer.properties.get(mm).currentProgram;
      const k = p ? p.cacheKey : '(none)';
      const e = seen.get(k) || { n: 0, names: [] };
      e.n++;
      if (e.names.length < 6) e.names.push(o.name || o.type);
      seen.set(k, e);
    }
  });
  return [...seen.entries()].map(([k, v]) => ({ key: k, ...v }));
});
let profileOut = null;
if (profile) {
  const { profile: p } = await cdp.send('Profiler.stop');
  // 自己按「这个函数自己花了多少时间」归并，不用外部工具
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const chains = new Map();
  const total = p.samples.length;
  const dt = (p.endTime - p.startTime) / 1e6;
  for (const s of p.samples) {
    const n = byId.get(s);
    if (!n) continue;
    const f = n.callFrame;
    const key = `${f.functionName || '(匿名)'} @ ${(f.url || '').split('/').pop()}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) || 0) + 1);
    // 调用链：谁调的它，比它自己花多少时间更能说明问题
    const chain = [];
    let id = s, guard = 0;
    while (id !== undefined && guard++ < 8) {
      const nn = byId.get(id);
      if (!nn) break;
      chain.push(nn.callFrame.functionName || '(匿名)');
      id = parent.get(id);
    }
    const ck = chain.slice(0, 5).join(' < ');
    chains.set(ck, (chains.get(ck) || 0) + 1);
  }
  const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 28)
    .map(([k, v]) => `${((v / total) * 100).toFixed(1)}%\t${(v * dt / total).toFixed(2)}s\t${k}`);
  const chainRows = [...chains.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)
    .map(([k, v]) => `${((v / total) * 100).toFixed(1)}%\t${(v * dt / total).toFixed(2)}s\t${k}`);
  profileOut = { totalSamples: total, seconds: +dt.toFixed(1), top: rows, chains: chainRows };
}

const report = {
  url,
  tHtml,
  ready,
  readyAt,
  total,
  firstRenderMs,
  frameTimes,
  profile: profileOut,
  phases,
  progTimeline,
  progKeys: progKeys.slice(-14),
  progKeysAll: progKeys,
  matPrograms,
  measures,
  marks,
  texBatches,
  compileStat,
  resourceCount: net.length,
  totalKb,
  biggest: net.slice(0, 12),
  logs: logs.slice(0, 20),
};

// 同时落盘一份，方便事后对比不同改动之间的启动耗时（stdout 只给人看摘要）
const outFile = process.env.PERF_OUT || '.run/perf-latest.json';
mkdirSync(outFile.replace(/[/\\][^/\\]+$/, ''), { recursive: true });
writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  total,
  phases,
  compileStat: compileStat?.stat ?? compileStat,
  measures,
}, null, 2));

await page.screenshot({ path: 'shots/perf-boot.png' });
const proc = browser.process();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
proc?.kill('SIGKILL');
