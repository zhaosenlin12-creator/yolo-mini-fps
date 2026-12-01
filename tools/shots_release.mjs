// 发布用截图：给官网「学生作品」卡片和 README 用的三张图。
//
// 用法：node tools/shots_release.mjs [站点根]
//   node tools/shots_release.mjs http://127.0.0.1:8399/zero
// 产出：shots/release-portal.webp、release-game.webp、release-chars.webp
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = (process.argv[2] || 'http://127.0.0.1:8399/zero').replace(/\/$/, '');

mkdirSync('shots', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu',
    '--ignore-gpu-blocklist', '--force_high_performance_gpu',
    '--window-size=1280,720', '--no-sandbox', '--mute-audio',
  ],
  defaultViewport: { width: 1280, height: 720 },
});

const page = await browser.newPage();
const shot = async (name) => {
  await page.screenshot({ path: `shots/release-${name}.webp`, type: 'webp', quality: 88 });
  console.log(`[shots] shots/release-${name}.webp`);
};

// 1. 战区地图（行动入口）
await page.goto(base + '/', { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, 2500));
await shot('portal');

// 2. 游戏内画面：进游戏 → 开始实战 → 走两步
await page.goto(base + '/fps/', { waitUntil: 'domcontentloaded', timeout: 60000 });
for (let i = 0; i < 120; i++) {
  const ready = await page.evaluate(() => !!window.__dbg?.ready).catch(() => false);
  if (ready) break;
  await new Promise((r) => setTimeout(r, 500));
}
await new Promise((r) => setTimeout(r, 1200));
// headless 拿不到指针锁定，走和 HUD 菜单同一条 input.fake 路径进局
await page.evaluate(() => {
  window.__dbg.input.fake = true;
  document.querySelector('[data-act=start]')?.click();
});
await new Promise((r) => setTimeout(r, 2500));
// 往前看一眼，让画面里有点内容而不是正对墙
await page.keyboard.down('KeyW');
await new Promise((r) => setTimeout(r, 1200));
await page.keyboard.up('KeyW');
await page.mouse.move(640, 360);
await page.mouse.move(760, 350, { steps: 12 });
await new Promise((r) => setTimeout(r, 900));
await shot('game');

// 3. 作战人员库
await page.goto(base + '/ops/chars.html', { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, 3000));
await shot('chars');

await browser.close();
