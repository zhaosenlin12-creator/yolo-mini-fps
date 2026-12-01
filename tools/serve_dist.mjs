// 按子路径挂载 dist/，用来演练线上部署（官网就是 codebn.cn/zero/ 这种挂法）。
//
// 用法：node tools/serve_dist.mjs [--port=8399] [--prefix=/zero/] [--dir=dist]
//   打开 http://127.0.0.1:8399/zero/
//
// 为什么要单独一个：线上是 nginx 把 /zero/ 指向一个目录，本地要复现同一套路径规则，
// 才能在交上去之前就发现「资源指到站点根去了」这类问题。
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';

const args = process.argv.slice(2);
const arg = (n, d) => {
  const hit = args.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(n.length + 3) : d;
};

const PORT = Number(arg('port', '8399'));
const PREFIX = '/' + arg('prefix', '/zero/').replace(/^\/+|\/+$/g, '') + '/';
const ROOT = arg('dir', 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
};

const server = createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (!url.startsWith(PREFIX)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('不在挂载路径下');
    return;
  }
  let rel = url.slice(PREFIX.length);
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = join(ROOT, normalize(rel).replace(/^([/\\])+/, ''));
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found: ' + rel);
    return;
  }
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-cache',
  });
  createReadStream(file).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[serve] ${ROOT} 挂在 http://127.0.0.1:${PORT}${PREFIX}`);
});
