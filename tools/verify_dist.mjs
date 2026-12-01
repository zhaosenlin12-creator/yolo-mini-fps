// 产物自检：把 dist/ 按线上那样挂在子路径下，用 HTTP 请求逐条核对。
//
// 用法：node tools/verify_dist.mjs [--dir=dist] [--prefix=/zero/]
//
// 为什么要有这个：打包校验（tools/release_codebn.mjs）只保证「文件在、路径前缀对」，
// 但不保证「线上真能取到、类型对、坏链接会 404 而不是 200 空页」。
// CI 和本地发版前都跑一遍，服务器上就不用再翻日志找 404 了。
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const arg = (n, d) => {
  const hit = args.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(n.length + 3) : d;
};

const DIR = arg('dir', 'dist');
const PORT = 8399 + Math.floor(Math.random() * 400);

const fail = (msg) => {
  console.error(`[verify] ${msg}`);
  process.exit(1);
};

if (!existsSync(join(DIR, 'index.html'))) fail(`${DIR}/index.html 不在，先构建`);

// 挂载前缀：优先用命令行给的，没给就从产物里认出来
// （入口页的资源地址带 base 前缀，那个前缀就是线上的挂载路径）
function detectPrefix() {
  const hit = args.find((a) => a.startsWith('--prefix='));
  if (hit) return '/' + hit.slice(9).replace(/^\/+|\/+$/g, '') + '/';
  const entry = join(DIR, 'fps', 'index.html');
  if (existsSync(entry)) {
    const html = readFileSync(entry, 'utf8');
    const m = html.match(/(?:src|href)="(\/[^"]*?\/assets\/)/);
    if (m) return m[1].replace(/assets\/$/, '');
  }
  return '/';
}
const PREFIX = detectPrefix();

// ---- 起一个临时服务 ----
const child = spawn(process.execPath, ['tools/serve_dist.mjs', `--port=${PORT}`, `--prefix=${PREFIX}`, `--dir=${DIR}`], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (d) => { out += d; });
child.stderr.on('data', (d) => { out += d; });

const base = `http://127.0.0.1:${PORT}${PREFIX}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let i = 0; i < 100; i++) {
  try {
    const r = await fetch(base);
    if (r.ok) break;
  } catch {}
  await sleep(50);
}

let pass = 0;
let failed = 0;
const check = async (path, want, type) => {
  try {
    const r = await fetch(base + path);
    const ct = r.headers.get('content-type') || '';
    const ok = r.status === want && (!type || ct.includes(type));
    if (ok) {
      pass++;
      console.log(`  ok   ${path} → ${r.status} ${ct.split(';')[0]}`);
    } else {
      failed++;
      console.error(`  FAIL ${path} → ${r.status} ${ct}（期望 ${want}${type ? ' + ' + type : ''}）`);
    }
  } catch (e) {
    failed++;
    console.error(`  FAIL ${path} → ${String(e.message || e)}`);
  }
};

console.log(`[verify] ${DIR} 挂在 ${base}`);

// 1. 页面
await check('', 200, 'text/html');
await check('fps/', 200, 'text/html');
await check('ops/chars.html', 200, 'text/html');
await check('ops/skins.html', 200, 'text/html');
await check('ops/hound.html', 200, 'text/html');

// 2. 运行时配置与 PWA
await check('manifest.webmanifest', 200, 'application/manifest+json');
await check('board.config.json', 200, 'application/json');

// 3. 静态资源类型
const assetsDir = join(DIR, 'assets');
if (existsSync(assetsDir)) {
  const collect = (dir, out = []) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, name.name);
      if (name.isDirectory()) collect(p, out);
      else out.push(p);
    }
    return out;
  };
  const all = collect(assetsDir);
  const relOf = (f) => f.slice(assetsDir.length + 1).replace(/\\/g, '/');
  const js = all.find((f) => f.endsWith('.js'));
  if (js) await check(`assets/${relOf(js)}`, 200, 'javascript');
  const webp = all.find((f) => f.endsWith('.webp'));
  if (webp) await check(`assets/${relOf(webp)}`, 200, 'image/webp');
}

// 4. 坏链接必须是 404（不能是 200 空响应）
await check('assets/__does_not_exist__.js', 404);

// 5. 入口页里的本地引用都要真的在（HTML 里引的 css/js/图片）
//    产物里带 base 前缀的绝对地址（/zero/xxx）要去掉前缀再落到 dist 上
const html = readFileSync(join(DIR, 'fps', 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
let missing = 0;
for (const ref of refs) {
  if (/^(https?:|data:|mailto:|#)/.test(ref)) continue;
  const url = ref.split('?')[0].split('#')[0];
  let rel;
  if (url.startsWith(PREFIX)) rel = url.slice(PREFIX.length);
  else if (url.startsWith('/')) rel = url.slice(1);
  else rel = `fps/${url}`;
  const target = join(DIR, rel);
  if (!existsSync(target)) {
    missing++;
    console.error(`  FAIL 入口页引用的 ${ref} 不在产物里（${target}）`);
  }
}
if (missing === 0) {
  pass++;
  console.log(`  ok   入口页 ${refs.length} 个本地引用都在`);
} else {
  failed++;
}

child.kill();
await sleep(200);

console.log(`[verify] 通过 ${pass} 项，失败 ${failed} 项`);
if (failed) process.exit(1);
