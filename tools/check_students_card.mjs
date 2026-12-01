// 验收「零号码头」卡片在官网学生作品页里的样子。
//
// 用法：node tools/check_students_card.mjs [--url=https://codebn.cn/students.html]
//
// 做法：把线上 students.html 的响应替换成打好卡片的版本（deploy/codebn-site/students.patched.html），
// 页面本身、样式、脚本还是线上那套，所以看到的就是上线后的效果。
// 产出：shots/students-card.png、shots/students-card-page.png
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const args = process.argv.slice(2);
const arg = (name, def) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};
// 默认打线上；传 --url 可以打本地 nginx 复刻站点（截图和安装包都在本地，
// 能连图片一起看，不用来回等线上 404）
const PAGE = arg('url', 'https://codebn.cn/students.html');
const PATCHED = 'deploy/codebn-site/students.patched.html';

if (!existsSync(PATCHED)) {
  console.error(`[card] 找不到 ${PATCHED}，先跑 node tools/inject_students_card.mjs --fetch --out ${PATCHED}`);
  process.exit(1);
}
const patched = readFileSync(PATCHED, 'utf8');
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)/.test(PAGE);
// 打本地复刻站点时另存一套截图，别覆盖线上那次的
const SHOT = LOCAL ? 'shots/students-card-local' : 'shots/students-card';

mkdirSync('shots', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--window-size=1600,1000', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1600, height: 1000 },
});

const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack || e.message).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 160)); });

// 把线上页面的响应换成打过卡片的版本
await page.setRequestInterception(true);
page.on('request', (req) => {
  if (req.url().split('?')[0] === PAGE) {
    req.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: patched });
  } else {
    req.continue();
  }
});

await page.goto(PAGE, { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, 1500));

const card = await page.evaluate(() => {
  const el = document.querySelector('article[aria-label="零号码头 DOCK ZERO"]');
  if (!el) return null;
  el.scrollIntoView({ block: 'center' });
  const q = (s) => el.querySelector(s);
  const imgs = [...el.querySelectorAll('.st-card__slide')];
  return {
    found: true,
    dataHref: el.getAttribute('data-href'),
    badge: q('.st-card__badge')?.textContent.trim(),
    label: q('.st-card__label')?.textContent.trim(),
    title: q('.st-card__title')?.textContent.trim(),
    open: !!q('.st-card__open'),
    actions: [...el.querySelectorAll('.st-card__actions a')].map((a) => ({
      text: a.textContent.trim(),
      href: a.getAttribute('href'),
      download: a.getAttribute('download'),
      target: a.getAttribute('target'),
    })),
    note: q('.st-card__note')?.textContent.trim(),
    slides: imgs.length,
    dots: el.querySelectorAll('.st-card__dot').length,
    imgSrcs: imgs.map((i) => i.getAttribute('src')),
    inStudentsSection: !!el.closest('#students'),
    indexInStudents: [...document.querySelectorAll('#students .st-card')].indexOf(el),
    totalStudents: document.querySelectorAll('#students .st-card').length,
  };
});

await new Promise((r) => setTimeout(r, 800));

// 截图前先等图片（线上还没传图时会 404，属于预期）
await page.evaluate(() => {
  const el = document.querySelector('article[aria-label="零号码头 DOCK ZERO"]');
  el?.scrollIntoView({ block: 'center' });
});
await new Promise((r) => setTimeout(r, 600));

const el = await page.$('article[aria-label="零号码头 DOCK ZERO"]');
if (el) await el.screenshot({ path: `${SHOT}.png` });
await page.screenshot({ path: `${SHOT}-page.png` });

// 轮播能切吗
const slideSwitch = await page.evaluate(async () => {
  const card = document.querySelector('article[aria-label="零号码头 DOCK ZERO"]');
  const dots = card.querySelectorAll('.st-card__dot');
  if (dots.length < 2) return { ok: false, reason: '没有轮播点' };
  dots[1].click();
  await new Promise((r) => setTimeout(r, 300));
  const active = [...card.querySelectorAll('.st-card__slide')].findIndex((s) => s.classList.contains('is-active'));
  return { ok: active === 1, activeIndex: active, dotActive: [...dots].findIndex((d) => d.classList.contains('is-active')) };
});

// 卡片上的链接能不能正常下载（只看请求头，不真的下 140MB）
const linkStatus = await page.evaluate(async () => {
  const out = [];
  for (const a of document.querySelectorAll('article[aria-label="零号码头 DOCK ZERO"] .st-card__download')) {
    try {
      const r = await fetch(a.getAttribute('href'), { method: 'HEAD' });
      out.push({ href: a.getAttribute('href'), status: r.status, len: r.headers.get('content-length') });
    } catch (e) {
      out.push({ href: a.getAttribute('href'), status: 'ERR', len: null });
    }
  }
  return out;
});

console.log(JSON.stringify({ card, slideSwitch, linkStatus, errors }, null, 2));

const proc = browser.process();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
proc?.kill('SIGKILL');
