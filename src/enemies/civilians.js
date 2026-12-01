// 平民 / 人质：场上几个不参战的人。不能打——子弹和刀打中要扣金币（game.js 的 onCivilianHit）。
// 平时在自己的落脚点附近慢走，玩家靠近就举手、被枪指着就站着不动，太近或者听见枪声就抱头跑开。
// 用 net/avatar.js 的盒子人形，和撤离小队同一套模型，只是不拿枪、穿便装。
import * as THREE from 'three';
import { Avatar } from '../net/avatar.js';

const CIV = {
  worker: { body: 0xb06a2a, vest: 0xd8dcd6, helmet: 0xc9a227, visor: 0x1b1b1b, pack: 0x6b5326, pants: 0x3a4652, boots: 0x2a2a2a, skin: 0xa87b52, plate: '#ffe6a8' },
  white: { body: 0xd3d7d2, vest: 0x8a8f86, helmet: 0x3a3f44, visor: 0x14181c, pack: 0xbfc4bd, pants: 0x2f3a45, boots: 0x202020, skin: 0x8a6647, plate: '#ffffff' },
  hostage: { body: 0x6f7f8c, vest: 0x8a8f86, helmet: 0x2b2f34, visor: 0x101315, pack: 0x59636c, pants: 0x39322c, boots: 0x1e1e1e, skin: 0xb08462, plate: '#ffd7a8' },
};
const NAMES = { worker: '码头工人', white: '平民', hostage: '人质' };
const SPEED = { idle: 0.75, flee: 3.4 };
const FLEE_FROM_GUN = 16; // 听见枪声的半径（米），跑开几秒
const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class Civilians {
  constructor({ scene, phys, level, fx, audio }) {
    this.scene = scene;
    this.phys = phys;
    this.level = level;
    this.fx = fx;
    this.audio = audio;
    this.kind = 'civilian';
    this.time = 0;
    this.list = [];
    this.onHit = null; // (civ, { fatal }) => void，game.js 里扣金币、出提示
    this.onPanic = null; // (civ) => void，第一次被吓到时叫一声
    this.build();
  }

  // 落点：用各分区自己的出生点错开一点，保证站得住（resolve 会把卡进墙里的推开，groundHeight 给标高）
  build() {
    const spawns = (this.level?.spawns || []).filter((p) => p.zone);
    const byZone = new Map();
    for (const p of spawns) if (!byZone.has(p.zone)) byZone.set(p.zone, []);
    for (const p of spawns) byZone.get(p.zone).push(p);
    const picks = [];
    const want = { yard: 2, warehouse: 1, office: 1, street: 1 };
    for (const [zone, n] of Object.entries(want)) {
      const pool = (byZone.get(zone) || []).slice().sort((a, b) => b.x - a.x);
      for (let i = 0; i < n && pool.length; i++) picks.push({ zone, p: pool[(i * 2 + 1) % pool.length] });
    }
    for (let i = 0; i < picks.length; i++) {
      const { zone, p } = picks[i];
      const kind = i % 5 === 4 ? 'hostage' : i % 3 === 0 ? 'white' : 'worker';
      const pos = new THREE.Vector3((p.x || 0) + 1.1, p.y || 0, (p.z || 0) + 0.9);
      this.snap(pos, p.y || 0);
      const a = new Avatar({ name: NAMES[kind], weapon: false, gear: false, look: CIV[kind], plate: CIV[kind].plate });
      // 投影只留躯干和两条腿：小块头不投影，省掉一堆阴影绘制，地面上的影子照样有
      a.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
      a.torso.castShadow = true;
      a.legL.children[0].castShadow = true;
      a.legR.children[0].castShadow = true;
      a.setVisible(false);
      this.scene.add(a.root);
      this.list.push({
        id: i, kind, zone, avatar: a, hp: 40, alive: true, fined: false,
        pos, home: pos.clone(), yaw: Math.random() * Math.PI * 2, speed: 0, hands: 0,
        state: 'idle', t: Math.random() * 2, waitT: 0, dir: new THREE.Vector3(),
        panicT: 0, deadT: 0,
      });
    }
  }

  // 吸到脚下能站的地面，并从碰撞体里推出来
  snap(pos, y) {
    const g = this.phys.groundHeight(pos.x, pos.z, 0.32, y + 0.7, 0.7);
    pos.y = Math.max(0, g);
    this.phys.resolve(pos, 0.34, pos.y, pos.y + 1.7, 0.45);
    const g2 = this.phys.groundHeight(pos.x, pos.z, 0.32, pos.y + 0.7, 0.7);
    pos.y = Math.max(0, g2);
  }

  reset() {
    for (const c of this.list) {
      c.alive = true;
      c.hp = 40;
      c.fined = false;
      c.pos.copy(c.home);
      c.yaw = Math.random() * Math.PI * 2;
      c.state = 'idle';
      c.t = Math.random() * 2;
      c.panicT = 0;
      c.deadT = 0;
      c.speed = 0;
      c.hands = 0;
      c.avatar.setVisible(true);
      c.avatar.dead = false;
      c.avatar.pose({ x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, speed: 0 }, 0.016);
    }
  }

  clear() { for (const c of this.list) c.avatar.setVisible(false); }

  // 枪声、爆炸：附近的人抱头跑开
  alarm(x, z, radius = FLEE_FROM_GUN) {
    for (const c of this.list) {
      if (!c.alive) continue;
      const d = Math.hypot(c.pos.x - x, c.pos.z - z);
      if (d > radius || c.panicT > 0) continue;
      c.panicT = 3.2 + Math.random() * 2;
      c.state = 'flee';
      c.dir.set(c.pos.x - x, 0, c.pos.z - z);
      if (c.dir.lengthSq() < 1e-4) c.dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      c.dir.normalize();
      if (this.onPanic) this.onPanic(c);
      this.audio?.play?.('npcAlert', { position: c.pos, volume: 0.7 });
    }
  }

  update(dt, player) {
    if (!(dt > 0)) return;
    this.time += dt;
    for (const c of this.list) this.step(c, dt, player);
  }

  step(c, dt, player) {
    const a = c.avatar;
    if (!c.alive) {
      c.deadT += dt;
      a.pose({ x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, dead: true }, dt);
      if (c.deadT > 24) a.setVisible(false);
      return;
    }
    const p = player?.position;
    const d = p ? Math.hypot(p.x - c.pos.x, p.z - c.pos.z) : 99;
    c.panicT = Math.max(0, c.panicT - dt);

    // 玩家很近：举手站着；太近（贴脸）就转身跑
    let hands = 0;
    if (p && player.alive && d < 7.5) {
      hands = 1;
      if (d < 2.6 && c.state !== 'flee') {
        c.state = 'flee';
        c.dir.set(c.pos.x - p.x, 0, c.pos.z - p.z).normalize();
        c.panicT = Math.max(c.panicT, 1.6);
      }
    }

    let speed = 0;
    if (c.state === 'flee') {
      // 跑开：躲到离现场远一点的地方，跑够时间或者撞墙就停下喘气
      if (c.panicT <= 0) { c.state = 'idle'; c.waitT = 1.5 + Math.random(); }
      else {
        speed = SPEED.flee;
        c.yaw = Math.atan2(-c.dir.x, -c.dir.z);
      }
    } else {
      // 平时：在落脚点附近慢慢挪，走两步停一会儿，停的时候东张西望
      c.t -= dt;
      if (c.t <= 0) {
        c.waitT -= dt;
        if (c.waitT > 0) { speed = 0; c.yaw += (Math.random() - 0.5) * dt * 3; }
        else {
          const ang = Math.random() * Math.PI * 2, r = 1 + Math.random() * 4;
          _v.set(c.home.x + Math.cos(ang) * r, c.home.y, c.home.z + Math.sin(ang) * r);
          c.dir.set(_v.x - c.pos.x, 0, _v.z - c.pos.z);
          if (c.dir.lengthSq() < 0.04) c.dir.set(1, 0, 0);
          c.dir.normalize();
          c.t = 2.4;
          c.waitT = Math.random() < 0.4 ? 1.2 + Math.random() : 0;
          c.yaw = Math.atan2(-c.dir.x, -c.dir.z);
        }
      } else speed = SPEED.idle;
    }

    if (speed > 0) {
      _v.set(c.pos.x + c.dir.x * speed * dt, c.pos.y, c.pos.z + c.dir.z * speed * dt);
      const g = this.phys.groundHeight(_v.x, _v.z, 0.32, c.pos.y + 0.8, 0.8);
      // 台阶太高、或者前面是空的（月台边）就不走，换个方向
      if (Math.abs(g - c.pos.y) > 0.9) { c.dir.set(-c.dir.z, 0, c.dir.x); c.yaw = Math.atan2(-c.dir.x, -c.dir.z); speed = 0; }
      else {
        const before = _v.x + _v.z;
        this.phys.resolve(_v, 0.34, g, g + 1.7, 0.45);
        if (Math.abs(_v.x + _v.z - before) > 1e-4 && c.state !== 'flee') { c.dir.set(-c.dir.z, 0, c.dir.x); c.yaw = Math.atan2(-c.dir.x, -c.dir.z); }
        c.pos.set(_v.x, g, _v.z);
      }
    }
    c.hands += (hands - c.hands) * Math.min(1, dt * 8);
    a.pose({ x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, speed, hands: c.hands }, dt);
  }

  // 命中检测（武器射线）：胸和头两个球，够精确也够便宜
  raycast(origin, dir, maxDist = 500) {
    let best = null, bd = maxDist;
    for (const c of this.list) {
      if (!c.alive || !c.avatar.root.visible) continue;
      for (const [h, r] of [[1.12, 0.44], [1.62, 0.26]]) {
        _d.set(c.pos.x - origin.x, c.pos.y + h - origin.y, c.pos.z - origin.z);
        const t = _d.dot(dir);
        if (t < 0 || t - r > bd) continue;
        const d2 = _d.lengthSq() - t * t;
        if (d2 > r * r) continue;
        const dist = t - Math.sqrt(Math.max(0, r * r - d2));
        if (dist >= 0 && dist < bd) {
          bd = dist;
          best = { target: c, dist, part: 'torso', point: new THREE.Vector3(origin.x + dir.x * dist, origin.y + dir.y * dist, origin.z + dir.z * dist) };
        }
      }
    }
    return best;
  }

  // 打中平民：不还手、不算击杀，直接倒下（game.js 扣金币）。返回 killed:false，别给击杀标记
  hit(c, damage, point, dir) {
    if (!c || !c.alive) return { killed: false, headshot: false };
    c.hp -= damage;
    const first = !c.fined;
    c.fined = true;
    const at = point || _v.copy(c.pos).setY(c.pos.y + 1.1);
    this.fx?.impact?.(at, dir ? _d.copy(dir).negate() : _d.set(0, 1, 0), 'flesh');
    this.audio?.play?.('bodyHit', { position: at, volume: 0.9 });
    if (c.hp <= 0) {
      c.alive = false;
      c.deadT = 0;
      this.audio?.play?.('npcDeath', { position: c.pos, volume: 0.9 });
      c.avatar.pose({ x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, dead: true }, 0.016);
      this.onHit?.(c, { fatal: true, first });
    } else {
      this.onHit?.(c, { fatal: false, first });
      this.alarm(c.pos.x, c.pos.z, 30);
    }
    return { killed: false, headshot: false };
  }
}
