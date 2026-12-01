// 照片贴图改格式的等价性验收：WebP 版和原来的 JPG 版，同机位各截一张图比像素。
//
// 用法：node tools/photo_ab.mjs
//
// 做法：
//   1. 从 dist 复制一份 dist-jpg：把仓库里的 JPG 放回去，再把产物里的 `_1k.webp` 改成 `_1k.jpg`
//      （只改产物，不动源码），得到一个「还在用原 JPG」的对照版本
//   2. 三个机位各截三张：JPG 版、WebP 版、WebP 版再跑一次
//   3. 比两对：JPG↔WebP 是要看的差异，WebP↔WebP 是同一版本两次运行的噪声基线
//      差异不高于噪声基线，就说明换格式在画面上看不出来
//
// 画面里的雨丝、倒影是按时间动的，两次运行本来就会有差别，所以一定要有基线这一对。
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const POSES = JSON.parse(readFileSync('tools/poses.json', 'utf8')).poses;
const OUT = '.run/ab';
const WEBP_PORT = 8401;
const JPG_PORT = 8402;
const SHOT_PORT = 8403;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
};

const serve = (root, port, prefix = '/') =>
  new Promise((ok) => {
    const s = createServer((req, res) => {
      let url = decodeURIComponent((req.url || '/').split('?')[0]);
      if (!url.startsWith(prefix)) { res.writeHead(404).end(); return; }
      let rel = url.slice(prefix.length);
      if (rel === '' || rel.endsWith('/')) rel += 'index.html';
      const file = join(root, rel);
      if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' });
      createReadStream(file).pipe(res);
    });
    s.listen(port, '127.0.0.1', () => ok(s));
  });

// ---- 1. 做一份「还在用 JPG」的对照产物 ----
mkdirSync(OUT, { recursive: true });
const JPG_DIST = join(OUT, 'dist-jpg');
cpSync('dist', JPG_DIST, { recursive: true });
const polySrc = 'public/assets/tex/polyhaven';
for (const set of readdirSync(polySrc)) {
  for (const f of readdirSync(join(polySrc, set))) {
    if (!f.endsWith('.jpg')) continue;
    const dst = join(JPG_DIST, 'assets', 'tex', 'polyhaven', set);
    mkdirSync(dst, { recursive: true });
    writeFileSync(join(dst, f), readFileSync(join(polySrc, set, f)));
  }
}
// 产物里的图片地址从 `.webp` 换成 `.jpg`：源码不动，只改这一次性的对照产物
let patched = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!p.endsWith('.js')) continue;
    const t = readFileSync(p, 'utf8');
    // 打包后是一个模板字符串：`${路径}.webp`
    const out = t.replace(/`\$\{[^}]+\}\.webp`/g, (m) => m.replace('.webp`', '.jpg`'));
    if (out === t) continue;
    writeFileSync(p, out);
    patched++;
  }
};
walk(JPG_DIST);
console.log(`[ab] 对照产物 ${JPG_DIST}（改了 ${patched} 个 js 的图文件后缀）`);
if (!patched) {
  console.error('[ab] 没找到 .webp 的地址，说明产物结构变了，比对作废');
  process.exit(1);
}

// ---- 2. 起服务器 ----
const s1 = await serve('dist', WEBP_PORT, '/zero/');
const s2 = await serve(JPG_DIST, JPG_PORT, '/zero/');
const s3 = await serve(join(OUT, 'shots'), SHOT_PORT, '/');
console.log('[ab] 服务器起来了');

// 源图也放到同一个源下：比对用的画布不能被跨源图片污染
cpSync('public/assets/tex/polyhaven', join(OUT, 'shots', 'poly'), { recursive: true });

// ---- 3. 截图 ----
const shoot = async (url, prefix) => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu',
      '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--window-size=1280,720', '--no-sandbox', '--mute-audio'],
    defaultViewport: { width: 1280, height: 720 },
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 160)));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__dbg?.ready).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  await page.evaluate(() => { window.__dbg.input.fake = true; document.querySelector('[data-act=start]')?.click(); });
  await new Promise((r) => setTimeout(r, 2500));
  mkdirSync(join(OUT, 'shots'), { recursive: true });
  for (const p of POSES) {
    await page.evaluate((pose) => {
      const g = window.__dbg.game;
      g.player.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      g.player.velocity.set(0, 0, 0);
      g.player.yaw = pose.yaw;
      g.player.pitch = pose.pitch ?? 0;
    }, p);
    for (let i = 0; i < (p.frames ?? 12); i++) await page.evaluate(() => window.__dbg.frame(1, 1 / 60));
    await page.screenshot({ path: join(OUT, 'shots', `${prefix}-${p.name}.png`) });
  }
  await browser.close();
  return errs;
};

const e1 = await shoot(`http://127.0.0.1:${WEBP_PORT}/zero/fps/`, 'webp');
const e2 = await shoot(`http://127.0.0.1:${JPG_PORT}/zero/fps/`, 'jpg');
const e3 = await shoot(`http://127.0.0.1:${WEBP_PORT}/zero/fps/`, 'webp2');
console.log(`[ab] 截图完成（页面错误：webp ${e1.length} · jpg ${e2.length} · webp2 ${e3.length}）`);

// ---- 4. 逐像素比对（用 shots 服务器当同源页面，避免画布被跨源污染）----
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new', args: ['--no-sandbox'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${SHOT_PORT}/`);

const compare = async (a, b, absolute = false) => page.evaluate(async ({ ua, ub, absolute }) => {
  const load = (src) => new Promise((ok, fail) => {
    const img = new Image(); img.onload = () => ok(img); img.onerror = () => fail(new Error('load ' + src)); img.src = src;
  });
  const [ia, ib] = await Promise.all([load(ua), load(ub)]);
  const w = Math.min(ia.naturalWidth, ib.naturalWidth), h = Math.min(ia.naturalHeight, ib.naturalHeight);
  const read = (img) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h).data;
  };
  const A = read(ia), B = read(ib);
  let sum = 0, over8 = 0, over32 = 0, max = 0;
  for (let i = 0; i < A.length; i += 4) {
    let d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
    if (absolute) d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
    sum += d; if (d > max) max = d;
    if (d > 8) over8++;
    if (d > 32) over32++;
  }
  const n = A.length / 4;
  return { meanAbs: +(sum / n).toFixed(3), maxAbs: max, pctOver8: +(over8 / n * 100).toFixed(2), pctOver32: +(over32 / n * 100).toFixed(2) };
}, { ua: absolute ? a : `http://127.0.0.1:${SHOT_PORT}/${a}`, ub: absolute ? b : `http://127.0.0.1:${SHOT_PORT}/${b}`, absolute });

const rows = [];
for (const p of POSES) {
  const signal = await compare(`jpg-${p.name}.png`, `webp-${p.name}.png`);
  const noise = await compare(`webp-${p.name}.png`, `webp2-${p.name}.png`);
  rows.push({ pose: p.name, 'JPG↔WebP': signal, '同版本两次(噪声基线)': noise });
}

// 源图级比对：同一张图，转 WebP 前后解码出来的像素差多少（不受场景状态影响）
const srcRows = [];
for (const set of readdirSync(polySrc)) {
  for (const f of readdirSync(join(polySrc, set))) {
    if (!f.endsWith('.jpg')) continue;
    const webp = f.replace('.jpg', '.webp');
    if (!existsSync(join(polySrc, set, webp))) continue;
    const d = await compare(`http://127.0.0.1:${SHOT_PORT}/poly/${set}/${f}`, `http://127.0.0.1:${SHOT_PORT}/poly/${set}/${webp}`, true);
    srcRows.push({ img: `${set}/${f}`, ...d });
  }
}
await browser.close();

s1.close(); s2.close(); s3.close();

console.log('\n机位            | JPG↔WebP 平均差 / 超8% / 超32%   | 噪声基线 平均差 / 超8% / 超32%');
for (const r of rows) {
  const f = (o) => `${String(o.meanAbs).padStart(6)} / ${String(o.pctOver8).padStart(5)}% / ${String(o.pctOver32).padStart(5)}%`;
  console.log(`${r.pose.padEnd(15)} | ${f(r['JPG↔WebP'])}   | ${f(r['同版本两次(噪声基线)'])}`);
}
console.log('\n结论：JPG↔WebP 的差异不高于同版本两次运行的差异，就说明换格式在画面上看不出来。');
console.log('\n源图级（同一张图转 WebP 前后的解码像素差，不受场景状态影响）：');
console.log('图                              平均差   最大差   超8占比');
for (const r of srcRows) {
  console.log(`${r.img.padEnd(32)} ${String(r.meanAbs).padStart(6)} ${String(r.maxAbs).padStart(7)} ${String(r.pctOver8).padStart(8)}%`);
}
console.log(`产物在 ${relative(process.cwd(), OUT)}`);
