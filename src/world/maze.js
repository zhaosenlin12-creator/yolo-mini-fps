// 「集装箱迷阵」：同一片港区里另一块转运区。整张图是程序化码出来的箱子阵——五行错位的箱墙、
// 三四米宽的窄道、几处被抽空的十字路口，加上北面的登机坪和南面的进场口。
// 只往 ctx 的 batch / phys 里放东西，不动 plan.js 的分区表：敌人寻路（soldier_nav.js）从碰撞体自动重建网格，
// 换一张图不用另写寻路数据。目标区域仍然是 yard（zoneAt 把这里算在堆场里），刷怪点用这里给的那一套。
import * as THREE from 'three';
import { addContainer, C20, C40, CH } from './containers.js';
import { lightMast } from './yard.js';
import * as P from './props.js';
import { STENCIL_FONT } from './labels.js';

// 箱子阵的范围和行距：每行 6 个 20 尺箱，行间留 3 米多宽的车道，隔行错开半个箱位
const X0 = -21, X1 = 21, ROW_Z = [-29, -17.5, -6, 5.5], PITCH = 7.6;
const PAD = { x: 0, z: -40, r: 9 }; // 登机坪
export const MAZE_SPAWN = { x: 0, z: 15.5, yaw: Math.PI };

const COLORS = [0x7d2a1e, 0x1c4470, 0x1f5e56, 0xb8901f, 0xa8a89f, 0xb24a18, 0x5a1f24, 0x2c4a2e];

// 一个箱子（含叠在上面的第二个）；seed 决定箱号喷字和贴图偏移，同一张图每次一样
function box(ctx, x, z, yaw, color, seed, opt = {}) {
  addContainer(ctx, { x, z, yaw, color, seed, line: seed + 3, ...opt });
}

export function buildMaze(ctx) {
  const { phys, rand } = ctx;
  const spawns = [];
  let seed = 1;

  // ---- 箱墙：四行错位。每三个箱位故意空一个，空出来的地方就是纵向通道，隔行错开，
  // 走出「过一道墙、拐一次弯」的节奏；行距 11.5 米（箱深 2.44 + 车道 4 米），窄道够两个人并排
  ROW_Z.forEach((z, row) => {
    const shift = row % 2 ? PITCH / 2 : 0;
    for (let k = 0; k < 6; k++) {
      const x = X0 + shift + k * PITCH;
      if (x > X1 + 0.1) break;
      // 每行空一个箱位当纵向通道；再随机抽掉一两个，做出可以绕后的空场
      if ((k + row) % 3 === 2) continue;
      if ((row * 5 + k * 7) % 13 === 4) continue;
      // 进场口正前方（x 0 附近）空出来，一出生就能看见里面的巷子
      if (row === ROW_Z.length - 1 && Math.abs(x) < 5) continue;
      const color = COLORS[(row * 3 + k) % COLORS.length];
      box(ctx, x, z, 0, color, seed++, { darkText: color === 0xa8a89f || color === 0xb8901f });
      // 中间两行有一半叠第二层：既挡视线又能从侧面绕过去
      if (row === 1 || row === 2) if ((row + k) % 2 === 0) box(ctx, x, z, 0.012, COLORS[(seed + 2) % COLORS.length], seed++, { y: CH });
    }
  });

  // ---- 横向切断：几排 40 尺箱竖过来摆，把长视线打断，巷战更近
  for (const [x, z, yaw] of [[-24.5, -25.5, Math.PI / 2], [24.5, -16.5, Math.PI / 2], [-24.5, -7.5, Math.PI / 2], [24.5, 1.5, Math.PI / 2], [-10.5, -34.5, 0], [12.5, -34.5, 0]]) {
    box(ctx, x, z, yaw, COLORS[seed % COLORS.length], seed++, { len: C40, darkText: true });
  }

  // ---- 箱子里的灯：一只开门的箱子当临时补给点，箱内吊灯（灯本身在 lighting 的 containerLight）
  const openX = -24.4, openZ = 3.2;
  box(ctx, openX, openZ, Math.PI / 2, 0xa8a89f, seed++, { open: true, darkText: true, wear: 0.55 });

  // ---- 掩体和杂物：窄道里的矮掩体，能蹲能架枪
  for (const [x, z, yaw] of [[-14, -25.6, 0.02], [-3.5, -16.4, Math.PI / 2], [7, -7.6, 0], [-8, 1.4, Math.PI / 2], [16, -12.5, 0.3], [-18, -4, 0.1]]) {
    P.jerseyBarrier(ctx, { x, z, yaw });
  }
  P.sandbagWall(ctx, { x: 3.2, z: 9.4, yaw: 0.1, len: 3.4, rows: 4 });
  P.sandbagWall(ctx, { x: -6.5, z: -33.2, yaw: -0.15, len: 2.8, rows: 3 });
  for (const [x, z] of [[-19.5, -18.6], [11.4, 3.8], [-2.4, -9.5]]) P.crate(ctx, { x, z, yaw: rand() * 3 });
  P.palletStack(ctx, { x: 19.5, z: -33.4, n: 5, yaw: 0.2 });
  P.palletStack(ctx, { x: -22.6, z: 8.6, n: 4, yaw: 1.1 });
  for (const [x, z] of [[-11.2, 11.8], [11.6, 11.6], [-11.4, -36.6]]) {
    P.barrel(ctx, { x, z, color: COLORS[seed % COLORS.length], yaw: rand() * 6 });
    P.barrel(ctx, { x: x + 0.85, z: z + 0.3, color: 0x555a5f, yaw: rand() * 6 });
  }
  P.tireStack(ctx, { x: 9.4, z: 12.6, n: 3 });

  // ---- 高杆灯：四角各一盏，照出箱墙之间的亮带和暗角
  const masts = [
    lightMast(ctx, { x: -24.5, z: 12.5, aim: [-4, -2] }),
    lightMast(ctx, { x: 24.5, z: 12.5, aim: [4, -2], cool: true }),
    lightMast(ctx, { x: -24.5, z: -35.5, aim: [-4, -20], cool: true }),
    lightMast(ctx, { x: 24.5, z: -35.5, aim: [4, -20] }),
  ];
  const work = P.workLight(ctx, { x: 21.4, z: 8.4, yaw: -2.4 });

  // ---- 登机坪：地面标线在地面喷绘图里画，这里只放边界灯和引导牌
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    P.cone(ctx, { x: PAD.x + Math.cos(a) * PAD.r, z: PAD.z + Math.sin(a) * PAD.r, yaw: a });
  }
  P.generator(ctx, { x: 13.6, z: -41.4, yaw: -0.4 });
  P.cableSpool(ctx, { x: -12.4, z: -44.6, yaw: 0.3 });

  // ---- 敌人出生点：车道十字口。驻守逻辑（soldiers_guard.js）按 zone 字段取，玩家看不见的才用
  for (const z of [-33, -25.5, -16.5, -7.5, 1.5, 9.5]) {
    for (const x of [-18, -9, 0, 9, 18]) spawns.push({ x, y: 0, z, zone: 'yard' });
  }

  const paint = (c, toPx, ppm) => {
    const line = (x0, z0, x1, z1, w, color) => {
      const [ax, ay] = toPx(x0, z0), [bx, by] = toPx(x1, z1);
      c.strokeStyle = color; c.lineWidth = w * ppm; c.lineCap = 'butt';
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
    };
    const text = (str, x, z, size, color, rot = 0) => {
      const [px, py] = toPx(x, z);
      c.save(); c.translate(px, py); c.rotate(rot);
      c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `700 ${size * ppm}px ${STENCIL_FONT}, "Microsoft YaHei"`;
      c.fillText(str, 0, 0); c.restore();
    };
    const yellow = 'rgb(214,168,30)', white = 'rgb(206,206,198)';
    // 车道中心虚线
    for (const z of [-33, -25.5, -16.5, -7.5, 1.5, 9.5]) for (let x = -21; x < 21; x += 3.2) line(x, z, x + 1.6, z, 0.12, white);
    for (const x of [-22.5, -13, -3.5, 6, 15.5, 25]) for (let z = -36; z < 12; z += 3.2) line(x, z, x, z + 1.6, 0.12, white);
    // 箱位编号（俯视能看出这是几号位）
    for (let row = 0; row < ROW_Z.length; row++) for (let k = 0; k < 6; k++) {
      text(`${String.fromCharCode(65 + row)}${k + 1}`, X0 + (row % 2 ? PITCH / 2 : 0) + k * PITCH, ROW_Z[row] - 1.9, 0.62, white);
    }
    // 登机坪：黄色圆环、H、进场箭头
    const [cx, cy] = toPx(PAD.x, PAD.z);
    c.strokeStyle = yellow; c.lineWidth = 0.35 * ppm;
    c.beginPath(); c.arc(cx, cy, PAD.r * ppm, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 0.16 * ppm; c.beginPath(); c.arc(cx, cy, (PAD.r - 0.9) * ppm, 0, Math.PI * 2); c.stroke();
    text('H', PAD.x, PAD.z, 4.2, yellow);
    text('登机坪 · EXFIL', PAD.x, PAD.z + PAD.r + 1.5, 1.0, yellow);
    for (let i = 0; i < 4; i++) line(-4 + i * 2.6, 13.4, -3.2 + i * 2.6, 11.8, 0.3, yellow);
    text('零号转运区', 0, -45.6, 1.0, white);
    text('GATE 7', 0, 16.8, 0.9, yellow);
  };

  return {
    masts,
    spawns,
    paint,
    playerSpawn: MAZE_SPAWN,
    workLight: work,
    containerLight: { position: new THREE.Vector3(openX, CH - 0.35, openZ), target: new THREE.Vector3(openX - 2.6, 0.4, openZ) },
    exitSign: new THREE.Vector3(PAD.x, 2.5, PAD.z + 3),
    exit: { x: PAD.x, z: PAD.z },
  };
}
