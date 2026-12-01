// 联机会话：把网络消息接到游戏上。分工是「房主权威」——
//   合作：敌人 AI、区域目标、伤害结算都在房主那边跑，客人只上报自己的位置和开枪；
//   对战：谁都不刷敌人，子弹由房主判定打到谁。
// 玩家的位置各算各的（本地预测，手感不受延迟影响），别人看到的是 15Hz 上报 + 本地插值。
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { EnemyProxies } from './proxies.js';

const P_HZ = 15, E_HZ = 10, RESPAWN = 5;
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();

// 球和射线的交点距离；不相交返回 -1
function sphere(origin, dir, center, r) {
  _p.copy(center).sub(origin);
  const t = _p.dot(dir);
  if (t < 0) return -1;
  const d2 = _p.lengthSq() - t * t;
  if (d2 > r * r) return -1;
  return t - Math.sqrt(r * r - d2);
}

// 另一个真人玩家在房主这边的代理：位置从网络来，血量由房主算
export class RemoteAgent {
  constructor({ id, name, scene }) {
    this.id = id;
    this.name = name || '玩家';
    this.position = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.crouch = 0;
    this.health = 100;
    this.alive = true;
    this.invulnerable = false;
    this.grounded = true;
    this.radius = 0.34;
    this.deadT = 0;
    this.kills = 0;
    this.speed = 0;
    this.avatar = new Avatar({ team: 'ally', name: this.name });
    scene.add(this.avatar.root);
  }

  // 房主写：伤害由这里结算，结果再由 session 发给本人
  damage(amount) {
    if (!this.alive) return { killed: false };
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) { this.alive = false; this.deadT = 0; return { killed: true }; }
    return { killed: false };
  }

  dispose(scene) {
    scene.remove(this.avatar.root);
    this.avatar.dispose();
  }
}

// 挂在 game.enemyGroups 上的「玩家组」：房主的子弹射线能打到其他真人
class PlayerGroup {
  constructor(session) {
    this.session = session;
    this.kind = 'player';
  }

  get aliveCount() { return this.session.aliveRemotes().length; }

  raycast(origin, dir, maxDist = 500) {
    let best = null, bestD = maxDist;
    for (const a of this.session.remotes.values()) {
      if (!a.alive) continue;
      const h = a.crouch > 0.5 ? 1.05 : 1.55;
      const head = sphere(origin, dir, _o.copy(a.position).setY(a.position.y + h), 0.22);
      if (head > 0 && head < bestD) { bestD = head; best = { a, part: 'head' }; }
      const body = sphere(origin, dir, _o.copy(a.position).setY(a.position.y + h * 0.55), 0.42);
      if (body > 0 && body < bestD) { bestD = body; best = { a, part: 'body' }; }
    }
    if (!best) return null;
    return { target: best.a, part: best.part, dist: bestD, point: origin.clone().addScaledVector(dir, bestD) };
  }

  // 房主本地开枪打中别人：扣血并通知对方
  hit(agent, damage, point, dir, part, opts) {
    const r = this.session.hurtRemote(agent, damage, part, opts?.by);
    return { killed: r.killed, headshot: part === 'head' };
  }

  clear() {}
}

export class NetSession {
  constructor({ game, lan }) {
    this.game = game;
    this.lan = lan;
    this.scene = game.scene;
    this.remotes = new Map();
    this.group = new PlayerGroup(this);
    this.proxies = null;
    this.isHost = !!lan.state.host;
    this.mode = lan.state.mode || 'coop';
    this.pvp = this.mode === 'pvp';
    this.pvpKills = 0; // 对战里自己打掉的真人
    this.tP = 0;
    this.tE = 0;
    this.time = 0;
    this.started = false;
    lan.onGame((m) => this.onMsg(m));
    lan.on(() => this.onRoster());
  }

  get coop() { return !this.pvp; }

  onRoster() {
    const s = this.lan.state;
    this.isHost = !!s.host;
    this.mode = s.mode || this.mode;
    this.pvp = this.mode === 'pvp';
    // 房间列表里有人走了：把他的替身收掉
    const ids = new Set((s.players || []).map((p) => p.id));
    for (const [id, a] of this.remotes) {
      if (!ids.has(id)) { a.dispose(this.scene); this.remotes.delete(id); }
    }
    for (const p of s.players || []) {
      const a = this.remotes.get(p.id);
      if (a && a.name !== p.name) { a.name = p.name; a.avatar.setName(p.name); }
    }
  }

  // 开局：房主把玩家组挂进射线表；客人准备敌人替身
  onRunStart() {
    this.started = true;
    this.isHost = !!this.lan.state.host;
    this.pvp = (this.lan.state.mode || this.mode) === 'pvp';
    for (const a of this.remotes.values()) { a.health = 100; a.alive = true; }
    if (this.isHost) {
      if (!this.game.enemyGroups.includes(this.group)) this.game.enemyGroups.push(this.group);
    } else {
      this.game.enemyGroups = this.game.enemyGroups.filter((g) => g !== this.group);
      this.proxies ||= new EnemyProxies(this.scene);
      this.proxies.clear();
    }
  }

  squadNames() { return [...this.remotes.values()].map((a) => a.name); }

  // 自己在房间里的序号：出生点按它错开，几个人不会叠在同一个点上
  spawnIndex() {
    const s = this.lan.state;
    const i = (s.players || []).findIndex((p) => p.id === s.me);
    return i < 0 ? 0 : i;
  }

  aliveRemotes() { return [...this.remotes.values()].filter((a) => a.alive); }

  // 让 AI 挑最近的真人：返回一个转发到「离敌人最近的玩家」的对象，AI 读到的 position / eye / takeDamage 都跟着换人
  combatTarget(fallback) {
    const others = this.aliveRemotes();
    if (!others.length) return fallback;
    const list = [fallback, ...others];
    // 以所有敌人为参照，挑「离自己最近的敌人最近」的那个玩家
    const enemies = [];
    for (const s of this.game.soldiers?.active || []) if (s.alive) enemies.push(s.pos);
    for (const d of this.game.drones?.drones || []) if (d.alive) enemies.push(d.position);
    if (!enemies.length) return fallback;
    let best = fallback, bestD = Infinity;
    for (const c of list) {
      if (c.alive === false) continue;
      let near = Infinity;
      for (const e of enemies) {
        const d = (e.x - c.position.x) ** 2 + (e.y - c.position.y) ** 2 + (e.z - c.position.z) ** 2;
        if (d < near) near = d;
      }
      if (near < bestD) { bestD = near; best = c; }
    }
    return best;
  }

  update(dt) {
    this.time += dt;
    this.tP += dt;
    this.tE += dt;
    this.updateRemotes(dt);
    this.proxies?.update(dt);

    // 自己的状态：15Hz
    if (this.tP >= 1 / P_HZ) {
      this.tP = 0;
      this.sendPos();
    }
    // 房主发敌人快照：10Hz
    if (this.isHost && !this.pvp && this.started && this.tE >= 1 / E_HZ) {
      this.tE = 0;
      this.sendEnemies();
    }
  }

  sendPos() {
    const p = this.game.player;
    this.lan.send({
      t: 'p',
      x: +p.position.x.toFixed(2), y: +p.position.y.toFixed(2), z: +p.position.z.toFixed(2),
      yaw: +p.yaw.toFixed(3), pitch: +p.pitch.toFixed(3),
      hp: Math.round(p.health), dead: !p.alive, cr: +p.crouch.toFixed(2),
      sp: +Math.min(1.4, p.moveAmount).toFixed(2),
      w: this.game.weapons?.current?.name || '',
    });
  }

  sendEnemies() {
    const g = this.game;
    const list = [];
    for (const s of g.soldiers?.active || []) {
      if (!s.alive && s.deathT > 0.9) continue; // 尸体超过一秒就不再发，省带宽
      list.push({ i: `s${s.id}`, x: +s.pos.x.toFixed(2), y: +s.pos.y.toFixed(2), z: +s.pos.z.toFixed(2), yaw: +s.yaw.toFixed(2), a: s.alive, m: +Math.min(1, s.speedWant || 0).toFixed(2) });
    }
    for (const d of g.drones?.drones || []) {
      if (!d.alive) continue;
      const p = d.root?.position || d.position;
      list.push({ i: `d${d.id ?? list.length}`, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), yaw: 0, a: true, d: true });
    }
    if (list.length || this.lastEnemyN) this.lan.send({ t: 'ev', e: { k: 'enemies', l: list } });
    this.lastEnemyN = list.length;
  }

  updateRemotes(dt) {
    const k = Math.min(1, dt * 12);
    for (const a of this.remotes.values()) {
      if (a.alive === false) a.deadT += dt;
      a.position.lerp(a.target, k);
      a.eye.set(a.position.x, a.position.y + (a.crouch > 0.5 ? 1.02 : 1.64), a.position.z);
      a.avatar.pose({ x: a.position.x, y: a.position.y, z: a.position.z, yaw: a.yaw, speed: a.speed, crouch: a.crouch, dead: !a.alive }, dt);
    }
  }

  // ---- 房主：伤害结算 ----
  // by：这颗子弹是谁打的（客人的射击交给房主判定，击杀要记在开枪的人头上）。不传就是房主自己
  hurtRemote(agent, amount, part, by) {
    const r = agent.damage(amount);
    if (r.killed) {
      agent.kills = 0;
      const me = this.lan.state.me;
      if (!by || by === me) this.credit(agent.name);
      else this.lan.send({ t: 'ev', e: { k: 'credit', to: by, name: agent.name } });
    }
    this.lan.send({
      t: 'ev',
      e: { k: 'dmg', to: agent.id, a: amount, part, hp: agent.health, killed: r.killed, fx: this.game.player.position.x, fz: this.game.player.position.z },
    });
    return r;
  }

  // 记一个对战击杀：自己的计数往上走，房间名单里同步
  credit(name) {
    this.pvpKills++;
    this.lan.reportKills(this.pvpKills);
    this.game.hud.setScore(this.pvpKills);
    this.game.hud.notice(`击倒 ${name}`, 1800, 'wave');
    this.game.audio.play('waveClear', { volume: 0.5 });
  }

  // 客人的子弹交给房主判定
  resolveGuestShot(shooterId, origin, dir, damage) {
    const g = this.game;
    const hit = g.weapons.hitscan(origin, dir, 320);
    if (!hit) return;
    if (hit.enemy) {
      const r = g.weapons.strike(hit, damage, dir, { by: shooterId });
      this.lan.send({
        t: 'ev',
        e: { k: 'hit', by: shooterId, p: [hit.point.x, hit.point.y, hit.point.z], killed: r.killed, hs: r.headshot, kind: hit.enemy.kind },
      });
    } else {
      this.lan.send({ t: 'ev', e: { k: 'miss', by: shooterId, p: [hit.point.x, hit.point.y, hit.point.z], s: hit.surface } });
      g.fx.impact(hit.point, hit.normal, hit.surface, { decal: true });
    }
  }

  // ---- 收消息 ----
  onMsg(m) {
    const s = this.lan.state;
    if (m.t === 'p') {
      let a = this.remotes.get(m.id);
      if (!a) {
        const who = (s.players || []).find((p) => p.id === m.id);
        a = new RemoteAgent({ id: m.id, name: who?.name || '玩家', scene: this.scene });
        this.remotes.set(m.id, a);
      }
      a.target.set(m.x, m.y, m.z);
      if (a.position.lengthSq() === 0) a.position.copy(a.target); // 第一次直接把位置放到位
      a.yaw = m.yaw || 0;
      a.pitch = m.pitch || 0;
      a.crouch = m.cr || 0;
      a.speed = m.sp || 0;
      a.alive = !m.dead;
      a.health = m.hp ?? a.health;
      return;
    }
    if (m.t !== 'ev' || !m.e) return;
    const e = m.e;
    if (e.k === 'enemies' && this.proxies) { this.proxies.apply(e.l || []); return; }
    if (e.k === 'shot' && this.isHost) {
      this.resolveGuestShot(m.id, new THREE.Vector3(e.o[0], e.o[1], e.o[2]), new THREE.Vector3(e.d[0], e.d[1], e.d[2]).normalize(), e.dmg || 30);
      return;
    }
    if (e.k === 'hit' && e.by === s.me) {
      this.game.hud.hitmarker(!!e.killed);
      if (e.killed) {
        this.game.killFeedback(e.kind === 'drone' ? 'drone' : 'soldier', { headshot: !!e.hs });
        this.lan.reportKills(this.game.kills);
      } else this.game.audio.play('hitmarker', { volume: 0.5 });
      return;
    }
    if (e.k === 'credit' && e.to === s.me) { this.credit(e.name); return; }
    if (e.k === 'dmg' && e.to === s.me) {
      const p = this.game.player;
      if (!p.alive) return;
      p.takeDamage(e.a, new THREE.Vector3(e.fx, p.position.y, e.fz), 'player');
      if (e.killed) this.game.onNetDeath?.();
      return;
    }
    if (e.k === 'exfilCall') {
      // 房主打完了：客人也点燃绿烟，自己走到登机坪（按 F 登机由各人自己按）
      if (!this.isHost && this.game.state === 'playing') {
        this.game.cleared = this.game.missionWaves;
        this.game.startExfil();
      }
      return;
    }
    if (e.k === 'exfil') {
      // 房主已经登机：客人不用再走，直接进登机演出
      if (!this.isHost && this.game.state === 'playing') { this.game.cleared = this.game.missionWaves; this.game.boardHeli(); }
      return;
    }
  }

  // 自己开枪：客人把射线发给房主判定
  sendShot(damage) {
    if (this.isHost) return;
    const cam = this.game.camera, p = this.game.player;
    cam.getWorldDirection(_d);
    _o.copy(p.eye);
    this.lan.send({ t: 'ev', e: { k: 'shot', o: [+_o.x.toFixed(2), +_o.y.toFixed(2), +_o.z.toFixed(2)], d: [+_d.x.toFixed(4), +_d.y.toFixed(4), +_d.z.toFixed(4)], dmg: Math.round(damage) } });
  }

  dispose() {
    for (const a of this.remotes.values()) a.dispose(this.scene);
    this.remotes.clear();
    this.proxies?.clear();
  }
}
