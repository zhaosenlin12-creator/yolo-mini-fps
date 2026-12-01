// 生成 PWA / 桌面壳用的图标：自己画，不引外部素材。
//
// 用法：node tools/make_icons.mjs
// 产出 public/icons/icon-192.png、icon-512.png、icon-maskable-512.png
// 图形：深色底上一个「零」字靶环 —— 外环是字母 O（Zero），中心的十字准星是狙击镜的准线。
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = 'public/icons';

const svg = (safe) => {
  // safe: 可遮罩图标要留出安全区（内容缩到 80%，四周留白）
  const s = safe ? 0.78 : 1;
  const o = (1 - s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0d1622"/>
      <stop offset="1" stop-color="#05080d"/>
    </linearGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#63d8ff"/>
      <stop offset="1" stop-color="#2f7fd0"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <g transform="translate(${(o * 512).toFixed(1)} ${(o * 512).toFixed(1)}) scale(${s})">
    <circle cx="256" cy="236" r="150" fill="none" stroke="url(#ring)" stroke-width="34"/>
    <circle cx="256" cy="236" r="26" fill="#ffb340"/>
    <g stroke="#ffb340" stroke-width="12" stroke-linecap="round">
      <line x1="256" y1="46" x2="256" y2="86"/>
      <line x1="256" y1="386" x2="256" y2="426"/>
      <line x1="66" y1="236" x2="106" y2="236"/>
      <line x1="406" y1="236" x2="446" y2="236"/>
    </g>
    <text x="256" y="474" text-anchor="middle" font-family="Consolas, monospace" font-size="46"
      letter-spacing="10" fill="#8fb6d8">DOCK ZERO</text>
  </g>
</svg>`;
};

const page = (safe) => `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;padding:0;width:512px;height:512px;overflow:hidden;background:#05080d}</style>
${svg(safe)}`;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--force-device-scale-factor=1'],
});

await mkdir(OUT, { recursive: true });

const shoot = async (safe, size, file) => {
  const p = await browser.newPage();
  await p.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await p.setContent(page(safe), { waitUntil: 'load' });
  // SVG 直接铺满 512，缩到目标尺寸由视口负责
  await p.evaluate((s) => {
    const svgEl = document.querySelector('svg');
    svgEl.setAttribute('width', s);
    svgEl.setAttribute('height', s);
  }, size);
  const buf = await p.screenshot({ type: 'png', omitBackground: false });
  await writeFile(`${OUT}/${file}`, buf);
  await p.close();
  console.log(`[icons] ${OUT}/${file} (${size}x${size}, ${(buf.length / 1024).toFixed(1)} KB)`);
};

await shoot(false, 512, 'icon-512.png');
await shoot(false, 192, 'icon-192.png');
await shoot(false, 256, 'icon-256.png');
await shoot(true, 512, 'icon-maskable-512.png');

await browser.close();
