// 场上的可互动目标：可引爆的油桶、可切断的警报箱。
// 油桶是一枪就炸的独立网格（不像场景里那些合批的装饰桶），炸开对附近的人、无人机和玩家都算伤害，
// 离得近的油桶会跟着一起炸。警报箱是立在开阔处的红盒子：被发现后警报响，30 秒后两处门刷援兵，
// 在倒计时里走到箱子前按 F 切断就能把援兵叫停（见 game.js 的 alarm 状态机）。
import * as THREE from 'three';

const BARREL_R = 0.29, BARREL_H = 0.88;
const BARREL_COLORS = [0xb23a1e, 0xa8451c, 0x8f2f1a];
const BAND = 0xd8b32a;
const ALARM_ARMED = 0xff3b2a, ALARM_CUT = 0x2e4636;

// 每个区放几个油桶（油桶按该区的出生点错开摆，保证落在能站人的空地上）
const HAZARD = { yard: 2, warehouse: 2, office: 2, street: 2, rooftop: 1 };

const _v = new THREE.Vector3(), _n = new THREE.Vector3();

// 射线和一根立着的油桶相交：先解侧面的二次方程，再补一下顶盖（从上往下打）。返回最近的距离，没打中返回 null
function barrelHit(o, d, pos) {
  let t = null;
  const ox = o.x - pos.x, oz = o.z - pos.z;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-6) {
    const b = ox * d.x + oz * d.z, c = ox * ox + oz * oz - BARREL_R * BARREL_R;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t1 = (-b - Math.sqrt(disc)) / a;
      if (t1 >= 0) {
        const y = o.y + d.y * t1;
        if (y >= pos.y && y <= pos.y + BARREL_H) t = t1;
      }
    }
  }
  if (Math.abs(d.y) > 1e-6) {
    const tt = (pos.y + BARREL_H - o.y) / d.y;
    if (tt >= 0 && (t == null || tt < t)) {
      const x = o.x + d.x * tt - pos.x, z = o.z + d.z * tt - pos.z;
      if (x * x + z * z <= BARREL_R * BARREL_R) t = tt;
    }
  }
  return t;
}

export class Sabotage {
  constructor({ scene, phys, mats, level, fx, audio }) {
    Object.assign(this, { scene, phys, mats, level, fx, audio });
    this.kind = 'barrel'; // 武器射线按 kind 分派：子弹打中桶走这里，命中音效算金属
    this.barrels = [];
    this.boxes = [];
    this.fuses = []; // 连锁引爆的引信 { b, t }
    this.onBlast = null; // ({ x, y, z, radius, power }) => void，伤害结算交给 game
    this.onCut = null; // (box) => void
    this.group = new THREE.Group();
    this.group.name = 'sabotage';
    scene.add(this.group);
    this.build();
  }

  build() {
    const spawns = (this.level?.spawns || []).filter((p) => p.zone && p.y !== undefined);
    const byZone = new Map();
    for (const p of spawns) {
      if (!byZone.has(p.zone)) byZone.set(p.zone, []);
      byZone.get(p.zone).push(p);
    }
    let seed = 1;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const [zone, n] of Object.entries(HAZARD)) {
      const pool = byZone.get(zone) || [];
      if (!pool.length) continue;
      for (let i = 0; i < n; i++) {
        const p = pool[(i * 2 + 1) % pool.length];
        const a = rand() * Math.PI * 2, r = 1.4 + rand() * 0.9;
        this.addBarrel(p.x + Math.cos(a) * r, (p.y || 0), p.z + Math.sin(a) * r, seed % BARREL_COLORS.length);
      }
      // 警报箱：同区最后一处出生点旁边，稍微错开，免得和油桶叠在一起
      const q = pool[pool.length - 1];
      this.addBox(zone, q.x - 1.3, q.y || 0, q.z - 1.3);
    }
  }

  snap(pos, y = 0) {
    this.phys.resolve(pos, 0.34, y, y + 1.6, 0.5);
    const g = this.phys.groundHeight(pos.x, pos.z, 0.32, y + 0.8, 0.8);
    pos.y = Math.max(0, g);
    return pos;
  }

  addBarrel(x, y, z, colorIndex = 0) {
    const pos = this.snap(new THREE.Vector3(x, y, z), y);
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(BARREL_R, BARREL_R, BARREL_H, 20, 1),
      this.mats.paint(BARREL_COLORS[colorIndex % BARREL_COLORS.length], { wear: 0.5, dirt: 0.7, rough: 0.44 }),
    );
    body.position.y = BARREL_H / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    // 中间那道黄色警示环（不投影，省阴影绘制），顶盖靠圆柱自带的面
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(BARREL_R + 0.012, BARREL_R + 0.012, 0.15, 20, 1, true),
      this.mats.paint(BAND, { wear: 0.35, dirt: 0.6, rough: 0.4 }),
    );
    band.position.y = 0.46;
    band.castShadow = false;
    g.add(body, band);
    g.position.copy(pos);
    g.rotation.y = Math.random() * Math.PI * 2;
    g.updateMatrixWorld(true);
    this.group.add(g);
    const cyl = this.phys.addCyl(pos.x, pos.z, BARREL_R, pos.y, pos.y + BARREL_H, 'metal');
    this.barrels.push({
      pos, mesh: g, body, cyl, alive: true,
      radius: 6.2, power: 250, bounds: new THREE.Sphere(pos.clone().setY(pos.y + BARREL_H / 2), 0.95),
    });
  }

  addBox(zone, x, y, z) {
    const pos = this.snap(new THREE.Vector3(x, y, z), y);
    const g = new THREE.Group();
    const steel = this.mats.steelDark;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.25, 10), steel);
    pole.position.y = 0.625;
    pole.castShadow = false;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.2), this.mats.paint(0xb5352a, { wear: 0.3, dirt: 0.5, rough: 0.45 }));
    cab.position.y = 1.32;
    cab.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.02), this.mats.paint(BAND, { wear: 0.2, dirt: 0.3, rough: 0.4 }));
    stripe.position.set(0, 1.19, 0.105);
    const ledMat = this.mats.emissive(ALARM_ARMED, 5).clone(); // 每个箱子自己一盏灯，倒计时闪烁互不影响
    // 正面一块灯板 + 顶上警示灯球：从哪边走过来都看得见它在闪
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.03), ledMat);
    led.position.set(0, 1.4, 0.115);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), ledMat);
    beacon.position.y = 1.575;
    g.add(pole, cab, stripe, led, beacon);
    g.position.copy(pos);
    g.rotation.y = Math.atan2(-(this.level.spawn?.x ?? 0) + pos.x, -(this.level.spawn?.z ?? 0) + pos.z) + Math.PI;
    this.group.add(g);
    this.phys.addCyl(pos.x, pos.z, 0.16, pos.y, pos.y + 1.1, 'metal');
    this.boxes.push({ zone, pos, mesh: g, led, lamps: [led, beacon], ledMat, armedMat: ledMat, cut: false, t: Math.random() * 3 });
  }

  // 新一局：炸掉的桶长回来、切过的箱子复位
  reset() {
    this.fuses.length = 0;
    for (const b of this.barrels) {
      if (b.alive) continue;
      b.alive = true;
      b.mesh.visible = true;
      b.cyl = this.phys.addCyl(b.pos.x, b.pos.z, BARREL_R, b.pos.y, b.pos.y + BARREL_H, 'metal');
      this.phys.grid = null;
    }
    for (const box of this.boxes) {
      box.cut = false;
      box.fast = false;
      box.mesh.rotation.z = 0;
      box.ledMat = box.armedMat;
      for (const m of box.lamps) m.material = box.armedMat;
      box.armedMat.emissiveIntensity = 5;
    }
  }

  // 找玩家脚边能切的箱子（没切断的），没有就返回 null
  nearBox(p, r = 2.4) {
    let best = null, bd = r;
    for (const b of this.boxes) {
      if (b.cut) continue;
      const d = Math.hypot(b.pos.x - p.x, b.pos.z - p.z);
      if (d < bd && Math.abs(b.pos.y - p.y) < 2.4) { bd = d; best = b; }
    }
    return best;
  }

  boxOf(zone) { return this.boxes.find((b) => b.zone === zone) || null; }
  isCut(zone) { return !!this.boxOf(zone)?.cut; }

  // 切断：指示灯灭、冒一下火花，本区不再叫援兵
  cut(box) {
    if (!box || box.cut) return false;
    box.cut = true;
    const dark = this.mats.emissive(ALARM_CUT, 1.2);
    for (const m of box.lamps) m.material = dark;
    box.mesh.rotation.z = 0.06;
    this.fx?.sparks?.(box.pos.clone().setY(box.pos.y + 1.35), _v.set(0, 1, 0), 8);
    this.audio?.play?.('weaponSwitch', { position: box.pos, volume: 0.6, pitch: 1.5 });
    this.onCut?.(box);
    return true;
  }

  // 被子弹/刀打中：直接引爆，返回不算击杀（不给击杀标记）
  hit(b, damage, point, dir) {
    if (!b || !b.alive) return { killed: false, headshot: false };
    const at = point || b.bounds.center;
    this.fx?.impact?.(at, dir ? _n.copy(dir).negate() : _n.set(0, 1, 0), 'metal');
    this.audio?.play?.('ricochet', { position: at, volume: 0.7 });
    this.detonate(b);
    return { killed: false, headshot: false };
  }

  // 半径内还有别的桶就排一根引信，跟着炸
  detonate(b) {
    if (!b.alive) return;
    b.alive = false;
    b.mesh.visible = false;
    const cyl = b.cyl;
    if (cyl) {
      const i = this.phys.cyls.indexOf(cyl);
      if (i >= 0) this.phys.cyls.splice(i, 1);
      this.phys.grid = null;
    }
    const p = b.pos.clone().setY(b.pos.y + 0.45);
    this.fx?.explosion?.(p, { scale: 3.1 });
    this.audio?.play?.('droneExplode', { position: p, volume: 1 });
    this.audio?.play?.('impactGravel', { position: p, volume: 0.9 });
    this.onBlast?.({ x: b.pos.x, y: b.pos.y, z: b.pos.z, radius: b.radius, power: b.power });
    for (const o of this.barrels) {
      if (!o.alive) continue;
      if (Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z) < 5.2) this.fuses.push({ b: o, t: 0.12 + Math.random() * 0.16 });
    }
  }

  // 武器射线：圆柱求交（侧面 + 顶盖），先拿包围球粗筛
  raycast(origin, dir, maxDist = 500) {
    let best = null, bd = maxDist;
    for (const b of this.barrels) {
      if (!b.alive) continue;
      _v.copy(b.bounds.center).sub(origin);
      const tc = _v.dot(dir);
      if (tc < -b.bounds.radius || tc - b.bounds.radius > bd) continue;
      if (_v.lengthSq() - tc * tc > b.bounds.radius * b.bounds.radius) continue;
      const t = barrelHit(origin, dir, b.pos);
      if (t != null && t >= 0 && t < bd) {
        bd = t;
        best = { target: b, point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t), dist: t, part: 'body' };
      }
    }
    return best;
  }

  update(dt, player) {
    for (let i = this.fuses.length - 1; i >= 0; i--) {
      const f = this.fuses[i];
      f.t -= dt;
      if (f.t <= 0) { this.fuses.splice(i, 1); this.detonate(f.b); }
    }
    for (const b of this.boxes) {
      b.t += dt;
      if (b.cut) continue;
      // 警示灯：慢呼吸，倒计时时会由 game 改快（调 speed）
      const k = 0.55 + 0.45 * Math.sin(b.t * (b.fast ? 9 : 2.2));
      b.ledMat.emissiveIntensity = 2 + k * 6;
    }
  }
}
