// 列出官网页面「学生作品」分组里的卡片：序号、badge、作者 label、标题。
// 用来核对「零号码头」该插在哪张卡片后面，以及署名用哪个。
import { readFileSync } from 'node:fs';

const FILE = process.argv[2] || '.run/students.live.html';
const html = readFileSync(FILE, 'utf8');

const sec = html.indexOf('id="students"');
const secEnd = html.indexOf('</section>', sec);
const scope = html.slice(sec, secEnd < 0 ? html.length : secEnd);

const re = /<article class="st-card[\s\S]*?<\/article>/g;
let m;
let i = 0;
while ((m = re.exec(scope))) {
  const a = m[0];
  const pick = (cls) => {
    const hit = a.match(new RegExp(`${cls}[^>]*>([^<]*)<`));
    return hit ? hit[1].trim() : '';
  };
  const al = (a.match(/aria-label="([^"]*)"/) || [])[1] || '';
  console.log(
    String(i++).padStart(2, '0'),
    JSON.stringify({ al, badge: pick('st-card__badge'), label: pick('st-card__label'), title: pick('st-card__title') })
  );
}
console.log('total', i);
