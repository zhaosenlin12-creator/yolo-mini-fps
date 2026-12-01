// 跑 dev/ 下的浏览器基准页，把页面里打印的结果抓回来。
//
//   node tools/bench_shell.mjs http://127.0.0.1:5199/dev/shader_bench.html
//
// 默认强制走独显：这台是双显卡笔记本，Chrome 默认挑了 Intel 集显。
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] || 'http://127.0.0.1:5199/dev/shader_bench.html';
const limit = Number(process.argv[3] || 240000);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu',
    '--window-size=1280,720', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('PAGEERROR ' + String(e.stack || e.message).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') errs.push('ERROR ' + m.text().slice(0, 300)); });

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
const t0 = Date.now();
let text = '';
while (Date.now() - t0 < limit) {
  text = await page.evaluate(() => document.getElementById('out')?.textContent ?? '');
  if (text.includes('做完了')) break;
  await new Promise((r) => setTimeout(r, 500));
}
console.log(text);
if (errs.length) console.log('\n--- 错误 ---\n' + errs.slice(0, 10).join('\n'));
const proc = browser.process();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 4000))]);
proc?.kill('SIGKILL');
