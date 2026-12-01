// 触屏验收：模拟真实手指操作，量布局、看状态机、看角色有没有动。
// 用法：node tools/mobile_probe.mjs [width] [height] [tag]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = Number(process.argv[2] || 844), H = Number(process.argv[3] || 390);
const tag = process.argv[4] || `${W}x${H}`;
const desk = process.argv[5] === 'desk'; // 桌面端对照：核对这次的改动没有影响鼠标键盘的手感
mkdirSync('shots/mobile', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio', `--window-size=${W},${H}`],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: !desk, hasTouch: !desk });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[err] ${m.text().slice(0, 200)}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${String(e.message).slice(0, 200)}`));
await page.goto('http://127.0.0.1:8300/fps/?lite', { waitUntil: 'load', timeout: 90000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 200; i++) { if (await page.evaluate(() => !!window.__dbg?.ready)) break; await sleep(400); }

// 越出视口、又没被祖先裁掉的元素
const measure = () => page.evaluate(() => {
  const vw = innerWidth, vh = innerHeight, over = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.opacity === '0' || cs.display === 'none') continue;
    let clipped = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const pc = getComputedStyle(p);
      if (pc.overflow !== 'visible' || pc.maskImage !== 'none' || pc.webkitMaskImage !== 'none') { clipped = true; break; }
    }
    if (clipped) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1) {
      over.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} [${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]`);
    }
  }
  const hud = document.querySelector('.hud');
  return {
    vw, vh, scrollW: document.documentElement.scrollWidth, bodyOverflowX: document.body.scrollWidth > vw,
    overCount: over.length, over: over.slice(0, 8),
    menu: hud?.getAttribute('data-menu') ?? null,
    touchMode: hud?.hasAttribute('data-touch'),
    touchShown: !!document.querySelector('.hud:not([data-menu]) .touch'),
    rotateHint: getComputedStyle(document.querySelector('.touch-rotate') || document.body).display,
    state: window.__dbg?.game?.state,
    buttons: [...document.querySelectorAll('.touch-btn')].map((e) => {
      const r = e.getBoundingClientRect();
      return `${e.dataset.k}:${Math.round(r.width)}x${Math.round(r.height)}`;
    }),
  };
});

const tapSel = async (sel) => {
  const r = await page.evaluate((s) => {
    const el = typeof s === 'string' ? document.querySelector(s) : null;
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, sel);
  if (!r) throw new Error(`找不到 ${sel}`);
  await page.touchscreen.tap(r.x, r.y);
};

const out = { tag, W, H };
out.meta = await measure();
await page.screenshot({ path: `shots/mobile/${tag}-1-meta.png` });

// 真实流程：点顶栏的「进入行动」
const started = await page.evaluate(() => {
  const b = document.querySelector('.meta-close');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
if (!started) out.fail = '顶栏没有进入行动按钮';
else if (desk) await page.evaluate(() => { window.__dbg.meta.hide(); window.__dbg.play('waves'); });
else await page.touchscreen.tap(started.x, started.y);
await sleep(1600);
out.playing = await measure();
await page.screenshot({ path: `shots/mobile/${tag}-2-play.png` });

if (out.playing.state === 'playing' && !desk) {
  // 摇杆：按住往上推，角色应该往前走
  const padC = await page.evaluate(() => {
    const r = document.querySelector('.touch-stick').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const p0 = await page.evaluate(() => window.__dbg.game.player.position.toArray().map((v) => +v.toFixed(2)));
  await page.touchscreen.touchStart(padC.x, padC.y);
  await page.touchscreen.touchMove(padC.x, padC.y - 46);
  await sleep(900);
  const p1 = await page.evaluate(() => window.__dbg.game.player.position.toArray().map((v) => +v.toFixed(2)));
  await page.touchscreen.touchEnd();
  out.stick = { from: p0, to: p1, moved: +Math.hypot(p1[0] - p0[0], p1[2] - p0[2]).toFixed(2) };

  // 划屏：横划 140 像素，视角要转
  const yaw0 = await page.evaluate(() => +window.__dbg.game.player.yaw.toFixed(3));
  await page.touchscreen.touchStart(W * 0.45, H * 0.4);
  await page.touchscreen.touchMove(W * 0.45 + 70, H * 0.4);
  await page.touchscreen.touchMove(W * 0.45 + 140, H * 0.4);
  await sleep(300);
  const yaw1 = await page.evaluate(() => +window.__dbg.game.player.yaw.toFixed(3));
  await page.touchscreen.touchEnd();
  out.look = { yaw0, yaw1, turnedDeg: +(((yaw0 - yaw1) * 180) / Math.PI).toFixed(1) };

  // 开火：按住开火键，弹匣要掉
  const mag = () => page.evaluate(() => window.__dbg.game.weapons.rifle.mag);
  const m0 = await mag();
  const fire = await page.evaluate(() => {
    const r = document.querySelector('[data-k=fire]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.touchscreen.touchStart(fire.x, fire.y);
  await sleep(600);
  await page.touchscreen.touchEnd();
  const m1 = await mag();
  out.fire = { before: m0, after: m1, fired: m0 - m1 };
  await page.screenshot({ path: `shots/mobile/${tag}-3-fire.png` });

  // 换弹
  await tapSel('[data-k=reload]');
  await sleep(1400);
  out.reload = { mag: await mag() };

  // 跳：按一下，脚底高度要离开地面
  const y0 = await page.evaluate(() => +window.__dbg.game.player.position.y.toFixed(2));
  await tapSel('[data-k=jump]');
  await sleep(180);
  const y1 = await page.evaluate(() => +window.__dbg.game.player.position.y.toFixed(2));
  out.jump = { y0, y1, up: y1 > y0 + 0.1 };

  // 暂停 → 继续
  await tapSel('[data-k=pause]');
  await sleep(500);
  out.paused = await measure();
  await page.screenshot({ path: `shots/mobile/${tag}-4-pause.png` });
  const resume = await page.evaluate(() => {
    const b = document.querySelector('.hud-btn');
    const r = b?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, text: b.textContent } : null;
  });
  out.resumeBtn = resume;
  if (resume) { await page.touchscreen.tap(resume.x, resume.y); await sleep(900); }
  out.afterResume = await page.evaluate(() => window.__dbg.game.state);
  await page.screenshot({ path: `shots/mobile/${tag}-5-resume.png` });

  // 核心玩法：第一个区域刷出敌人 → 换到练习场，站上射击位打静止靶（射线打中才算通）
  for (let i = 0; i < 40 && !(await page.evaluate(() => window.__dbg.game.soldiers.aliveCount > 0)); i++) await sleep(250);
  out.wave = await page.evaluate(() => ({
    wave: window.__dbg.game.wave,
    soldiers: window.__dbg.game.soldiers.aliveCount,
    zone: window.__dbg.hud.el.zone.textContent,
  }));

  await page.evaluate(() => {
    const g = window.__dbg.game;
    g.request('start', 'range');
    setTimeout(() => {
      g.player.position.set(-9, 0, 16);
      g.player.velocity.set(0, 0, 0);
      g.player.yaw = 0.121;   // 对准 (‑10.2, 6.2) 那块近排静止靶
      g.player.pitch = -0.034;
    }, 60);
  });
  await sleep(1200);
  const fireC = await page.evaluate(() => {
    const r = document.querySelector('[data-k=fire]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  // 三连发：长按连发枪口会往上抬，重新压一下再打（验的是链路，不是精确弹道）
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { const p = window.__dbg.game.player; p.yaw = 0.121; p.pitch = -0.034; });
    await page.touchscreen.touchStart(fireC.x, fireC.y);
    await sleep(500);
    await page.touchscreen.touchEnd();
    await sleep(350);
  }
  out.combat = await page.evaluate(() => {
    const g = window.__dbg.game;
    return {
      mode: g.mode, state: g.state, shots: g.run.shots, hits: g.run.hits,
      kills: g.kills, hp: Math.round(g.player.health), mag: g.weapons.rifle.mag,
    };
  });
  await page.screenshot({ path: `shots/mobile/${tag}-6-combat.png` });
} else if (desk) {
  await page.evaluate(() => window.__dbg.game.pause());
  await sleep(400);
  out.paused = await measure();
  await page.screenshot({ path: `shots/mobile/${tag}-4-pause.png` });
}

out.logs = logs.slice(0, 10);
console.log(JSON.stringify(out, null, 2));
await browser.close();
