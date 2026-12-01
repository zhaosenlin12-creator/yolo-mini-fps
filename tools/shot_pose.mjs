// 固定机位截图：把玩家摆到指定位置和朝向，截一张图。
// 用来做改动前后的画面比对（同一个机位、同一套参数，比对才有意义）。
//
// 用法：
//   node tools/shot_pose.mjs --url=http://127.0.0.1:8399/zero/fps/ --out=shots/webp --poses=tools/poses.json
//
// poses.json 是一个数组，每项 { name, pos:[x,y,z], yaw, pitch, frames }
// yaw=0 朝 -Z（北），yaw=-PI/2 朝 +X（东）。
import puppeteer from 'puppeteer-core';
import { mkdirSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (n, d) => {
  const hit = args.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(n.length + 3) : d;
};

const URL = arg('url', 'http://127.0.0.1:8399/zero/fps/');
const OUT = arg('out', 'shots/pose');
const POSES = JSON.parse(readFileSync(arg('poses', 'tools/poses.json'), 'utf8')).poses;
const W = Number(arg('width', '1280'));
const H = Number(arg('height', '720'));

mkdirSync('shots', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: [
    '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu',
    '--ignore-gpu-blocklist', '--force_high_performance_gpu',
    `--window-size=${W},${H}`, '--no-sandbox', '--mute-audio',
  ],
  defaultViewport: { width: W, height: H },
});

const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.message).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 160)); });

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
for (let i = 0; i < 240; i++) {
  if (await page.evaluate(() => !!window.__dbg?.ready).catch(() => false)) break;
  await new Promise((r) => setTimeout(r, 500));
}

// 进局（headless 拿不到指针锁定，走 HUD 菜单同一条 input.fake 路径）
await page.evaluate(() => {
  window.__dbg.input.fake = true;
  document.querySelector('[data-act=start]')?.click();
});
await new Promise((r) => setTimeout(r, 2500));

const shots = [];
for (const p of POSES) {
  await page.evaluate((pose) => {
    const g = window.__dbg.game;
    g.player.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    g.player.velocity.set(0, 0, 0);
    g.player.yaw = pose.yaw;
    g.player.pitch = pose.pitch ?? 0;
  }, p);
  // 走几帧：位置改了以后要重新算碰撞和相机
  const frames = p.frames ?? 12;
  for (let i = 0; i < frames; i++) {
    await page.evaluate(() => window.__dbg.frame(1, 1 / 60));
  }
  const file = `${OUT}-${p.name}.png`;
  await page.screenshot({ path: file });
  shots.push(file);
  console.log(`[pose] ${file}`);
}

console.log(JSON.stringify({ shots, errors: errors.slice(0, 10) }));

const proc = browser.process();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
proc?.kill('SIGKILL');
