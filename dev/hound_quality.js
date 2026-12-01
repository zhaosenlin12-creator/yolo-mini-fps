// 量港口猎犬（/ops/hound.html）的控制台告警和画质自动降级：一条命令给出告警计数、每次降级的时间点、稳态帧率。
// 用法：node dev/hound_quality.js [url]
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] || 'http://127.0.0.1:8300/ops/hound.html';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const warns = new Map();
const drops = [];
const logs = [];
const errors = [];
const t0 = Date.now();
page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
page.on('console', (m) => {
  const text = m.text();
  const ms = Date.now() - t0;
  if (m.type() === 'error') errors.push(text.slice(0, 160));
  if (/dropping quality|quality:auto|\[boot\]|\[render\]/.test(text)) logs.push({ ms, type: m.type(), text: text.slice(0, 140) });
  if (/dropping quality to/.test(text)) drops.push({ ms, text: text.slice(0, 120) });
  if (m.type() !== 'warning' && m.type() !== 'error') return;
  const key = text.split('\n')[0].replace(/\(\d+, \d+-\d+\)/, '(line, col)').slice(0, 90);
  warns.set(key, (warns.get(key) || 0) + 1);
});
await page.goto(url, { waitUntil: 'load', timeout: 90000 });

// 补丁 1（吞 X3595）自测：纯 X3595 的日志应被吞掉，混了 error 的、以及非 Program Info Log 的必须透传
let probing = false;
const probe = [];
page.on('console', (m) => { if (probing) probe.push(m.type() + ': ' + m.text().slice(0, 60)); });
probing = true;
await page.evaluate(() => {
  console.warn('THREE.WebGLProgram: Program Info Log:', '(424, 12-86): warning X3595: gradient instruction used in a loop\n(424, 12-86): warning X3595: gradient instruction used in a loop');
  console.warn('THREE.WebGLProgram: Program Info Log:', 'PROBE-A ERROR: 0:12: boom');
  console.warn('PROBE-B 普通警告');
});
await new Promise((r) => setTimeout(r, 300));
probing = false;

const samples = [];
for (let i = 0; i < 10; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  samples.push(await page.evaluate((ms) => {
    const G = window.__G || {};
    return { ms, q: G.quality && G.quality.name, frames: window.__frames };
  }, Date.now() - t0));
}

const state = await page.evaluate(() => {
  const G = window.__G || {};
  return {
    ready: !!window.__ready,
    frames: window.__frames,
    quality: G.quality && { name: G.quality.name, scale: G.quality.scale, msaa: G.quality.msaa },
    gpu: (() => {
      try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2');
        const d = gl.getExtension('WEBGL_debug_renderer_info');
        return gl.getParameter(d.UNMASKED_RENDERER_WEBGL);
      } catch { return 'n/a'; }
    })(),
  };
});

const fps = await page.evaluate(() => new Promise((resolve) => {
  const t = [];
  const tick = () => { t.push(performance.now()); if (t.length < 121) requestAnimationFrame(tick); else resolve(t); };
  requestAnimationFrame(tick);
}).then((t) => {
  const d = [];
  for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
  d.sort((a, b) => a - b);
  const avg = d.reduce((a, b) => a + b, 0) / d.length;
  return { avgMs: +avg.toFixed(1), p50: +d[d.length >> 1].toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1), fps: +(1000 / avg).toFixed(1) };
}));

console.log(JSON.stringify({ probe, state, fps, samples, logs, drops, warnings: [...warns.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8), errors: errors.slice(0, 5) }, null, 2));
await browser.close();
