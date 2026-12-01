// 撤离：清完一张图的区域后小队登机、垂直起飞离开。这一段不放玩家操作：
// 镜头自己走，玩家的位置被按时间轴推着走（player.update 在这一段里不跑，所以相机归这里控）。
// 飞机是用户给的 UH-60 扫描模型（src/game/plane_model.js）：机门在左舷，登机走侧门，
// 起飞靠旋翼转起来垂直爬升，不动机身姿态，所以不管停机坪多窄都能起飞，不从墙里穿出去。
import * as THREE from 'three';
import { Avatar } from '../net/avatar.js';

const T = { gather: 2.6, board: 1.4, lift: 4.0, fly: 4.5 }; // 各段时长（秒）
const TOTAL = T.gather + T.board + T.lift + T.fly;
const RISE = 18;      // 垂直爬升高度
const CRUISE = 34;    // 起飞后的前进速度（米/秒）
const SPIN = 24;      // 旋翼满速（弧度/秒）

const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;

export class Extraction {
  constructor({ scene, camera, level, heli }) {
    this.scene = scene;
    this.camera = camera;
    this.level = level;
    this.time = 0;
    this.running = false;
    this.done = false;
    this.exit = level.exit || { x: 19, z: -40 };
    // 机体与主旋翼是分开的两组：机身不转，只有旋翼绕轴心转
    this.plane = heli.root;
    this.rotor = heli.rotor;
    this.spin = 0;
    // 机头朝北（-Z），停机坪在 level.exit
    this.base = new THREE.Vector3(this.exit.x, 0, this.exit.z);
    // 三个电影机位：wide 拍登机、high 拍爬升。都放在十几米高，箱子堆和仓库都挡不住。
    // 机门在左舷（模型转过 180°，左舷是 -X），所以机位也放在 -X 一侧
    this.eye = new THREE.Vector3();
    const o = { wx: -7, wy: 8.5, wz: -5.5, hx: -14, hy: 15, hz: 10 };
    this.wide = new THREE.Vector3(this.exit.x + o.wx, o.wy, this.exit.z + o.wz);
    this.high = new THREE.Vector3(this.exit.x + o.hx, o.hy, this.exit.z + o.hz);
    this.plane.position.copy(this.base);
    this.plane.visible = false;
    scene.add(this.plane);
    this.squad = [new Avatar({ team: 'squad' }), new Avatar({ team: 'squad' })];
    for (const a of this.squad) { a.setVisible(false); scene.add(a.root); }
  }

  // 登机点：左舷机门下方；舱内点比门口再往里、往上
  doorFoot() { return new THREE.Vector3(this.base.x - 2.5, 0, this.base.z + 0.6); }
  inside() { return new THREE.Vector3(this.base.x - 0.6, 1.15, this.base.z + 0.4); }

  // player 的 position / yaw 在这一段由时间轴接管；小队从机尾一侧绕过来登机。
  // looks：小队两个人的外观（meta/characters.js 的 look），玩家在「角色」页买的那套
  start(player, squadNames = [], looks = null) {
    this.player = player;
    this.running = true;
    this.time = 0;
    this.done = false;
    this.spin = 0;
    this.rotor.rotation.y = 0;
    this.start = player.position.clone();
    this.eye.copy(this.camera.position);
    // 玩家是自己走到坪边按 F 的，眼睛这时候就贴着机身：起手把镜头往 wide 机位的方向挪三成、再抬高一点，
    // 从机身左舷外侧看着人绕到舱门，不会一头扎进机身，也不会退到墙里去
    this.eye.lerp(this.wide, 0.35);
    this.eye.y += 1.5;
    this.plane.visible = true;
    this.squad.forEach((a, i) => {
      const look = looks ? (looks[i] || looks[0]) : null;
      if (look) {
        a.setLook(look.look);
        a.plateColor = look.plate || a.plateColor;
      }
      a.setVisible(true);
      a.setName(squadNames[i] || `小队 ${i + 2}`);
      a.pose({ x: this.base.x - 5.6 - i * 1.4, y: 0, z: this.base.z + 6.5, yaw: Math.PI, speed: 0 }, 0.016);
    });
  }

  // 返回 true 表示这一段演完了
  update(dt) {
    if (!this.running) return false;
    this.time += dt;
    const t = this.time, cam = this.camera, p = this.player;
    const foot = this.doorFoot(), inside = this.inside();
    const a1 = T.gather, a2 = a1 + T.board, a3 = a2 + T.lift;

    // 旋翼：集合和登机时加速，抬升前到满速。这一段在空中，玩家看不见叶片停转
    const want = t < a1 ? 0.35 : t < a2 ? 0.85 : 1;
    this.spin += (SPIN * want - this.spin) * Math.min(1, dt * 2.2);
    this.rotor.rotation.y += this.spin * dt;

    if (t < a1) {
      // 集合：玩家和小队绕到左舷机门
      const k = ease(t / a1);
      p.position.set(lerp(this.start.x, foot.x, k), 0, lerp(this.start.z, foot.z, k));
      p.yaw = Math.atan2(-(this.base.x - p.position.x), -(this.base.z - p.position.z));
      p.pitch = 0;
      this.squad.forEach((a, i) => {
        const sx = this.base.x - 5.6 - i * 1.4, sz = this.base.z + 6.5;
        a.pose({ x: lerp(sx, foot.x + 0.4 + i * 1.1, k), y: 0, z: lerp(sz, foot.z + 1.4 + i * 1.1, k), yaw: Math.PI, speed: 1 }, dt);
      });
      // 镜头从玩家眼睛的位置升到停机坪一侧的固定机位（中间抬一点，绕开机身）
      cam.position.copy(this.eye.clone().lerp(this.wide, k));
      cam.position.y += Math.sin(k * Math.PI) * 1.4;
      cam.lookAt(this.base.x - 0.5, 2.1, this.base.z + 0.8);
    } else if (t < a2) {
      // 登机：抬脚进舱，小队跟在后面
      const k = ease((t - a1) / T.board);
      p.position.set(lerp(foot.x, inside.x, k), lerp(0, inside.y, k), lerp(foot.z, inside.z, k));
      p.pitch = -0.05;
      this.squad.forEach((a, i) => {
        const d = Math.max(0, k - 0.16 * (i + 1));
        a.pose({ x: lerp(foot.x + 0.4 + i * 1.1, inside.x, d), y: lerp(0, inside.y, d), z: lerp(foot.z + 1.4 + i * 1.1, inside.z, d), yaw: Math.PI, speed: 1 }, dt);
        if (k > 0.92) a.setVisible(false);
      });
      cam.position.copy(this.wide);
      cam.lookAt(this.base.x - 0.5, 2.4, this.base.z + 0.6);
    } else if (t < a3) {
      // 垂直爬升：旋翼满速，机身保持水平往上
      const k = ease((t - a2) / T.lift);
      this.plane.position.y = RISE * k;
      cam.position.copy(this.wide).lerp(this.high, ease(k));
      cam.lookAt(this.base.x, 3 + RISE * k, this.base.z);
    } else {
      // 前进离场：压低机头加速飞出图外；镜头原地跟着，最后淡出
      const k = (t - a3) / T.fly;
      this.plane.position.y = RISE + 10 * ease(k);
      this.plane.position.z = this.base.z - CRUISE * Math.max(0, t - a3) * ease(Math.min(1, k * 1.6));
      this.plane.rotation.x = -0.16 * ease(k * 1.8);
      cam.position.copy(this.high);
      cam.lookAt(this.plane.position.x, this.plane.position.y + 1.2, this.plane.position.z);
      if (t > TOTAL + 0.6) { this.running = false; this.done = true; }
    }
    cam.updateMatrixWorld();
    return this.done;
  }

  // 跳过演出：直接收尾
  finish() { this.running = false; this.done = true; this.plane.visible = false; for (const a of this.squad) a.setVisible(false); }

  reset() {
    this.finish();
    this.plane.position.copy(this.base);
    this.plane.rotation.x = 0;
    this.spin = 0;
    this.rotor.rotation.y = 0;
  }

  dispose() {
    this.scene.remove(this.plane);
    for (const a of this.squad) { this.scene.remove(a.root); a.dispose(); }
  }
}
