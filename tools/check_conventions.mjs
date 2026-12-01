// 项目约定自检：把 AGENTS.md 里写死的、靠人记着的规矩变成能跑的检查。
//
// 用法：node tools/check_conventions.mjs
//
// 当前覆盖：
//   1. .cmd / .bat 必须是纯 ASCII 且用 CRLF 行尾
//      （cmd.exe 遇到 LF 会跳行；中文提示在某些代码页下会乱码）
//   2. 仓库里不能出现构建产物和临时文件（.gitignore 漏网的情况）
//   3. 运行时路径不能写死站点根，必须用 import.meta.env.BASE_URL
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';

const ROOT = '.';
const problems = [];

// 只查版本库里的文件：工作区里本来就有 dist/、release/ 这些产物目录，
// 它们被 .gitignore 排除，不该算作违规。
const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean);
const files = tracked;

// 1. Windows 批处理：ASCII + CRLF
for (const f of files.filter((f) => /\.(cmd|bat)$/i.test(f))) {
  const buf = readFileSync(f);
  const text = buf.toString('latin1');
  const nonAscii = [...text].some((ch) => ch.charCodeAt(0) > 127);
  if (nonAscii) problems.push(`${relative(ROOT, f)}：含非 ASCII 字符，cmd 脚本必须是纯英文`);
  const lfOnly = text.includes('\n') && !text.includes('\r\n');
  const loneLf = /(?<!\r)\n/.test(text);
  if (lfOnly || loneLf) problems.push(`${relative(ROOT, f)}：行尾不是 CRLF，cmd.exe 会跳行`);
}

// 2. 不该进仓库的产物
const FORBIDDEN = [
  'dist-local/',
  'release/',
  'shots/',
  'dist/',
];
for (const f of FORBIDDEN) {
  const hit = tracked.find((t) => t.startsWith(f));
  if (hit) problems.push(`${hit} 被版本库收进去了（构建产物，不该提交）`);
}
for (const f of tracked) {
  if (/\.(log|tmp)$/i.test(f)) problems.push(`${relative(ROOT, f)}：临时文件不该提交`);
}

// 3. 运行时路径不许写死站点根
for (const f of tracked.filter((f) => f.startsWith('src/') && f.endsWith('.js'))) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/['"`](\/(?:assets|ops|src|models|textures)\/[^'"`]*)['"`]/g)) {
    // 注释里的控制台命令不算运行时路径
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    if (text.slice(lineStart, m.index).includes('//')) continue;
    problems.push(`${relative(ROOT, f)}：路径写死了站点根 ${m[1]}，应改用 import.meta.env.BASE_URL 拼`);
  }
}

if (problems.length) {
  console.error('[conventions] 约定没满足：');
  for (const p of problems) console.error('  · ' + p);
  process.exit(1);
}
console.log(`[conventions] ${files.length} 个文件，约定全过`);
