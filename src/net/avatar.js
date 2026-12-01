// 联机时的其他玩家，以及撤离时登机的小队：一个用盒子拼的低模人形（头、躯干、四肢、背包），
// 带走路摆腿、蹲下、倒地三种姿态和头顶名牌。不用导入的人形资产：联机要按帧改位置，
// 这个模型只有十几个网格，二十个人也不掉帧，而且一眼能看出是真人（蓝）还是敌人（红）。
import * as THREE from 'three';

const SKIN = 0x9a7355, BOOT = 0x24262a;
const TEAM = { ally: 0x2e6ba8, enemy: 0x8d2b1f, squad: 0x3f6b45 };

function boxMesh(w, h, d, color, y = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.06 }));
  m.position.y = y;
  m.castShadow = true;
  return m;
}

// 头顶名牌：一张画了名字的小画布，始终朝向镜头
function nameplate(text, color = '#cfe3ff') {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(1.12, 0.28, 1);
  sp.renderOrder = 5;
  const draw = (t, col = color) => {
    const c = cv.getContext('2d');
    c.clearRect(0, 0, 256, 64);
    c.font = '600 34px "Microsoft YaHei", system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 7; c.strokeStyle = 'rgba(4,8,12,0.85)';
    c.strokeText(t, 128, 34); c.fillStyle = col; c.fillText(t, 128, 34);
    tex.needsUpdate = true;
  };
  draw(text);
  return { sprite: sp, draw };
}

export class Avatar {
  // gear=false：不带头盔、面罩和背包（平民用，少三个网格也少三次绘制调用）
  constructor({ name = '', team = 'ally', weapon = true, look = null, plate = '#cfe3ff', gear = true } = {}) {
    this.root = new THREE.Group();
    this.root.name = 'avatar';
    this.body = new THREE.Group();
    this.root.add(this.body);
    const tint = TEAM[team] || TEAM.ally;
    // 一套外观就是一组颜色（meta/characters.js 的 look）：不给就用队伍色
    const L = { body: tint, vest: 0x2b2f36, helmet: 0x33383f, visor: 0x121417, pack: 0x2a2e33, pants: 0x24272c, boots: BOOT, skin: SKIN, ...(look || {}) };

    this.torso = boxMesh(0.52, 0.62, 0.3, L.body, 1.14);
    this.chest = boxMesh(0.56, 0.2, 0.34, L.vest, 1.4); // 战术背心
    this.head = boxMesh(0.24, 0.26, 0.26, L.skin, 1.62);
    this.body.add(this.torso, this.chest, this.head);
    this.helmet = this.visor = this.pack = null;
    if (gear) {
      this.helmet = boxMesh(0.29, 0.15, 0.31, L.helmet, 1.74);
      this.visor = boxMesh(0.25, 0.07, 0.03, L.visor, 1.64);
      this.visor.position.z = -0.14;
      this.pack = boxMesh(0.36, 0.44, 0.18, L.pack, 1.16);
      this.pack.position.z = 0.22;
      this.body.add(this.helmet, this.visor, this.pack);
    }
    // 换外观时按这几块改颜色（armL/armR、legL/legR 的网格是枢轴的第一个孩子，下面补进去）
    this.parts = { body: [this.torso], vest: [this.chest], helmet: [], visor: [], pack: [], skin: [this.head], pants: [], boots: [] };
    if (gear) {
      this.parts.helmet.push(this.helmet);
      this.parts.visor.push(this.visor);
      this.parts.pack.push(this.pack);
    }

    // 四肢：各用一个绕肩 / 绕髋的枢轴组，摆腿只转枢轴
    const limb = (w, h, d, color, x, y) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const m = boxMesh(w, h, d, color, -h / 2);
      pivot.add(m);
      this.body.add(pivot);
      return pivot;
    };
    this.armL = limb(0.14, 0.56, 0.15, L.body, -0.32, 1.44);
    this.armR = limb(0.14, 0.56, 0.15, L.body, 0.32, 1.44);
    this.legL = limb(0.17, 0.78, 0.19, L.pants, -0.14, 0.86);
    this.legR = limb(0.17, 0.78, 0.19, L.pants, 0.14, 0.86);
    this.bootL = boxMesh(0.19, 0.8, 0.21, L.boots, 0.4);
    this.bootL.position.x = -0.14;
    this.bootR = boxMesh(0.19, 0.8, 0.21, L.boots, 0.4);
    this.bootR.position.x = 0.14;
    this.body.add(this.bootL, this.bootR);
    this.parts.body.push(this.armL.children[0], this.armR.children[0]);
    this.parts.pants.push(this.legL.children[0], this.legR.children[0]);
    this.parts.boots.push(this.bootL, this.bootR);
    this.look = L;
    this.plateColor = plate;

    if (weapon) {
      // 手里的枪：一个横着的盒子，别人一眼看出这人是什么姿势
      this.gun = boxMesh(0.1, 0.12, 0.72, 0x1d2024, 1.3);
      this.gun.position.set(0.26, 1.3, -0.3);
      this.body.add(this.gun);
    }

    this.plate = nameplate(name, plate);
    this.plate.sprite.position.y = 2.0;
    this.root.add(this.plate.sprite);
    this.nameText = name;
    this.speed = 0;
    this.stride = 0;
    this.dead = false;
    this.crouch = 0;
  }

  setName(name) { this.nameText = name; this.plate.draw(name || '', this.plateColor); }
  setVisible(v) { this.root.visible = v; }

  // 换一套外观（角色解锁 / 撤离小队换装）：只改颜色，不重建网格
  setLook(look) {
    if (!look) return;
    this.look = { ...this.look, ...look };
    for (const key in this.parts) for (const m of this.parts[key]) m.material.color.setHex(this.look[key]);
    if (look.plate) { this.plateColor = look.plate; this.plate.draw(this.nameText || '', this.plateColor); }
  }

  // 每帧：位置、朝向、移动速度（摆腿幅度）、蹲下程度；hands > 0 时举手（平民被枪指着）
  pose({ x, y = 0, z, yaw = 0, pitch = 0, speed = 0, crouch = 0, dead = false, hands = 0 }, dt) {
    this.root.position.set(x, y, z);
    this.body.rotation.y = yaw;
    this.dead = dead;
    this.crouch += (Math.min(1, Math.max(0, crouch)) - this.crouch) * Math.min(1, dt * 12);
    const bob = Math.sin(this.stride) * 0.03 * Math.min(1, speed);
    this.body.position.y = -0.18 * this.crouch + (dead ? -0.0 : bob);
    if (dead) {
      // 倒地：整体后仰躺下，四肢摊开
      this.body.rotation.x = -1.45;
      this.body.position.y = 0.22;
      this.armL.rotation.x = -1.1; this.armR.rotation.x = -1.32;
      this.legL.rotation.x = 0.2; this.legR.rotation.x = -0.1;
      this.plate.sprite.visible = false;
      this.speed = 0;
      return;
    }
    this.plate.sprite.visible = true;
    this.speed = speed;
    this.stride += dt * (4.4 + speed * 1.15);
    const swing = Math.min(1, speed) * (this.crouch > 0.5 ? 0.55 : 1);
    const s = Math.sin(this.stride) * 0.55 * swing;
    this.legL.rotation.x = s;
    this.legR.rotation.x = -s;
    this.bootL.rotation.x = s ? -Math.max(0, s) * 0.4 : 0;
    this.bootR.rotation.x = s ? Math.max(0, -s) * 0.4 : 0;
    // 手臂：一直端着枪的姿势，走动时小幅反向摆
    this.armR.rotation.x = -0.95 - s * 0.12;
    this.armL.rotation.x = -1.25 + s * 0.1;
    this.armL.rotation.z = 0.28;
    this.armR.rotation.z = -0.12;
    if (hands > 0) {
      // 举手：两条胳膊抬到肩高，走路时不再摆（平民被枪指着 / 人质）
      const h = Math.min(1, hands);
      this.armR.rotation.x = -0.95 - (2.5 - 0.95) * h + s * 0.12;
      this.armL.rotation.x = -1.25 - (2.5 - 1.25) * h - s * 0.1;
      this.armL.rotation.z = 0.28 - 0.14 * h;
      this.armR.rotation.z = -0.12 + 0.14 * h;
    }
    if (this.gun) {
      this.gun.rotation.x = -Math.abs(pitch) * 0.4;
      this.gun.position.y = 1.3 - 0.16 * this.crouch;
    }
    this.head.rotation.x = -Math.max(-0.6, Math.min(0.6, pitch));
    if (this.helmet) this.helmet.rotation.x = this.head.rotation.x;
    if (this.crouch > 0.05) {
      this.legL.position.y = this.legR.position.y = 0.86 - 0.28 * this.crouch;
      this.body.rotation.x = 0.12 * this.crouch;
    } else {
      this.legL.position.y = this.legR.position.y = 0.86;
      this.body.rotation.x = 0;
    }
  }

  // 用某个材质颜色换队伍（撤离时的小队用绿）
  dispose() {
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }
}
