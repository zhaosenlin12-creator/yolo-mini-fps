// 客人端的敌人替身：合作的敌人由房主算 AI，房主每 100 毫秒发一份快照（位置、朝向、死活、是不是无人机），
// 这里按 id 维护对应的模型。本地不做 AI、不做命中判定——打中了是房主算完再把结果发回来。
// 这样客人看到的敌人和房主那边最多差 100 毫秒，局域网里几乎看不出来，也不用把整套 AI 复制一份。
import * as THREE from 'three';
import { Avatar } from './avatar.js';

// 无人机替身：机体、四条臂、四个转动的桨盘、红色航灯
function buildDrone() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.62), new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.5, roughness: 0.5 }));
  g.add(body);
  const armMat = new THREE.MeshStandardMaterial({ color: 0x1b1f24, metalness: 0.6, roughness: 0.4 });
  const rotors = [];
  for (const [x, z] of [[-0.52, -0.42], [0.52, -0.42], [-0.52, 0.42], [0.52, 0.42]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x) * 2, 0.05, 0.06), armMat);
    arm.position.set(x / 2, 0.02, z / 2);
    g.add(arm);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.34, 12), new THREE.MeshBasicMaterial({ color: 0x9fb4c8, transparent: true, opacity: 0.22, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, 0.1, z);
    g.add(disc);
    rotors.push(disc);
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 8), armMat);
    pod.position.set(x, 0.04, z);
    g.add(pod);
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3a22 }));
  lamp.position.set(0, 0.16, -0.28);
  g.add(lamp);
  return { root: g, rotors };
}

export class EnemyProxies {
  constructor(scene) {
    this.scene = scene;
    this.map = new Map(); // id → { kind, avatar|drone, last }
    this.time = 0;
  }

  // list：房主发来的敌人数组 [{ i, x, y, z, yaw, a（活着）, d（无人机）, n（名字/编号） }]
  apply(list) {
    const seen = new Set();
    for (const e of list) {
      seen.add(e.i);
      let p = this.map.get(e.i);
      if (!p) {
        if (e.d) {
          const d = buildDrone();
          this.scene.add(d.root);
          p = { kind: 'drone', drone: d, last: { x: e.x, y: e.y, z: e.z, yaw: e.yaw || 0 } };
        } else {
          const a = new Avatar({ team: 'enemy', name: '' });
          this.scene.add(a.root);
          p = { kind: 'soldier', avatar: a, last: { x: e.x, y: e.y, z: e.z, yaw: e.yaw || 0 } };
        }
        this.map.set(e.i, p);
      }
      p.target = e;
      p.seen = this.time;
    }
    // 快照里没有的（房主那边收回了 / 换了一波）就移除
    for (const [id, p] of this.map) {
      if (seen.has(id)) continue;
      this.scene.remove(p.drone?.root || p.avatar.root);
      p.avatar?.dispose();
      this.map.delete(id);
    }
  }

  update(dt) {
    this.time += dt;
    // 位置向最近一次快照靠拢：两次快照之间插值，画面上不会一格一格跳
    const k = Math.min(1, dt * 9);
    for (const p of this.map.values()) {
      const e = p.target, l = p.last;
      l.x += (e.x - l.x) * k;
      l.y += (e.y - l.y) * k;
      l.z += (e.z - l.z) * k;
      l.yaw += ((e.yaw || 0) - l.yaw) * k;
      const dead = e.a === false;
      if (p.kind === 'drone') {
        p.drone.root.visible = !dead;
        p.drone.root.position.set(l.x, l.y, l.z);
        p.drone.root.rotation.y = l.yaw;
        const spin = dt * 40;
        for (const r of p.drone.rotors) r.rotation.z += spin;
      } else {
        p.avatar.setVisible(!dead);
        if (!dead) p.avatar.pose({ x: l.x, y: l.y, z: l.z, yaw: l.yaw, speed: e.m ?? 0 }, dt);
        else p.avatar.pose({ x: l.x, y: l.y, z: l.z, yaw: l.yaw, dead: true }, dt);
      }
    }
  }

  clear() {
    for (const p of this.map.values()) {
      this.scene.remove(p.drone?.root || p.avatar.root);
      p.avatar?.dispose();
    }
    this.map.clear();
  }
}
