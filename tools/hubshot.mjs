// 入口页截图：可指定窗口尺寸，用来检查不同比例下的排布
import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://127.0.0.1:8300/';
const out = process.argv[3] || 'shots/hub.png';
const w = Number(process.argv[4] || 1280), h = Number(process.argv[5] || 720);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--no-sandbox', '--mute-audio'], defaultViewport: { width: w, height: h } });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await new Promise((r) => setTimeout(r, 3500));
await page.screenshot({ path: out });
console.log(JSON.stringify({ w, h, errs }));
await browser.close();
