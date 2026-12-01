// 联机验收：开两个无头页面，一个开房一个加入，房主开局，检查双方是否互相看到、敌人替身有没有同步。
// 用法：node tools/nettest.mjs [url]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] || 'http://127.0.0.1:8300';
mkdirSync('shots', { recursive: true });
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
// 房主开房
await A.evaluate(() => { window.__dbg.input.fake = true; window.__dbg.lan.host({ name: '队长', mode: 'coop', mission: 'm01' }); });
let code = '';
for (let i = 0; i < 30; i++) {
  code = await A.evaluate(() => window.__dbg.lan.state.code);
  if (code) break;
  await sleep(300);
}
console.log('房间码：', code || '(没开成)', await A.evaluate(() => window.__dbg.lan.state.error));

const B = await open('B', `${base}/fps/?lite&room=${code}`);
for (let i = 0; i < 30; i++) {
  const n = await B.evaluate(() => window.__dbg.lan.state.players.length);
  const na = await A.evaluate(() => window.__dbg.lan.state.players.length);
  if (n >= 2 && na >= 2) break;
  await sleep(400);
}
console.log('A 看到的人：', await A.evaluate(() => window.__dbg.lan.state.players.map((p) => p.name + (p.host ? '(房主)' : ''))));
console.log('B 看到的人：', await B.evaluate(() => window.__dbg.lan.state.players.map((p) => p.name + (p.host ? '(房主)' : ''))));

// 两边都进战场
await B.evaluate(() => { window.__dbg.input.fake = true; window.__dbg.meta.hide(); });
await A.evaluate(() => {
  window.__dbg.meta.hide();
  window.__dbg.lan.start('m01');
  window.__dbg.game.startMission('m01');
});

// 交替推进帧，中间让 WebSocket 有时间收发
for (let round = 0; round < 14; round++) {
  await A.evaluate(() => window.__dbg.frame(8));
  await B.evaluate(() => window.__dbg.frame(8));
  await sleep(120);
}

const snap = async (page) => page.evaluate(() => ({
  state: window.__dbg.game.state,
  mission: window.__dbg.mission.id,
  me: window.__dbg.lan.state.me,
  host: window.__dbg.lan.state.host,
  players: window.__dbg.lan.state.players.length,
  remotes: window.__dbg.session.remotes.size,
  remotePos: [...window.__dbg.session.remotes.values()].map((a) => [+a.target.x.toFixed(1), +a.target.z.toFixed(1)]),
  proxies: window.__dbg.session.proxies ? window.__dbg.session.proxies.map.size : 'host',
  enemiesAlive: window.__dbg.game.soldiers.aliveCount + window.__dbg.game.drones.aliveCount,
  pos: window.__dbg.game.player.position.toArray().map((n) => +n.toFixed(1)),
  hp: Math.round(window.__dbg.game.player.health),
  kills: window.__dbg.game.kills,
}));

console.log('A：', JSON.stringify(await snap(A)));
console.log('B：', JSON.stringify(await snap(B)));

// 让客人开一枪，检查房主那边有没有收到判定
await B.evaluate(() => {
  const g = window.__dbg.game;
  g.player.yaw = 0; g.player.pitch = 0;
  window.__dbg.frame(2);
  window.__dbg.session.sendShot(40);
});
await sleep(400);
await A.evaluate(() => window.__dbg.frame(4));
await sleep(300);

await A.screenshot({ path: 'shots/net_a.png' });
await B.screenshot({ path: 'shots/net_b.png' });

// 清完区域：房主登机撤离，客人应该跟着进撤离演出（不是自己继续打）
await A.evaluate(() => {
  const g = window.__dbg.game;
  g.cleared = g.missionWaves;
  g.startExtraction();
});
for (let i = 0; i < 8; i++) {
  await A.evaluate(() => window.__dbg.frame(6));
  await B.evaluate(() => window.__dbg.frame(6));
  await sleep(120);
}
console.log('撤离同步：', await A.evaluate(() => window.__dbg.game.state), '/', await B.evaluate(() => window.__dbg.game.state));

console.log('错误：', logs.slice(0, 12));
await browser.close();
