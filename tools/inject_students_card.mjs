// 把「零号码头」卡片插进官网的学生作品页（students.html）。
//
// 用法：
//   node tools/inject_students_card.mjs --fetch --out deploy/codebn-site/students.patched.html
//   node tools/inject_students_card.mjs --input 线上.html --out patched.html
//   node tools/inject_students_card.mjs --fetch --stdout > students.patched.html
//
// 插入位置：默认放在作者「张旭」那张「星图航线」卡片后面（同一作者的作品挨在一起）。
// 找不到锚点时，退回到「学生作品」这一组的最后一张卡片后面。
//
// 脚本是幂等的：页面上已经有这张卡片时先删掉旧的再插新的，
// 所以同一份 students.html 可以反复跑，不会插出两张。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (name, def) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  return def;
};
const flag = (name) => args.includes(`--${name}`);

const URL = arg('url', 'https://codebn.cn/students.html');
const INPUT = arg('input', '');
const CARD = arg('card', 'deploy/codebn-site/students-card.html');
const OUT = arg('out', '');
const ANCHOR = arg('anchor', '星图航线');
const TITLE = '零号码头 DOCK ZERO';

const fail = (msg) => {
  console.error(`[inject] ${msg}`);
  process.exit(1);
};

// ---- 1. 拿到原页面 ----
let html;
if (INPUT) {
  if (!existsSync(INPUT)) fail(`找不到 ${INPUT}`);
  html = readFileSync(INPUT, 'utf8');
  console.log(`[inject] 读本地文件 ${INPUT}`);
} else if (flag('fetch')) {
  const res = await fetch(URL, { headers: { 'cache-control': 'no-cache' } });
  if (!res.ok) fail(`拉取 ${URL} 失败：HTTP ${res.status}`);
  html = await res.text();
  console.log(`[inject] 拉取 ${URL}（${html.length} 字符）`);
} else {
  fail('要给 --fetch（拉线上页面）或 --input=<本地文件>');
}

// ---- 2. 读卡片模板 ----
if (!existsSync(CARD)) fail(`找不到卡片模板 ${CARD}`);
let card = readFileSync(CARD, 'utf8').trim();
// 模板顶上的说明注释是给我们看的，别带进页面
card = card.replace(/^<!--[\s\S]*?-->\s*/, '').trim();
if (!card.includes(TITLE)) fail(`卡片模板里没有「${TITLE}」，模板和脚本对不上`);

// ---- 3. 去掉页面上已有的这张卡片（幂等） ----
const removeExisting = (text) => {
  const re = new RegExp(`[ \\t]*<article class="st-card[^"]*"[^>]*aria-label="${TITLE}"[\\s\\S]*?</article>\\r?\\n?`, 'g');
  const hits = text.match(re);
  if (!hits) return { text, removed: 0 };
  return { text: text.replace(re, ''), removed: hits.length };
};

const { text: cleaned, removed } = removeExisting(html);
if (removed) console.log(`[inject] 先移除页面上已有的 ${removed} 张同名卡片`);

// ---- 4. 找插入点 ----
// 4.1 优先：锚点卡片（同一作者的另一件作品）后面
const insertAfterAnchor = (text) => {
  const idx = text.indexOf(`aria-label="${ANCHOR}"`);
  if (idx < 0) return -1;
  const end = text.indexOf('</article>', idx);
  if (end < 0) return -1;
  return end + '</article>'.length;
};

// 4.2 退路：「学生作品」这一组（id="students"）的最后一张卡片后面
const insertAtSectionEnd = (text) => {
  const secIdx = text.indexOf('id="students"');
  if (secIdx < 0) return -1;
  const secEnd = text.indexOf('</section>', secIdx);
  const scope = text.slice(secIdx, secEnd < 0 ? text.length : secEnd);
  const last = scope.lastIndexOf('</article>');
  if (last < 0) return -1;
  return secIdx + last + '</article>'.length;
};

let at = insertAfterAnchor(cleaned);
let where = `锚点「${ANCHOR}」卡片后面`;
if (at < 0) {
  at = insertAtSectionEnd(cleaned);
  where = '「学生作品」这一组的最后一张卡片后面';
}
if (at < 0) fail('没找到插入位置：既没有锚点卡片，也没找到学生作品分组');

const out = cleaned.slice(0, at) + '\n' + card + cleaned.slice(at);
console.log(`[inject] 插到${where}`);

// ---- 5. 输出 ----
if (flag('stdout')) {
  process.stdout.write(out);
} else {
  const target = OUT || 'deploy/codebn-site/students.patched.html';
  writeFileSync(target, out, 'utf8');
  console.log(`[inject] 写出 ${target}（${out.length} 字符）`);
}
