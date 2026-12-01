// 对战模式验收：房主开房（mode=pvp），客人加入，双双开局。
// 检查三件事：一、对战里不刷人机；二、房主的子弹能打到客人身上；三、打掉之后击杀记在自己头上。
// 用法：node tools/pvptest.mjs [url]
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] || 'http://127.0.0.1:8300';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1100,720', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1100, height: 720 },
});

const logs = [];
async function open(tag, url) {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[${tag}][pageerror] ${e.message}`));
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => !!window.__dbg?.ready)) break;
    await sleep(500);
  }
  return page;
}

const A = await open('A', `${base}/fps/?lite`);
await A.evaluate(() => { window.__dbg.input.fake = true; window.__dbg.lan.host({ name: '队长', mode: 'pvp', mission: 'm01' }); });
let code = '';
for (let i = 0; i < 30; i++) {
  code = await A.evaluate(() => window.__dbg.lan.state.code);
  if (code) break;
  await sleep(300);
}
if (!code) { console.log('开房失败：', await A.evaluate(() => window.__dbg.lan.state.error)); await browser.close(); process.exit(1); }
console.log('房间码：', code);

const B = await open('B', `${base}/fps/?lite&room=${code}`);
for (let i = 0; i < 30; i++) {
  if (await A.evaluate(() => window.__dbg.lan.state.players.length >= 2)) break;
  await sleep(400);
}
console.log('房间模式：', await A.evaluate(() => window.__dbg.lan.state.mode), '/ 人数：', await A.evaluate(() => window.__dbg.lan.state.players.length));

await B.evaluate(() => { window.__dbg.input.fake = true; window.__dbg.meta.hide(); });
await A.evaluate(() => { window.__dbg.meta.hide(); window.__dbg.lan.start('m01'); window.__dbg.game.startMission('m01'); });

for (let i = 0; i < 40; i++) {
  const ok = await A.evaluate(() => window.__dbg.game.state === 'playing' && window.__dbg.session.remotes.size > 0);
  if (ok) break;
  await sleep(250);
}
console.log('A：', await A.evaluate(() => ({ state: window.__dbg.game.state, pvp: window.__dbg.session.pvp, enemies: window.__dbg.game.soldiers.aliveCount + window.__dbg.game.drones.aliveCount, remotes: window.__dbg.session.remotes.size })));
console.log('B：', await B.evaluate(() => ({ state: window.__dbg.game.state, pvp: window.__dbg.session.pvp, enemies: window.__dbg.game.soldiers.aliveCount + window.__dbg.game.drones.aliveCount })));

// 房主瞄着客人的方位连打三枪（把替身摆到正前方，免得射线撞墙）
const shots = await A.evaluate(() => {
  const g = window.__dbg.game, s = window.__dbg.session;
  const a = [...s.remotes.values()][0];
  const out = [];
  for (let i = 0; i < 4; i++) {
    // 摆位：正前方 6 米、和玩家同高
    const f = new (a.position.constructor)(0, 0, -1).applyQuaternion(g.camera.quaternion).setY(0).normalize();
    a.position.copy(g.player.position).addScaledVector(f, 6);
    a.target.copy(a.position);
    a.alive = true;
    const eye = g.player.eye.clone();
    const dir = a.position.clone().setY(a.position.y + 0.9).sub(eye).normalize();
    const hit = g.weapons.hitscan(eye, dir, 320);
    if (!hit || !hit.enemy) { out.push('no-hit'); continue; }
    const r = g.weapons.strike(hit, 40, dir);
    out.push({ kind: hit.enemy.kind, part: hit.enemy.part, killed: !!r.killed });
  }
  return { out, kills: s.pvpKills };
});
console.log('房主开枪：', JSON.stringify(shots));

await sleep(1200);
console.log('B 血量：', await B.evaluate(() => Math.round(window.__dbg.game.player.health)), '/ 存活：', await B.evaluate(() => window.__dbg.game.player.alive));
console.log('A 计分：', await A.evaluate(() => ({ kills: window.__dbg.session.pvpKills, room: window.__dbg.lan.state.players.map((p) => `${p.name}:${p.kills}`) })));

// 阵亡 → 五秒后复活
await sleep(6000);
console.log('B 复活：', await B.evaluate(() => ({ alive: window.__dbg.game.player.alive, hp: Math.round(window.__dbg.game.player.health), state: window.__dbg.game.state })));

console.log('错误：', logs.slice(0, 6));
await browser.close();
