// 撤离用的直升机（用户给的 GLB，优化后 18 万面 / 5.6 MB，PBR 贴图 2048）。
// 模型本身只有一个网格、机头朝 +Z、Z-up，这里把它摆成「机头 -Z、轮子落在地面、轴心在原点」，
// 并按三角形重心把主旋翼切出来单独挂到一个枢轴上，起飞时只转旋翼，不动机身。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SRC = `${import.meta.env.BASE_URL}models/plane.glb`;
// 模型长 1.105 单位：放大 11.5 倍 → 机身 12.7 米、旋翼直径 11.4 米，
// 和原来那架运输机（翼展 12.7 米）一个量级，码头中庭和迷阵的 18 米登机坪都停得下
const SCALE = 11.5;
// 切分参数按这份模型量出来的：桨叶各段都浮在机体总高的 70% 以上（再往下就是机身上盖和机头风挡），
// 轴心偏机头 0.127 单位。扫描件被切成了几千个连通块，按「整块的最低点」判定，
// 一块桨叶整体跟着转，不会像按高度硬切那样把叶片拦腰截断
const CUT = 0.70;
const HUB = { x: 0.018, z: 0.127 };
const ROTOR_R = 0.58;

export async function loadHeli() {
  const gltf = await new GLTFLoader().loadAsync(SRC);
  const src = gltf.scene;
  src.updateMatrixWorld(true);

  // 顶点烘到模型自己的坐标里，之后所有判定都在同一套坐标下做
  let mesh = null;
  src.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  // 落地、居中：轮子 y=0，机身轴心在原点
  geo.translate(-center.x, -box.min.y, -center.z);

  const pos = geo.attributes.position, idx = geo.index;
  const tri = (idx ? idx.count : pos.count) / 3;
  const get = (i) => (idx ? idx.getX(i) : i);
  const cutY = size.y * CUT;

  // 连通块：顶点并查集。这块模型是扫描件，机壳、桨叶都碎成很多块，
  // 主旋翼的每一段都是独立的块，整块搬走比按高度硬切干净
  const parent = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < tri; t++) {
    const ra = find(get(t * 3)), rb = find(get(t * 3 + 1)), rc = find(get(t * 3 + 2));
    if (ra !== rb) parent[rb] = ra;
    const root = find(ra);
    if (root !== rc) parent[rc] = root;
  }

  // 每个块的最低点、离轴最远点、平均位置：桨叶块整块都浮在上面、并且落在旋翼盘里；
  // 尾桨在机尾（平均位置离轴太远），机身上盖最低点在桨叶下面，两者都不会被带走
  const stat = new Map();
  for (let i = 0; i < pos.count; i++) {
    const r = find(i);
    let s = stat.get(r);
    if (!s) { s = { y0: Infinity, rMax: 0, sx: 0, sz: 0, n: 0 }; stat.set(r, s); }
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    s.y0 = Math.min(s.y0, y);
    s.rMax = Math.max(s.rMax, Math.hypot(x - HUB.x, z - HUB.z));
    s.sx += x; s.sz += z; s.n++;
  }
  const rotorPart = new Set();
  for (const [r, s] of stat) {
    const cr = Math.hypot(s.sx / s.n - HUB.x, s.sz / s.n - HUB.z);
    if (s.y0 > cutY && s.rMax < ROTOR_R && cr < 0.5) rotorPart.add(r);
  }

  const bodyI = [], rotorI = [];
  for (let t = 0; t < tri; t++) {
    const i0 = get(t * 3), i1 = get(t * 3 + 1), i2 = get(t * 3 + 2);
    (rotorPart.has(find(i0)) ? rotorI : bodyI).push(i0, i1, i2);
  }

  const part = (list) => {
    const g = new THREE.BufferGeometry();
    for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k]);
    g.setIndex(list);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mesh.material);
  };
  const body = part(bodyI);
  const rotor = part(rotorI);
  for (const m of [body, rotor]) { m.castShadow = true; m.receiveShadow = true; }

  // 机身与旋翼放进同一个壳里：壳负责转向（+Z → -Z）和放大，旋翼绕自己的枢轴转
  const shell = new THREE.Group();
  shell.add(body);
  const pivot = new THREE.Group();
  pivot.position.set(HUB.x, 0, HUB.z);
  rotor.position.set(-HUB.x, 0, -HUB.z);
  pivot.add(rotor);
  shell.add(pivot);

  const root = new THREE.Group();
  root.rotation.y = Math.PI; // 机头朝 -Z，和撤离航线一致
  root.scale.setScalar(SCALE);
  root.add(shell);

  return { root, rotor: pivot, size: size.clone().multiplyScalar(SCALE), rotorTris: rotorI.length / 3 };
}
