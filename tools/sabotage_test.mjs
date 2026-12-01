// 验收：平民误伤扣钱、油桶爆炸、警报箱切断、30 秒援兵、角色换装（撤离小队）
// 用法：node tools/sabotage_test.mjs [base]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] || 'http://127.0.0.1:8300';
mkdirSync('shots', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,800', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1280, height: 800 }, protocolTimeout: 120000,
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${t.slice(0, 180)}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => logs.push(`[reqfail] ${r.url().slice(0, 120)} ${r.failure()?.errorText}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => page.screenshot({ path: `shots/sab-${n}.png` });
const waitFor = (src, ms = 20000) => page.evaluate((body, limit) => new Promise((res) => {
  const f = new Function(`return (${body})`);
  const t0 = performance.now();
  const id = setInterval(() => {
    if (f()) { clearInterval(id); res(true); } else if (performance.now() - t0 > limit) { clearInterval(id); res(false); }
  }, 100);
}), src, ms);

const out = {};
// 每一步单独兜错：某一步挂了也能看到前面已经测出来的结果
const step = async (name, fn, arg) => {
  try { out[name] = arg === undefined ? await page.evaluate(fn) : await page.evaluate(fn, arg); }
  catch (e) { out[name] = { error: String(e.message).slice(0, 160) }; }
  return out[name];
};
await page.goto(`${base}/fps/?lite&mission=m01`, { waitUntil: 'load', timeout: 60000 });
for (let i = 0; i < 260; i++) { if (await page.evaluate(() => !!window.__dbg?.ready)) break; await sleep(500); }
await step('boot', () => ({ ready: !!__dbg.ready, error: __dbg.error ? String(__dbg.error).slice(0, 200) : null }));

await page.evaluate(() => { __dbg.meta.hide(); __dbg.play('waves'); });
await waitFor('__dbg.game.state === "playing"', 20000);
await page.evaluate(() => __dbg.god());

// 1) 场上有几件东西
await step('spawn', () => ({
  civ: __dbg.game.civilians.list.length,
  civVisible: __dbg.game.civilians.list.filter((c) => c.avatar.root.visible).length,
  barrels: __dbg.game.sabotage.barrels.length,
  boxes: __dbg.game.sabotage.boxes.map((b) => ({ zone: b.zone, x: +b.pos.x.toFixed(1), y: +b.pos.y.toFixed(1), z: +b.pos.z.toFixed(1), cut: b.cut })),
}));

// 2) 平民近景（先拍，别打）
await page.evaluate(() => {
  const g = __dbg.game, c = g.civilians.list[0];
  __dbg.view(c.pos.x + 2.4, c.pos.z + 2.4, 0, -6, c.pos.y);
  g.player.yaw = Math.atan2(-(c.pos.x - g.player.position.x), -(c.pos.z - g.player.position.z));
  __dbg.freeze(true);
  __dbg.step(0.4);
  __dbg.frame(1);
});
await shot('0-civilian');

// 3) 平民误伤：金币 -20，弹一次提示，不算击杀
await step('civ', () => {
  const g = __dbg.game, c = g.civilians.list.find((x) => x.alive);
  __dbg.profile.coins = 500;
  g.civilians.hit(c, 999, c.pos.clone().setY(c.pos.y + 1.1), null);
  const notice = document.querySelector('.hud-notice')?.textContent || '';
  return { alive: c.alive, spent: 500 - __dbg.profile.coins, notice, kills: g.kills, score: g.score };
});

// 4) 油桶能被子弹打到（武器射线认它）→ 在桶边放两个敌人引爆，两个都该被炸死
await step('barrelRay', () => {
  const g = __dbg.game, b = g.sabotage.barrels.find((x) => x.alive);
  const hit = g.weapons.hitscan({ x: b.pos.x, y: b.pos.y + 0.5, z: b.pos.z + 3 }, { x: 0, y: 0, z: -1 }, 30);
  return hit ? { kind: hit.enemy?.kind, dist: +hit.dist.toFixed(2), surface: hit.surface } : null;
});
await step('barrel', () => {
  const g = __dbg.game, b = g.sabotage.barrels.find((x) => x.alive);
  g.soldiers.clear();
  const s1 = g.soldiers.place(b.pos.x + 1.0, b.pos.y, b.pos.z, 1, {});
  const s2 = g.soldiers.place(b.pos.x - 1.2, b.pos.y, b.pos.z + 0.4, 1, {});
  const before = g.soldiers.active.filter((s) => s.alive).length;
  g.sabotage.detonate(b);
  return { before, after: g.soldiers.active.filter((s) => s.alive).length, aliveBarrel: b.alive, placed: !!s1 && !!s2 };
});
await sleep(300);

// 5) 油桶近景
await page.evaluate(() => {
  const g = __dbg.game, b = g.sabotage.barrels.find((x) => x.alive);
  __dbg.view(b.pos.x, b.pos.z + 3.2, 0, -7, b.pos.y);
  __dbg.freeze(true);
  __dbg.step(0.1);
  __dbg.frame(1);
});
await shot('1-barrel');

// 6) 警报箱：走到箱子 2.4 米外，应出「按 F 切断」提示；按 F 切断
const box = (out.spawn.boxes || []).find((b) => b.zone === 'yard') || (out.spawn.boxes || [])[0] || { x: 0, y: 0, z: 0 };
await step('alarmBox', async (b) => {
  const g = __dbg.game;
  __dbg.view(b.x + 1.2, b.z + 1.2, 0, -4, b.y);
  g.player.yaw = Math.atan2(-(b.x - g.player.position.x), -(b.z - g.player.position.z));
  __dbg.step(0.05);
  __dbg.frame(1);
  const prompt = document.querySelector('.hud-prompt');
  const shown = prompt?.hasAttribute('data-on') ? prompt.textContent : '';
  const near = !!g.sabotage.nearBox(g.player.position);
  return { shown, near, cutBefore: g.sabotage.boxes.find((x) => Math.abs(x.pos.x - b.x) < 0.5)?.cut };
}, box);
await shot('2-alarmbox-prompt');
await step('alarmCut', () => {
  const g = __dbg.game;
  const before = g.sabotage.boxes.filter((b) => b.cut).length;
  __dbg.tap('KeyF', 40);
  __dbg.step(0.05);
  __dbg.frame(1);
  return { cutBefore: before, cutAfter: g.sabotage.boxes.filter((b) => b.cut).length, prompt: document.querySelector('.hud-prompt')?.textContent || '' };
});
await shot('2b-alarmbox-cut');

// 7) 警报 → 倒计时 → 援兵从两处门进场（把倒计时拨到 0.3 秒，别真等半分钟）
await step('reinforce', async () => {
  const g = __dbg.game;
  g.soldiers.clear();
  g.alarmZones.clear();
  const before = g.soldiers.active.filter((s) => s.alive).length;
  g.onSpotted({ zone: 'warehouse', pos: { x: 0, y: 0, z: -25 } });
  __dbg.step(0.2);
  __dbg.frame(1);
  const state1 = g.alarm.state;
  const hud = document.querySelector('.hud-alarm');
  const hudText = hud?.textContent.replace(/\s+/g, ' ').trim();
  // 从两处门进来的人应该分在两个门口附近
  g.alarm.t = 0.2;
  __dbg.step(0.5);
  const after = g.soldiers.active.filter((s) => s.alive).length;
  const near = g.soldiers.active.filter((s) => s.alive).map((s) => [+s.pos.x.toFixed(1), +s.pos.z.toFixed(1)]);
  return { before, state1, hudOn: hud?.hasAttribute('data-on'), hudText, after, near, state2: g.alarm.state };
});
await shot('3-reinforce');

// 8) 倒计时里切断警报箱 → 援兵取消（用办公楼那口箱子）
await step('cancel', async () => {
  const g = __dbg.game;
  const b = g.sabotage.boxes.find((x) => x.zone === 'office') || g.sabotage.boxes.find((x) => !x.cut);
  g.alarm.state = 'idle';
  g.alarmZones.clear();
  g.onSpotted({ zone: 'office', pos: { x: 0, y: 1.1, z: -40 } });
  __dbg.step(0.2);
  const t0 = g.alarm.t;
  __dbg.view(b.pos.x + 1.2, b.pos.z + 1.2, 0, -6, b.pos.y);
  __dbg.step(0.05);
  __dbg.tap('KeyF', 40);
  __dbg.step(0.05);
  return { t0: +t0.toFixed(1), state: g.alarm.state, cut: b.cut, cutT: +g.alarm.cutT.toFixed(1) };
});

// 9) 角色：买一套 → 撤离小队换装 → 真的走一遍登机演出
await step('squad', () => {
  const p = __dbg.profile;
  p.coins = 9999;
  const bought = p.buyChar('gilded');
  return { bought, char: p.char, looks: p.squadLooks().map((c) => ({ id: c.id, body: c.look.body.toString(16) })), two: p.squadLooks().length, saved: JSON.parse(localStorage.getItem('dockzero.profile.v1') || '{}').char };
});
await step('squadApplied', () => {
  const g = __dbg.game, p = __dbg.profile;
  g.extraction.start(__dbg.player, ['阿豪', '老周'], p.squadLooks());
  g.state = 'extract';
  __dbg.step(2.0); // gather 段走完，镜头已经到停机坪侧面
  __dbg.freeze(true);
  __dbg.frame(1);
  return g.extraction.squad.map((a) => ({ torso: a.torso.material.color.getHexString(), name: a.nameText }));
});
await shot('4-squad');

// 10) 角色页
await page.evaluate(() => {
  const g = __dbg.game;
  g.state = 'paused';
  g.extraction.reset();
  __dbg.meta.open();
  __dbg.meta.show('chars');
});
await sleep(400);
await step('charsPage', () => ({
  cards: document.querySelectorAll('.char-item').length,
  sel: document.querySelector('.char-item[data-sel] .char-meta b')?.textContent,
  title: document.querySelector('.char-panel .ars-title b')?.textContent,
  btn: document.querySelector('.char-panel .meta-btn[data-primary]')?.textContent?.trim(),
}));
await shot('5-charspage');

out.logs = logs.slice(0, 12);
console.log(JSON.stringify(out, null, 2));
await browser.close();
