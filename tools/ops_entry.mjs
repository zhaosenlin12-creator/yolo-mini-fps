// 构建收尾：把 dist 的入口换成「行动地图」，零号码头本体挪到 /fps/。
// dist 布局：/ = 行动入口页 · /fps/ = 零号码头 · /ops/hound.html = 港口猎犬
// 产物目录可以换（本地启动和桌面版要的是 base=/ 的另一份构建）：设 DIST_DIR=dist-local
import { copyFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';

const DIST = process.env.DIST_DIR || 'dist';
const HUB = 'public/ops/index.html';
for (const f of [`${DIST}/index.html`, HUB]) {
  if (!existsSync(f)) {
    console.error(`[ops] 缺少 ${f}，先跑 vite build`);
    process.exit(1);
  }
}

await mkdir(`${DIST}/fps`, { recursive: true });
await copyFile(`${DIST}/index.html`, `${DIST}/fps/index.html`);
await copyFile(HUB, `${DIST}/index.html`);

// 照片贴图：产物里只留 WebP（游戏请求的就是它）
//   JPG 是 Poly Haven 的原始交付件，留在仓库里当凭证和重新转码的源，不进产物（白占 7.45MB）
//   corrugated_iron_02 没接进游戏，一张也不加载（见 public/assets/README.md 的「状态」），同样不进产物
const polyDir = `${DIST}/assets/tex/polyhaven`;
if (existsSync(polyDir)) {
  for (const set of await readdir(polyDir)) {
    const dir = `${polyDir}/${set}`;
    await readdir(dir).then(async (files) => {
      for (const f of files) {
        if (!f.endsWith('.jpg')) continue;
        await rm(`${dir}/${f}`, { force: true });
      }
    }).catch(() => { /* 不是目录，跳过 */ });
  }
  await rm(`${polyDir}/corrugated_iron_02`, { recursive: true, force: true });
}

// 门户设计层：战区地图页在 /ops/ 下有一份，站点根（/）也有一份 ——
// 根目录那份入口页用相对路径引 portal.css，放在 /ops/ 下的那份用同目录相对路径引
await copyFile('public/ops/portal.css', `${DIST}/portal.css`);

// 皮肤页和行动地图页要用游戏本体同一份人形、皮肤和行动表，直接复制源码，避免维护第二份
for (const [src, dst] of [
  ['src/net/avatar.js', `${DIST}/ops/avatar.js`],
  ['src/meta/characters.js', `${DIST}/ops/characters.js`],
  ['src/meta/missions.js', `${DIST}/ops/missions.js`],
  ['public/ops/portal.css', `${DIST}/ops/portal.css`],
]) {
  if (existsSync(src)) await copyFile(src, dst);
}
console.log(`[ops] ${DIST} 入口页已就位：/ → 行动地图，/fps/ → 零号码头`);
