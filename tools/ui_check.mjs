// 界面衔接验收：战区地图页（门户）和游戏内浮层是不是一套设计、两级流程通不通。
//
// 用法：node tools/ui_check.mjs [站点根]
//   node tools/ui_check.mjs http://127.0.0.1:8300
//
// 走一遍：门户 → 选玩法 → 选行动 → 部署链接 → 游戏内浮层选中同一场行动。
// 截图落在 shots/ui-*.png，最后把结论打到 stdout。
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = (process.argv[2] || 'http://127.0.0.1:8300').replace(/\/$/, '');

mkdirSync('shots', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu',
    '--ignore-gpu-blocklist', '--force_high_performance_gpu',
    '--window-size=1600,900', '--no-sandbox', '--mute-audio',
  ],
  defaultViewport: { width: 1600, height: 900 },
});

const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack || e.message).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 200)); });

const out = { errors };

// ---------- 门户：战区地图 ----------
await page.goto(base + '/', { waitUntil: 'networkidle2', timeout: 30000 });
await new Promise((r) => setTimeout(r, 1200));
out.portal = await page.evaluate(() => ({
  title: document.title,
  rows: [...document.querySelectorAll('.px-row')].map((r) => ({
    name: r.querySelector('.name')?.textContent,
    sub: r.querySelector('.sub')?.textContent,
    state: r.querySelector('.st')?.textContent,
  })),
  pins: document.querySelectorAll('.mk').length,
  portalCssLoaded: getComputedStyle(document.documentElement).getPropertyValue('--px-brand').trim(),
  root: location.pathname.replace(/(?:ops\/)?(?:index\.html)?$/, ''),
}));
await page.screenshot({ path: 'shots/ui-portal.png' });

// 选「零号码头」：下面应该出三张行动卡
await page.evaluate(() => document.querySelectorAll('.px-row')[1].click());
await new Promise((r) => setTimeout(r, 400));
out.dock = await page.evaluate(() => ({
  briefOn: document.querySelector('#brief')?.classList.contains('on'),
  head: document.querySelector('#b-name')?.textContent,
  cards: [...document.querySelectorAll('#b-missions .px-card')].map((c) => ({
    id: c.dataset.mission,
    name: c.querySelector('.name')?.textContent,
    sel: c.hasAttribute('data-sel'),
    locked: c.hasAttribute('data-locked'),
  })),
  goLabel: document.querySelector('#b-go')?.textContent,
  goDisabled: document.querySelector('#b-go')?.disabled,
}));
await page.screenshot({ path: 'shots/ui-portal-dock.png' });

// 点第二张卡：锁着的要有提示，选中的要换过去
await page.evaluate(() => document.querySelectorAll('#b-missions .px-card')[1].click());
await new Promise((r) => setTimeout(r, 250));
out.cardClick = await page.evaluate(() => ({
  sel: document.querySelector('#b-missions .px-card[data-sel]')?.dataset.mission,
  toast: document.querySelector('#toast')?.textContent,
  toastOn: document.querySelector('#toast')?.hasAttribute('data-on'),
}));
await page.screenshot({ path: 'shots/ui-portal-locked.png' });

// 部署链接应该指向 fps/?mission=<选中的那场>
out.deploy = await page.evaluate(() => {
  const root = location.pathname.replace(/(?:ops\/)?(?:index\.html)?$/, '');
  const sel = document.querySelector('#b-missions .px-card[data-sel]')?.dataset.mission;
  return { root, sel, href: root + 'fps/?mission=' + sel };
});

// 模拟「m01 已通关」：门户和游戏里的浮层都要解锁 m02，并且默认选中它
await page.evaluate(() => {
  localStorage.setItem('dockzero.profile.v1', JSON.stringify({
    coins: 340, unlocked: ['m01', 'm02'], best: { m01: { clears: 1, kills: 12, time: 190, coins: 120 } },
  }));
});
await page.reload({ waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 800));
await page.evaluate(() => document.querySelectorAll('.px-row')[1].click());
await new Promise((r) => setTimeout(r, 300));
out.progress = await page.evaluate(() => ({
  dockState: document.querySelectorAll('.px-row .st')[1]?.textContent,
  cards: [...document.querySelectorAll('#b-missions .px-card')].map((c) => ({
    id: c.dataset.mission, sel: c.hasAttribute('data-sel'), locked: c.hasAttribute('data-locked'),
  })),
  go: document.querySelector('#b-go')?.textContent,
}));
await page.screenshot({ path: 'shots/ui-portal-progress.png' });

// 手机竖屏：行动卡要改成单列、按钮要够大
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
// 切 isMobile 会让 Chrome 重新加载页面，面板回到收起状态，重新点一下零号码头
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => document.querySelectorAll('.px-row')[1].click());
await new Promise((r) => setTimeout(r, 400));
out.mobile = await page.evaluate(() => {
  const grid = document.querySelector('#b-missions');
  const first = document.querySelector('#b-missions .px-card');
  const go = document.querySelector('#b-go');
  return {
    cols: getComputedStyle(grid).gridTemplateColumns,
    cardW: Math.round(first?.getBoundingClientRect().width ?? 0),
    viewportW: innerWidth,
    goH: Math.round(go?.getBoundingClientRect().height ?? 0),
    briefRight: Math.round(document.querySelector('#brief')?.getBoundingClientRect().right ?? 0),
    docScrollW: document.documentElement.scrollWidth,
    bodyScrollW: document.body.scrollWidth,
  };
});
await page.screenshot({ path: 'shots/ui-portal-mobile.png' });
// 回到桌面尺寸继续测游戏内浮层
await page.setViewport({ width: 1600, height: 900 });

// ---------- 游戏内浮层 ----------
// 进度已经写进 localStorage：浮层里 m02 应该也是解锁状态，并且默认选中它
const mission = 'm02';
await page.goto(base + '/fps/?mission=' + mission, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__dbg?.ready === true, { timeout: 180000, polling: 300 });
await new Promise((r) => setTimeout(r, 900));
out.overlay = await page.evaluate(() => ({
  visible: !!document.querySelector('.meta[data-on]'),
  api: window.__dbg?.gpuApi,
  renderer: window.__dbg?.gpu?.name,
  gpuBadge: document.querySelector('.meta-gpu')?.textContent,
  cards: [...document.querySelectorAll('.meta-grid .px-card')].map((c) => ({
    id: c.dataset.id,
    name: c.querySelector('.name')?.textContent,
    sel: c.hasAttribute('data-sel'),
    locked: c.hasAttribute('data-locked'),
  })),
  startDisabled: document.querySelector('[data-act=start]')?.disabled,
  others: [...document.querySelectorAll('.px-nav a')].map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href') })),
  topLink: document.querySelector('.meta-other')?.getAttribute('href'),
  bootTotal: Math.round(window.__dbg?.boot?.total ?? 0),
  programs: window.__dbg?.pipeline?.renderer?.info?.programs?.length,
}));
await page.screenshot({ path: 'shots/ui-overlay.png' });

// 画质快捷切换：点「低」应该把这个设置改掉，选中态跟过去
out.quality = await page.evaluate(() => {
  const before = document.querySelector('.meta-quality [data-cur]')?.textContent;
  document.querySelector('.meta-qbtn[data-q=low]').click();
  const after = document.querySelector('.meta-quality [data-cur]')?.textContent;
  const saved = JSON.parse(localStorage.getItem('dockzero.settings.v1') || '{}');
  return { before, after, savedQuality: saved.quality ?? null };
});
await page.evaluate(() => document.querySelector('.meta-qbtn[data-q=high]').click());

// 核显警示条：把它伪装成 Intel 的 renderer 再渲一次，看警告出不出得来
out.weakWarn = await page.evaluate(() => {
  const meta = window.__dbg.meta;
  const real = meta.gpu;
  meta.gpu = { ...real, weak: true, name: 'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)' };
  meta.show('missions');
  const warn = document.querySelector('.meta-warn');
  const badge = document.querySelector('.meta-gpu');
  const out = {
    warnText: warn?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    badgeText: badge?.textContent,
    badgeWeak: badge?.hasAttribute('data-weak'),
  };
  meta.gpu = real;
  meta.show('missions');
  return out;
});

// 点「开始行动」：浮层收起、进局、打的就是门户里选的那一场。
// headless 拿不到指针锁定，用 input.fake 走和 HUD 菜单同一条 enter() 路径。
out.startFlow = await page.evaluate(async () => {
  window.__dbg.input.fake = true;
  document.querySelector('[data-act=start]').click();
  await new Promise((r) => setTimeout(r, 600));
  return {
    state: window.__dbg.game.state,
    mission: window.__dbg.game.mission.id,
    layout: window.__dbg.game.mission.layout,
    metaVisible: !!document.querySelector('.meta[data-on]'),
  };
});

// 浮层在窄屏上：单列、页签能横向滚、关闭按钮够大
await page.evaluate(() => { window.__dbg.meta.open(); window.__dbg.meta.show('missions'); });
await page.setViewport({ width: 390, height: 844 });
await new Promise((r) => setTimeout(r, 400));
out.overlayMobile = await page.evaluate(() => {
  const grid = document.querySelector('.meta-grid');
  const tabs = document.querySelector('.meta-tabs');
  const close = document.querySelector('.meta-close');
  return {
    cols: getComputedStyle(grid).gridTemplateColumns,
    docScrollW: document.documentElement.scrollWidth,
    tabsScrollW: tabs?.scrollWidth,
    tabsClientW: tabs?.clientWidth,
    closeH: Math.round(close?.getBoundingClientRect().height ?? 0),
  };
});
await page.screenshot({ path: 'shots/ui-overlay-mobile.png' });
await page.setViewport({ width: 1600, height: 900 });

// 浮层里的军械库页也看一眼，别两张皮
await page.evaluate(() => document.querySelector('[data-tab=arsenal]').click());
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: 'shots/ui-arsenal.png' });

console.log(JSON.stringify(out, null, 2));

const proc = browser.process();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
proc?.kill('SIGKILL');
