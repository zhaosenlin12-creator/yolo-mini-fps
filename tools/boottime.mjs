// 启动耗时时间线：每 250ms 采样一次加载页百分比，直到 ready 或超时
import puppeteer from 'puppeteer-core';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] || 'http://127.0.0.1:8300/fps/';
const limit = Number(process.argv[3] || 90000);
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR ' + (e.stack || e.message).slice(0, 500)));
page.on('console', (m) => logs.push(m.type().toUpperCase() + ' ' + m.text().slice(0, 200)));
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
const tLoad = Date.now() - t0;
const seen = [];
let ready = false, readyAt = 0;
while (Date.now() - t0 < limit) {
  const s = await page.evaluate(() => {
    const pct = document.querySelector('[class*="load"] [class*="pct"], .hud-load__pct');
    return {
      ready: !!window.__dbg?.ready,
      menu: document.querySelector('[data-menu]')?.getAttribute('data-menu') ?? null,
      pct: pct?.textContent ?? null,
    };
  });
  const at = Date.now() - t0;
  const key = s.pct + '|' + s.menu;
  if (!seen.length || seen[seen.length - 1].key !== key) seen.push({ ms: at, key, ready: s.ready });
  if (s.ready) { ready = true; readyAt = at; break; }
  await new Promise((r) => setTimeout(r, 250));
}
console.log(JSON.stringify({ tLoad, ready, readyAt, timeline: seen, logs: logs.slice(0, 12) }, null, 2));
await page.screenshot({ path: 'shots/boot-final.png' });
// 页面里还有没跑完的活（编译着色器）时 close 会拖很久，进程留下来接着占显卡，下一次测量就不准了
const proc = browser.process();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
proc?.kill('SIGKILL');
