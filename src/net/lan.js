// 局域网客户端：一条 WebSocket 连到 server/lan.js，负责开房、加入、收发位置和事件。
// 只做连接和消息分发，不碰游戏对象；游戏怎么用这些消息在 net/session.js 里。
//
// 地址推导：页面本身就是局域网服务发出来的（端口 8300）时用同源；否则（开发服务器 5288）
// 连同一台机器的 8300。也可以在地址栏加 ?lan=ws://1.2.3.4:8300 指定。
const DEFAULT_PORT = 8300;

export function lanUrl() {
  const q = new URLSearchParams(location.search).get('lan');
  if (q) return q;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  // 页面本身就是局域网服务发的：同源；开发服务器（别的端口）：连同一台机器的 8300
  if (location.port === String(DEFAULT_PORT)) return `${proto}//${location.host}`;
  return `${proto}//${location.hostname}:${DEFAULT_PORT}`;
}

export class Lan {
  constructor({ url } = {}) {
    this.url = url || lanUrl();
    this.ws = null;
    this.listeners = [];
    this.gameListeners = [];
    this.state = {
      connected: false, me: null, room: false, code: '', host: false,
      mode: 'coop', mission: 'm01', players: [], error: '', max: 8,
    };
    this.name = '指挥官';
  }

  on(fn) { this.listeners.push(fn); }
  onGame(fn) { this.gameListeners.push(fn); }
  emit() { for (const fn of this.listeners) fn(this.state); }
  emitGame(msg) { for (const fn of this.gameListeners) fn(msg); }

  // 连上（已经连着就直接用）
  connect() {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      try {
        this.ws = new WebSocket(this.url);
      } catch (e) {
        this.state.error = `连不上 ${this.url}`;
        this.emit();
        return finish();
      }
      this.ws.onopen = () => {
        this.state.connected = true;
        this.state.error = '';
        this.emit();
        finish();
      };
      this.ws.onmessage = (e) => this.receive(e.data);
      this.ws.onerror = () => { this.state.error = `连不上 ${this.url}（先运行 node server/lan.js）`; this.emit(); };
      this.ws.onclose = () => {
        this.state.connected = false;
        this.state.room = false;
        this.state.host = false;
        this.state.players = [];
        this.emit();
        finish();
      };
      setTimeout(finish, 4000);
    });
  }

  receive(raw) {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const s = this.state;
    switch (m.t) {
      case 'welcome': s.me = m.id; break;
      case 'room':
        s.room = true;
        s.code = m.code;
        s.host = m.host === s.me;
        s.mode = m.mode;
        s.mission = m.mission;
        s.players = m.players || [];
        s.max = m.max || 8;
        s.error = '';
        break;
      case 'host': s.host = m.id === s.me; break;
      case 'err': s.error = m.msg || '出错了'; break;
      case 'start': s.mission = m.mission || s.mission; break;
      case 'kills': {
        const p = s.players.find((x) => x.id === m.id);
        if (p) p.kills = m.n;
        break;
      }
      case 'gone': s.players = s.players.filter((p) => p.id !== m.id); break;
      default:
    }
    this.emit();
    if (m.t !== 'welcome') this.emitGame(m);
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) {
      try { this.ws.send(JSON.stringify(obj)); } catch { /* 掉线了 */ }
    }
  }

  async host({ name, mode, mission }) {
    this.name = name || this.name;
    await this.connect();
    this.send({ t: 'create', name: this.name, mode: mode || 'coop', mission: mission || 'm01' });
  }

  async join({ name, code }) {
    this.name = name || this.name;
    await this.connect();
    this.send({ t: 'join', name: this.name, code: String(code || '').toUpperCase() });
  }

  setMode(mode) {
    this.state.mode = mode;
    this.send({ t: 'mode', mode });
  }

  start(mission) { this.send({ t: 'start', mission }); }

  leave() {
    this.send({ t: 'leave' });
    this.state.room = false;
    this.state.host = false;
    this.state.players = [];
    this.emit();
  }

  // 自己的击倒数：房主的房间列表里显示
  reportKills(n) { this.send({ t: 'kills', n }); }
}
