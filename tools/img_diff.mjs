// 两张截图逐像素比对：换渲染后端之后画面有没有变。
//
// 用法：node tools/img_diff.mjs shots/play-final-d3d11.png shots/play-final-vulkan.png [输出名]
//
// 输出：平均通道差、差异超过阈值的像素占比、差异包围盒，以及一张放大差异的可视化图。
// 注意：两张图如果游戏内时间不同步，移动中的敌人和雨滴会造成局部差异，
// 所以除了全局数字，还要看「差异包围盒」集中在画面的哪一块。
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// 传 http 地址最省事：先切到同源页面，图片画进 canvas 才不会被跨源污染
const a = process.argv[2] || 'http://127.0.0.1:8300/_diff/a.png';
const b = process.argv[3] || 'http://127.0.0.1:8300/_diff/b.png';
const sameOriginPage = new URL(a).origin + '/ops/portal.css';
const out = process.argv[4] || 'shots/play-diff.png';

mkdirSync('shots', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--allow-file-access-from-files'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
await page.goto(sameOriginPage);

const toUrl = (p) => p;
const result = await page.evaluate(async ({ ua, ub }) => {
  const load = (src) => new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error('load fail ' + src));
    img.src = src;
  });
  const [ia, ib] = await Promise.all([load(ua), load(ub)]);
  const w = Math.min(ia.naturalWidth, ib.naturalWidth);
  const h = Math.min(ia.naturalHeight, ib.naturalHeight);
  const read = (img) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, w, h);
  };
  const da = read(ia), db = read(ib);
  const A = da.data, B = db.data;
  let sum = 0, max = 0, over8 = 0, over32 = 0;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  // 差异超过 32 的像素算「明显不同」，用来圈出差异区域
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const dr = Math.abs(A[i] - B[i]);
      const dg = Math.abs(A[i + 1] - B[i + 1]);
      const dbl = Math.abs(A[i + 2] - B[i + 2]);
      const d = Math.max(dr, dg, dbl);
      sum += dr + dg + dbl;
      if (d > max) max = d;
      if (d > 8) over8++;
      if (d > 32) {
        over32++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  // 差异可视化：把差异放大成红，整体压暗
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const outImg = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
      const base = (A[i] + A[i + 1] + A[i + 2]) / 3;
      outImg.data[i] = Math.min(255, base * 0.25 + d * 4);
      outImg.data[i + 1] = Math.min(255, base * 0.25);
      outImg.data[i + 2] = Math.min(255, base * 0.25);
      outImg.data[i + 3] = 255;
    }
  }
  g.putImageData(outImg, 0, 0);
  const png = c.toDataURL('image/png');
  return {
    w, h,
    meanAbs: +(sum / (w * h * 3)).toFixed(3),
    maxAbs: max,
    pctOver8: +((over8 / (w * h)) * 100).toFixed(2),
    pctOver32: +((over32 / (w * h)) * 100).toFixed(2),
    bbox: maxX >= 0 ? { minX, minY, maxX, maxY, w: maxX - minX + 1, h: maxY - minY + 1 } : null,
    png,
  };
}, { ua: toUrl(a), ub: toUrl(b) });

const buf = Buffer.from(result.png.split(',')[1], 'base64');
const { writeFileSync } = await import('node:fs');
writeFileSync(out, buf);
delete result.png;
console.log(JSON.stringify({ a, b, out, ...result }, null, 2));
await browser.close();
