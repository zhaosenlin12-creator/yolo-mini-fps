// 零号码头 · 局域网服务：一个进程同时做两件事
//   1) 把 dist/ 当成静态站点发出去（这样局域网里其他人打开 http://<本机IP>:8300 就能进游戏）
//   2) 在同一个端口上收 WebSocket，做房间中继（开房、加入、转发位置和事件）
// 只用 node 内置模块，没有 npm 依赖。运行：node server/lan.js            （默认 0.0.0.0:8300）
// 常用环境变量：PORT、LAN_ROOT（默认 dist）、LAN_MAX（房间人数上限，默认 8）
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join, normalize, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';

const PORT = Number(process.env.PORT || 8300);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = resolve(process.env.LAN_ROOT || 'dist');
const MAX_PLAYERS = Number(process.env.LAN_MAX || 8);
const HEARTBEAT = 25000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

// ---------- 静态站点 ----------
async function serveStatic(req, res) {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  let rel = normalize(url).replace(/^([/\\])+/, '');
  if (rel.includes('..')) { res.writeHead(403).end('forbidden'); return; }
  let file = join(ROOT, rel || 'index.html');
  try {
    const s = await stat(file);
    if (s.isDirectory()) file = join(file, 'index.html');
  } catch {
    // 子路径路由（/path、/mobile）回落到 index.html：前端自己按地址渲染
    file = join(ROOT, 'index.html');
  }
  try {
    const buf = await readFile(file);
    res.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600',
      'content-length': buf.length,
    });
    res.end(buf);
  } catch {
    // 404 必须显式 no-store：不写这一行浏览器会把这行文本缓存住，重新打包后刷新仍然看到它
    const built = await stat(join(ROOT, 'index.html')).then(() => true, () => false);
    res.writeHead(404, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
    });
    // 区分两种情况：dist 根本没产物，还是 dist 在、只是这个文件不存在（比如正在重新打包）
    res.end(built ? `没有这个文件：${rel || 'index.html'}` : '还没打包：先 npm run build，再运行 node server/lan.js');
  }
}

const server = createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}'); return; }
  serveStatic(req, res);
});

// ---------- WebSocket 最小实现（只做文本帧中继） ----------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(str) {
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
  else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  head[0] = 0x81; // FIN + text
  return Buffer.concat([head, payload]);
}

// 把一个 TCP 连接升级成 websocket，读出完整的文本消息，交给 onText
function upgrade(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return null; }
  const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);

  const conn = {
    socket,
    alive: true,
    id: Math.random().toString(36).slice(2, 10),
    room: null,
    name: '玩家',
    buf: Buffer.alloc(0),
    frag: [],
    send(obj) {
      if (!this.alive) return;
      try { socket.write(encodeFrame(typeof obj === 'string' ? obj : JSON.stringify(obj))); } catch { this.close(); }
    },
    close() {
      if (!this.alive) return;
      this.alive = false;
      try { socket.end(Buffer.from([0x88, 0x02, 0x03, 0xe8])); } catch { /* 已经断了 */ }
      leave(conn);
    },
  };

  socket.on('data', (chunk) => {
    conn.buf = Buffer.concat([conn.buf, chunk]);
    for (;;) {
      const b = conn.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      const need = off + (masked ? 4 : 0) + len;
      if (b.length < need) return;
      const mask = masked ? b.subarray(off, off + 4) : null;
      if (masked) off += 4;
      const data = Buffer.from(b.subarray(off, off + len));
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      conn.buf = b.subarray(need);

      if (op === 0x8) return conn.close();               // close
      if (op === 0x9) { socket.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; } // ping → pong
      if (op === 0xa) { conn.alive = true; continue; }    // pong
      if (op === 0x0 || op === 0x1 || op === 0x2) {
        conn.frag.push(data);
        if (!fin) continue;
        const text = Buffer.concat(conn.frag).toString('utf8');
        conn.frag.length = 0;
        if (op !== 0x2) onText(conn, text);
      }
    }
  });
  socket.on('error', () => conn.close());
  socket.on('close', () => conn.close());
  return conn;
}

server.on('upgrade', (req, socket) => {
  if (!/websocket/i.test(req.headers.upgrade || '')) { socket.destroy(); return; }
  const conn = upgrade(req, socket);
  if (!conn) return;
  conn.send({ t: 'welcome', id: conn.id });
  conn.timer = setInterval(() => {
    if (!conn.alive) return conn.close();
    conn.alive = false;
    try { socket.write(Buffer.from([0x89, 0x00])); } catch { conn.close(); }
  }, HEARTBEAT);
});

// ---------- 房间 ----------
const rooms = new Map();     // code → { code, host, mode, mission, players: Map<id, conn> }
const CODE_CHARS = 'ACDEFGHJKLMNPQRSTUVWXY34679'; // 去掉容易看错的 0O1IBZ2S58

function makeCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

function roster(room) {
  return {
    t: 'room',
    code: room.code,
    host: room.host,
    mode: room.mode,
    mission: room.mission,
    max: MAX_PLAYERS,
    players: [...room.players.values()].map((c) => ({
      id: c.id, name: c.name, host: c.id === room.host, kills: c.kills || 0, ready: !!c.ready,
    })),
  };
}

function broadcast(room, obj, skip) {
  for (const c of room.players.values()) if (c !== skip) c.send(obj);
}

function leave(conn) {
  clearInterval(conn.timer);
  const room = conn.room;
  if (!room) return;
  conn.room = null;
  rooms.get(room.code)?.players.delete(conn.id);
  broadcast(room, { t: 'gone', id: conn.id });
  if (!room.players.size) { rooms.delete(room.code); return; }
  // 房主走了：把房主交给还在的第一个人，并在房间里说明
  if (room.host === conn.id) {
    room.host = [...room.players.keys()][0];
    broadcast(room, { t: 'host', id: room.host });
  }
  broadcast(room, roster(room));
}

function onText(conn, text) {
  let m;
  try { m = JSON.parse(text); } catch { return; }
  if (!m || typeof m !== 'object') return;

  // 房间外的消息：create / join
  if (m.t === 'create' || m.t === 'join') {
    if (conn.room) return conn.send({ t: 'err', msg: '已经在房间里' });
    const name = String(m.name || '玩家').slice(0, 12) || '玩家';
    conn.name = name;
    if (m.t === 'create') {
      const code = makeCode();
      const room = { code, host: conn.id, mode: m.mode === 'pvp' ? 'pvp' : 'coop', mission: m.mission || 'm01', players: new Map() };
      room.players.set(conn.id, conn);
      conn.room = room;
      rooms.set(code, room);
      conn.send(roster(room));
      console.log(`[房间] ${code} 由 ${name} 创建（${room.mode}，${room.mission}）`);
      return;
    }
    const room = rooms.get(String(m.code || '').toUpperCase());
    if (!room) return conn.send({ t: 'err', msg: '房间不存在' });
    if (room.players.size >= MAX_PLAYERS) return conn.send({ t: 'err', msg: '房间满了' });
    room.players.set(conn.id, conn);
    conn.room = room;
    conn.send(roster(room));
    broadcast(room, roster(room), conn);
    console.log(`[房间] ${name} 加入 ${room.code}（现在 ${room.players.size} 人）`);
    return;
  }

  const room = conn.room;
  if (!room) return;

  if (m.t === 'leave') return leave(conn);
  if (m.t === 'mode') {
    if (room.host !== conn.id) return;
    room.mode = m.mode === 'pvp' ? 'pvp' : 'coop';
    return broadcast(room, roster(room));
  }
  if (m.t === 'start') {
    if (room.host !== conn.id) return;
    if (m.mission) room.mission = String(m.mission).slice(0, 8);
    for (const c of room.players.values()) c.kills = 0;
    return broadcast(room, { t: 'start', mission: room.mission });
  }
  if (m.t === 'ready') {
    conn.ready = !!m.on;
    return broadcast(room, roster(room));
  }
  if (m.t === 'kills') {
    conn.kills = Math.max(0, Math.min(9999, Number(m.n) || 0));
    return broadcast(room, { t: 'kills', id: conn.id, n: conn.kills });
  }
  // 位置和事件：原样转发给房间里其他人，带上发送者
  if (m.t === 'p' || m.t === 'ev') {
    m.id = conn.id;
    broadcast(room, m, conn);
  }
}

// ---------- 启动 ----------
server.listen(PORT, HOST, () => {
  const nets = networkInterfaces();
  const ips = Object.values(nets).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
  console.log(`零号码头 · 局域网服务已启动`);
  console.log(`  本机打开   http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  局域网地址 http://${ip}:${PORT}`);
  console.log(`  静态目录   ${ROOT}`);
  if (!ips.length) console.log('  （没找到局域网地址，检查一下网络连接）');
});
