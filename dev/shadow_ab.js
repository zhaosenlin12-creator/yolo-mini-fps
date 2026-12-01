// 港口猎犬的截图与像素对比：改的是内联 three.js 的着色器，只能靠图像验收。
//   node dev/shadow_ab.js shot <url> <out.png>        截一张（固定 1280×720、等 __ready 再停 2.5 秒）
//   node dev/shadow_ab.js diff <a.png> <b.png> [y0] [y1]   逐像素比，输出差异像素数、最大差、平均差
// 用法示例：同一个 URL 连拍两张得到「同版本噪声」，再和改后的图比；下半屏是地面和阴影，噪声最小。
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function shot(url, out) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio'],
    defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__ready === true', { timeout: 120000 });
  await new Promise((r) => setTimeout(r, 2500));
  await page.screenshot({ path: out });
  console.log(JSON.stringify({ out, errors: errors.slice(0, 4) }));
  await browser.close();
}

async function diff(a, b, y0 = 0, y1 = Infinity) {
  const load = async (p) => (await sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
  const A = await load(a), B = await load(b);
  if (A.info.width !== B.info.width || A.info.height !== B.info.height) throw new Error('尺寸不同，没法比');
  const W = A.info.width, H = Math.min(y1, A.info.height);
  let pix = 0, max = 0, sum = 0, n = 0;
  for (let y = y0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let d = 0;
      for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(A.data[i + k] - B.data[i + k]));
      if (d > 0) pix++;
      if (d > max) max = d;
      sum += d;
      n++;
    }
  }
  console.log(JSON.stringify({ rows: [y0, H], pixels: n, diffPixels: pix, pct: +(100 * pix / n).toFixed(1), maxDiff: max, meanDiff: +(sum / n).toFixed(3) }));
}

const [mode, a, b, c, d] = process.argv.slice(2);
if (mode === 'shot') await shot(a, b);
else if (mode === 'diff') await diff(a, b, c ? +c : 0, d ? +d : Infinity);
else console.log('用法：shot <url> <out.png> | diff <a.png> <b.png> [y0] [y1]');
