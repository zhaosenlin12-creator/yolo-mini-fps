// 「战区地图」入口验收：零号码头三个菜单里都要出现、能点、点完到 /ops/index.html
// 用 dev/hud.html 预览页跑，不启动渲染管线（省掉几十秒着色器编译）
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] || 'http://127.0.0.1:5199';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--no-sandbox', '--mute-audio'],
});
const out = {};

async function measure(width, height) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  await page.goto(`${base}/dev/hud.html`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(() => window.__dev, { timeout: 15000 });
  // 预览页底部那条调试面板 z-index 40，桌面「开始」菜单的按钮行正好在它下面，会挡住命中判定
  await page.evaluate(() => { document.getElementById('dev').style.display = 'none'; });

  const menus = {};
  for (const mode of ['start', 'paused', 'dead']) {
    await page.evaluate((m) => window.__dev.showMenu(m, { stats: { mode: 'waves', wave: 2, zones: 1, kills: 9, score: 1350, shots: 60, hits: 31, headshots: 4, time: 187 } }), mode);
    await new Promise((r) => setTimeout(r, 260));
    menus[mode] = await page.evaluate(() => {
      const a = document.querySelector('[data-ref="hub"]');
      const b = a.getBoundingClientRect();
      const peers = [...document.querySelectorAll('.hud-actions > .hud-btn')]
        .filter((el) => !el.hidden)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) };
        });
      const cs = getComputedStyle(a);
      const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return {
        visible: !a.hidden && cs.display !== 'none' && b.width > 0,
        text: a.textContent.trim(),
        href: a.getAttribute('href'),
        box: { w: Math.round(b.width), h: Math.round(b.height) },
        display: cs.display,
        inline: b.top + b.bottom - window.scrollY * 2,
        onScreen: b.top >= 0 && b.bottom <= window.innerHeight && b.left >= 0 && b.right <= window.innerWidth,
        clickable: !!hit && (hit === a || a.contains(hit)),
        peers,
      };
    });
    if (width === 1280) await page.screenshot({ path: `shots/hub-link-${mode}.png` });
  }
  // 点最后一次（阵亡页）的链接，看跳转
  const [nav] = await Promise.all([
    page.waitForNavigation({ timeout: 10000 }).catch(() => null),
    page.click('[data-ref="hub"]'),
  ]);
  await new Promise((r) => setTimeout(r, 900));
  const landed = { url: page.url(), title: await page.title().catch(() => ''), nav: !!nav };
  await page.close();
  return { menus, landed, errs: errs.slice(0, 4) };
}

out.desktop = await measure(1280, 720);
out.mobile = await measure(844, 390);
out.closed = true;
await browser.close();
console.log(JSON.stringify(out, null, 2));
