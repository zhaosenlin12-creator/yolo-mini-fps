// 触屏面板验收：版式（越界、重叠、尺寸）+ 真实手指操作（浮动摇杆、划屏、开火拖动转视角、按键）
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] || 'http://localhost:5399';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--no-sandbox', '--mute-audio'],
});

async function probe(width, height, shot) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await page.goto(`${base}/dev/touch.html`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(() => window.__touch, { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 300));

  const layout = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.touch-btn')].filter((n) => n.offsetParent !== null);
    const boxes = nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return {
        k: n.dataset.k,
        w: Math.round(r.width), h: Math.round(r.height),
        l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom),
        inside: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      };
    });
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) overlaps.push(`${a.k}×${b.k}`);
      }
    }
    const hit = boxes.map((b) => {
      const el = document.elementFromPoint((b.l + b.r) / 2, (b.t + b.b) / 2);
      return el?.dataset?.k === b.k;
    });
    const stick = document.querySelector('.touch-stick');
    return { boxes, overlaps, allHittable: hit.every(Boolean), stickHidden: !stick.hasAttribute('data-on') };
  });

  const client = await page.target().createCDPSession();
  const touch = (type, x, y, id = 1) => client.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y, id, radiusX: 8, radiusY: 8, force: 1 }],
  });

  // 1) 左半屏按下 → 浮动摇杆出现在按下的点，向上推满 → stickY 约 -1
  const sx = Math.round(width * 0.22), sy = Math.round(height * 0.7);
  await touch('touchStart', sx, sy);
  await new Promise((r) => setTimeout(r, 60));
  const stickOn = await page.evaluate(() => {
    const s = document.querySelector('.touch-stick');
    const r = s.getBoundingClientRect();
    return { on: s.hasAttribute('data-on'), x: Math.round(r.left), y: Math.round(r.top) };
  });
  await touch('touchMove', sx, sy - 58);
  await touch('touchMove', sx, sy - 80);
  await new Promise((r) => setTimeout(r, 80));
  const full = await page.evaluate(() => ({ x: +window.__touch.input.stickX.toFixed(2), y: +window.__touch.input.stickY.toFixed(2) }));
  if (shot) await page.screenshot({ path: `shots/touch-stick-${shot}.png` });
  await touch('touchEnd', sx, sy - 80);
  await new Promise((r) => setTimeout(r, 80));
  const released = await page.evaluate(() => ({
    x: window.__touch.input.stickX, y: window.__touch.input.stickY,
    off: !document.querySelector('.touch-stick').hasAttribute('data-on'),
  }));

  // 2) 半推：约 30px 给出 0.3 左右，验证是连续量不是开关
  await touch('touchStart', sx, sy);
  await touch('touchMove', sx, sy - 30);
  await new Promise((r) => setTimeout(r, 60));
  const half = await page.evaluate(() => +window.__touch.input.stickY.toFixed(2));
  await touch('touchEnd', sx, sy - 30);

  // 3) 右半屏划屏 → look 有增量
  await page.evaluate(() => { window.__touch.log.length = 0; });
  await touch('touchStart', Math.round(width * 0.7), Math.round(height * 0.4), 2);
  await touch('touchMove', Math.round(width * 0.7) + 60, Math.round(height * 0.4), 2);
  await touch('touchEnd', 0, 0, 2);
  const lookLog = await page.evaluate(() => window.__touch.log.filter((l) => l.startsWith('look')));

  // 4) 开火键：按住 + 在键上滑动 → Mouse0 按下且出现 look（猎犬那套边打边瞄）
  const fireBox = await page.evaluate(() => {
    const r = document.querySelector('.touch-fire').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await page.evaluate(() => { window.__touch.log.length = 0; });
  await touch('touchStart', fireBox.x, fireBox.y, 3);
  await touch('touchMove', fireBox.x - 40, fireBox.y - 10, 3);
  await touch('touchEnd', 0, 0, 3);
  const fireLog = await page.evaluate(() => window.__touch.log.slice());

  // 5) 辅助键：蹲、喷气
  const tapKey = async (k) => {
    const b = await page.evaluate((key) => {
      const r = document.querySelector(`[data-k="${key}"]`).getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }, k);
    await page.evaluate(() => { window.__touch.log.length = 0; });
    await touch('touchStart', b.x, b.y, 4);
    await touch('touchEnd', 0, 0, 4);
    await new Promise((r) => setTimeout(r, 50));
    return page.evaluate(() => window.__touch.log.slice());
  };
  const crouchLog = await tapKey('crouch');
  const dashLog = await tapKey('dash');

  // 6) 菜单打开时面板收起
  await page.evaluate(() => window.__touch.hud.showMenu({ mode: 'paused' }));
  await new Promise((r) => setTimeout(r, 200));
  const menuHides = await page.evaluate(() => getComputedStyle(document.querySelector('.touch')).display === 'none');
  await page.evaluate(() => window.__touch.hud.showMenu({ mode: 'hidden' }));

  await new Promise((r) => setTimeout(r, 150));
  if (shot) await page.screenshot({ path: `shots/touch-layout-${shot}.png` });
  await page.close();
  return { layout, stickOn, full, released, half, lookLog, fireLog, crouchLog, dashLog, menuHides, errs };
}

const out = {
  phone: await probe(844, 390, 'phone'),
  small: await probe(667, 375, 'small'),
  tablet: await probe(1280, 800, 'tablet'),
};
await browser.close();
console.log(JSON.stringify(out, null, 2));
