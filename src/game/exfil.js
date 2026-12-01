// 撤离点：清完最后一个区域后，登机坪上点起一柱绿烟，玩家自己走过去，靠近后按 F 登机。
// 这一片有 45% 的概率被埋了雷（MINE_CHANCE）：踩上去当场炸死，撤离前最后一段路得看着脚下走。
// 绿烟用现成的烟粒子（fx.smoke）一层层往上顶，外面再套一道加色光柱，隔着箱墙、雨雾也认得出方向。
// 坪心那一道光柱只有在待撤离时看得见，登机演出开始（直升机出现）就收掉，免得穿过机身。
import * as THREE from 'three';

export const MINE_CHANCE = 0.45; // 登机坪这一片被布雷的概率
const NEAR = 6.2;                // 走进这个半径就能按 F 登机
const SMOKE = 0x3bff96;          // 信号绿
const BEAM_H = 42;               // 光柱高度（米）
const PUFF_EVERY = 0.1;          // 烟柱的发射间隔
const HAZE_EVERY = 0.22;         // 贴地薄雾的发射间隔（比烟柱密，地上才铺得出一片绿）
const MINE_R = 1.2;              // 踩雷判定半径
const LED_R = 3.5;               // 引信的微光：离这么近才看得见，算是埋着的雷唯一的破绽
const FADE = 0.9;                // 绿烟从无到有的时间

const rand = (a, b) => a + Math.random() * (b - a);

export class ExfilPoint {
  constructor({ scene, fx, audio, pad, phys }) {
    Object.assign(this, { scene, fx, audio, phys });
    this.pad = { x: pad.x, z: pad.z };
    this.time = 0;
    this.acc = 0;
    this.hazeAcc = 0;
    this.active = false;
    this.mined = false;
    this.mines = [];

    // root 一直留在场景里：里面的 PointLight 只有父节点可见时才被算进灯光数量。
    // 灯要是等撤离那一刻才进场景，程序缓存键就变了，全场受光材质都要重编（本机实测那一帧卡 100 秒）。
    // 所以灯从开局就挂在场景里，只是强度 0；平时看不见的是下面这几个网格
    const root = (this.root = new THREE.Group());
    scene.add(root);

    // 光柱：外面一圈淡的，里面一根亮的。加色混合、不写深度，穿过箱墙也能看见（是刻意的：它是路标）
    const beam = (r0, r1) => {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(r0, r1, BEAM_H, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: SMOKE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
          depthWrite: false, side: THREE.DoubleSide, fog: false,
        }),
      );
      m.position.set(this.pad.x, BEAM_H / 2, this.pad.z);
      root.add(m);
      return m;
    };
    this.beamOuter = beam(1.15, 2.5);
    this.beamCore = beam(0.26, 0.6);

    // 坪心的信号弹：一小团刺眼的绿光，远处隔着雨雾也认得出
    this.flare = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 12, 10),
      new THREE.MeshBasicMaterial({
        color: 0x8dffbc, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, fog: false,
      }),
    );
    this.flare.position.set(this.pad.x, 0.45, this.pad.z);
    root.add(this.flare);

    // 地上一圈绿光：脚下这一片就是登机坪
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(5.4, 6.6, 64),
      new THREE.MeshBasicMaterial({
        color: SMOKE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(this.pad.x, 0.035, this.pad.z);
    root.add(this.ring);

    // 绿光也照在机体和地面上，烟柱根上不至于是一片灰
    this.light = new THREE.PointLight(SMOKE, 0, 26, 2);
    this.light.position.set(this.pad.x, 2.6, this.pad.z);
    root.add(this.light);

    this.mineGroup = new THREE.Group();
    root.add(this.mineGroup);
    this.mineMat = new THREE.MeshStandardMaterial({ color: 0x24271f, roughness: 0.95, metalness: 0.1 });
    this.ledMat = new THREE.MeshBasicMaterial({ color: 0x2bff70, transparent: true, opacity: 0, depthWrite: false });
    this.setVisible(false);
  }

  // 显隐只切这几个网格，不动 root：灯必须一直算在场景里，不然灯光数量一变就要全场重编着色器
  setVisible(v) {
    this.beamOuter.visible = v;
    this.beamCore.visible = v;
    this.flare.visible = v;
    this.ring.visible = v;
    this.mineGroup.visible = v;
    if (!v) this.light.intensity = 0;
  }

  // 开始撤离：布雷与否在这一刻定（一次撤离只掷一次）
  start(playerPos) {
    this.time = 0;
    this.acc = this.hazeAcc = 0;
    this.active = true;
    this.setVisible(true);
    this.mined = Math.random() < MINE_CHANCE;
    this.clearMines();
    if (this.mined) this.layMines(playerPos);
  }

  // 收工：光柱和烟一起灭掉。已经飘出来的烟粒子留在世界里自然散（正好是旋翼下洗的样子）
  stop() {
    this.active = false;
    this.setVisible(false);
    this.clearMines();
  }

  clearMines() {
    for (const m of this.mines) this.mineGroup.remove(m.root);
    this.mines.length = 0;
  }

  // 布雷：一半沿玩家这一侧到坪心的直线上铺（走得越直越容易踩），一半撒在坪边一圈
  layMines(pos) {
    const p = this.pad;
    const dx = p.x - (pos?.x ?? p.x), dz = p.z - (pos?.z ?? p.z + 10);
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    const far = Math.min(11, Math.max(5.5, len * 0.9));
    // 别埋到玩家脚底下：开局就站在雷上，连反应的机会都没有
    const safe = (x, z) => !pos || (x - pos.x) ** 2 + (z - pos.z) ** 2 > 2.8 * 2.8;
    for (let i = 0; i < 7; i++) {
      const d = rand(4.4, far), side = rand(-1.6, 1.6);
      const x = p.x - ux * d - uz * side, z = p.z - uz * d + ux * side;
      if (safe(x, z)) this.addMine(x, z);
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2, r = rand(4.6, 8.4);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (safe(x, z)) this.addMine(x, z);
    }
  }

  addMine(x, z) {
    const g = new THREE.Group();
    // 埋着的雷：只有一圈压平的土色，走快了根本看不见
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.03, 12), this.mineMat);
    disc.position.y = 0.015;
    g.add(disc);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.02, 10), this.mineMat);
    plate.position.y = 0.035;
    g.add(plate);
    // 引信的微光：平时不亮，走近了才一闪一闪
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), this.ledMat.clone());
    led.position.y = 0.05;
    g.add(led);
    g.position.set(x, 0, z);
    this.mineGroup.add(g);
    this.mines.push({ x, z, root: g, led, armed: true, ph: Math.random() * 6.28 });
  }

  // 踩上了返回那颗雷（调用方负责炸），否则 null
  step(pos) {
    if (!this.mined) return null;
    for (const m of this.mines) {
      if (!m.armed) continue;
      const dx = pos.x - m.x, dz = pos.z - m.z;
      if (dx * dx + dz * dz < MINE_R * MINE_R) { m.armed = false; return m; }
    }
    return null;
  }

  // 到坪心的距离（米）
  distTo(pos) {
    return Math.hypot(pos.x - this.pad.x, pos.z - this.pad.z);
  }

  near(pos) {
    return this.distTo(pos) < NEAR;
  }

  update(dt, pos) {
    if (!this.active || !(dt > 0)) return;
    this.time += dt;
    const t = this.time;
    const k = Math.min(1, t / FADE);
    // 走近了收光：站在坪边时这一道加色光柱会糊满整个画面，十几米内按距离压下去
    const d = pos ? Math.hypot(pos.x - this.pad.x, pos.z - this.pad.z) : 40;
    const close = Math.min(1, Math.max(0, (d - 4) / 12));
    // 光柱呼吸：不规律的一点点闪，像是有台信号灯在打
    const pulse = 0.82 + 0.18 * Math.sin(t * 5.3) * Math.sin(t * 1.7 + 0.6);
    this.beamOuter.material.opacity = 0.16 * k * pulse * close;
    this.beamCore.material.opacity = 0.34 * k * pulse * close;
    this.flare.material.opacity = 0.9 * k * (0.75 + 0.25 * Math.sin(t * 7.1));
    const fs = 1 + 0.12 * Math.sin(t * 7.1);
    this.flare.scale.set(fs, fs, fs);
    this.ring.material.opacity = 0.34 * k * (0.9 + 0.1 * Math.sin(t * 2.4)) * (0.35 + 0.65 * close);
    this.light.intensity = 9 * k * (0.9 + 0.1 * Math.sin(t * 4.1));

    // 烟柱：从坪心往上顶，越往上越大越淡（fx.smoke 里每颗自己会胀、会散）。
    // 颗不能太大：站在坪边时它会糊在镜头上，整片变绿
    this.acc += dt;
    while (this.acc > PUFF_EVERY) {
      this.acc -= PUFF_EVERY;
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.55;
      this.fx?.smoke?.(
        { x: this.pad.x + Math.cos(a) * r, y: 0.5, z: this.pad.z + Math.sin(a) * r },
        { color: SMOKE, size: 2.4, life: 4.2, rise: 3.0 + Math.random() * 1.8, count: 1 },
      );
    }
    // 贴地的一层薄雾：让绿烟在地上铺开一片，站在远处看是一团绿，不是一根柱子
    this.hazeAcc += dt;
    if (this.hazeAcc > HAZE_EVERY) {
      this.hazeAcc = 0;
      const a = Math.random() * Math.PI * 2, r = rand(1.2, 4.2);
      this.fx?.smoke?.(
        { x: this.pad.x + Math.cos(a) * r, y: 0.15, z: this.pad.z + Math.sin(a) * r },
        { color: SMOKE, size: 2.5, life: 4.4, rise: 0.45 + Math.random() * 0.45, count: 1 },
      );
    }

    // 引信的微光：只给走近的那几颗，一闪一闪
    if (!pos) return;
    for (const m of this.mines) {
      if (!m.armed) continue;
      const d2 = (pos.x - m.x) ** 2 + (pos.z - m.z) ** 2;
      const on = d2 < LED_R * LED_R && (t * 2.6 + m.ph) % 1 < 0.34;
      m.led.material.opacity = on ? 0.9 : 0;
    }
  }
}
