// 入口页交互验收：选行动 → 出简报 → 部署跳转
import puppeteer from 'puppeteer-core';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] || 'http://127.0.0.1:5288/ops/index.html';
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--use-angle=d3d11', '--no-sandbox', '--mute-audio'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 160)); });
await page.goto(base, { waitUntil: 'load', timeout: 60000 });
await new Promise((r) => setTimeout(r, 3500));

const out = { rows: await page.$$eval('.row .name', (e) => e.map((x) => x.textContent.trim())) };

// 点第二条（零号码头）
await page.evaluate(() => document.querySelectorAll('.row')[1].click());
await new Promise((r) => setTimeout(r, 500));
out.afterClick = await page.evaluate(() => ({
  briefOn: document.querySelector('.brief').classList.contains('on'),
  name: document.querySelector('#b-name').textContent,
  code: document.querySelector('#b-code').textContent,
  meta: document.querySelector('#b-meta').textContent.replace(/\s+/g, ' ').trim(),
  rowOn: !!document.querySelector('.row.on'),
  mkOn: !!document.querySelector('.mk.on'),
}));
await page.screenshot({ path: 'shots/hub-brief.png' });

// Esc 收起
await page.keyboard.press('Escape');
await new Promise((r) => setTimeout(r, 400));
out.afterEsc = await page.evaluate(() => document.querySelector('.brief').classList.contains('on'));

// 数字键 1 选第一个，再点部署
await page.keyboard.press('1');
await new Promise((r) => setTimeout(r, 300));
await Promise.all([page.waitForNavigation({ timeout: 8000 }).catch(() => null), page.click('#b-go')]);
await new Promise((r) => setTimeout(r, 1500));
out.deployedTo = page.url();
out.errs = errs.slice(0, 4);
console.log(JSON.stringify(out, null, 2));
await browser.close();
