// 发布打包：把游戏打成可以直接挂到 codebn.cn 子路径下的静态产物。
//
// 用法：
//   node tools/release_codebn.mjs                       # 默认 base=/zero/，打 tar.gz
//   node tools/release_codebn.mjs --base=/zero/ --board=https://codebn.cn/zero-api
//   node tools/release_codebn.mjs --skip-build           # 只重新打包和校验，不重新构建
//
// 产物：
//   dist/                    构建产物（直接就是服务器上要放的那一层）
//   release/dock-zero-<日期>-<base>.tar.gz   给服务器上传用的包（tar.gz，路径是正斜杠）
//
// 校验做的事：
//   1. 入口页和游戏本体都在
//   2. 产物里没有残留的 /src/ 源码引用（说明真的构建过，不是把源码传上去了）
//   3. 资源前缀已经按 base 改好（子路径部署时不会去站点根要文件）
//   4. HTML 里引用的本地文件都真实存在
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const args = process.argv.slice(2);
const arg = (name, def) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};
const flag = (name) => args.includes(`--${name}`);

const BASE = arg('base', '/zero/');
// 默认用同源的相对地址：官网把排行榜反代到同一个域名下的 /zero-api/，
// 这样换域名、换端口都不用重新打包，也不会撞上跨域。
// 桌面版不在官网域名下，要指线上服务时显式传绝对地址。
const BOARD = arg('board', '/zero-api');
const OUT = arg('out', 'release');
const DIST = arg('outdir', 'dist');
const skipBuild = flag('skip-build');

const fail = (msg) => {
  console.error(`[release] ${msg}`);
  process.exit(1);
};

// ---- 1. 构建 ----
if (!skipBuild) {
  console.log(`[release] 构建（base=${BASE}）…`);
  // Windows 上直接 spawn npm.cmd 会 EINVAL（Node 现在要求 .cmd 走 shell）
  const run = process.platform === 'win32'
    ? ['cmd.exe', ['/c', 'npm', 'run', 'build', '--', `--base=${BASE}`, `--outDir=${DIST}`]]
    : ['npm', ['run', 'build', '--', `--base=${BASE}`, `--outDir=${DIST}`]];
  execFileSync(run[0], run[1], { stdio: 'inherit', env: { ...process.env, DIST_DIR: DIST } });
}

if (!existsSync(`${DIST}/index.html`)) fail(`${DIST}/index.html 不在，构建没成功`);
if (!existsSync(`${DIST}/fps/index.html`)) fail(`${DIST}/fps/index.html 不在，行动地图入口没搬好`);

// ---- 2. 排行榜地址：写进产物，部署后想换服务改这一个文件就行 ----
writeFileSync(`${DIST}/board.config.json`, JSON.stringify({ api: BOARD }, null, 2) + '\n');

// ---- 3. 校验 ----
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

const files = walk(DIST);
const problems = [];

// 3.1 没有残留的源码引用
for (const f of files) {
  if (!/\.(js|html|css|json|webmanifest)$/.test(f)) continue;
  // 行动地图页是原样复制的静态页，里面有一行只在开发服务器上才走的源码兜底路径，不算
  if (f.replace(/\\/g, '/').endsWith('/ops/index.html') || f.replace(/\\/g, '/').endsWith(`${DIST}/index.html`)) continue;
  const text = readFileSync(f, 'utf8');
  if (/["'(/]\/src\//.test(text)) problems.push(`产物里还有源码路径：${relative('dist', f)}`);
}

// 3.2 资源前缀按 base 改好了
// 行动地图入口页（dist/index.html）是原样复制的静态页，用相对路径；带前缀的是游戏本体那页
const fpsEntry = readFileSync(`${DIST}/fps/index.html`, 'utf8');
if (BASE !== '/' && !fpsEntry.includes(BASE.replace(/\/$/, '') + '/')) {
  problems.push(`游戏入口页里找不到 base 前缀 ${BASE}，资源路径可能没改`);
}
const jsFiles = files.filter((f) => /[\\/]assets[\\/]/.test(f) && f.endsWith('.js'));
if (!jsFiles.some((f) => readFileSync(f, 'utf8').includes(BASE))) {
  problems.push(`打包产物里没有 ${BASE} 前缀，运行时路径会指到站点根`);
}

// 3.3 HTML 里引用的本地文件都在
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const baseNoSlash = BASE.replace(/\/$/, '');
for (const f of htmlFiles) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/(?:src|href)="([^"#][^"]*)"/g)) {
    const url = m[1];
    if (/^(https?:|data:|mailto:|javascript:|#)/.test(url)) continue;
    // 绝对路径带 base 前缀：去掉前缀后是站点根（dist）下的路径
    const clean = url.split('?')[0].split('#')[0];
    let rel = clean;
    let atSiteRoot = false;
    if (clean.startsWith(baseNoSlash + '/')) {
      rel = clean.slice(baseNoSlash.length + 1);
      atSiteRoot = true;
    } else if (clean.startsWith('/')) {
      rel = clean.slice(1);
      atSiteRoot = true;
    }
    const abs = atSiteRoot ? join(DIST, rel) : join(dirname(f), rel);
    if (!existsSync(abs)) problems.push(`${relative('dist', f)} 引用的 ${url} 不存在（找的是 ${abs}）`);
  }
}

if (problems.length) {
  console.error('[release] 校验没过：');
  for (const p of problems) console.error('  · ' + p);
  process.exit(1);
}

const total = files.reduce((n, f) => n + statSync(f).size, 0);
console.log(`[release] 校验通过：${files.length} 个文件，${(total / 1024 / 1024).toFixed(1)} MB`);

// ---- 4. 打包（tar.gz，路径用正斜杠） ----
const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const slug = BASE.replace(/^\/+|\/+$/g, '').replace(/\//g, '-') || 'root';
if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
const tarName = `dock-zero-${stamp}-${slug}.tar.gz`;
const tarPath = join(OUT, tarName);
const r = spawnSync('tar', ['-czf', tarPath, '-C', DIST, '.'], { stdio: 'inherit' });
if (r.status !== 0) fail('tar 打包失败');

const sha = createHash('sha256').update(readFileSync(tarPath)).digest('hex');
const size = statSync(tarPath).size;
writeFileSync(`${tarPath}.sha256`, `${sha}  ${tarName}\n`);
console.log(`[release] 包：${tarPath}（${(size / 1024 / 1024).toFixed(1)} MB）`);
console.log(`[release] sha256：${sha}`);
