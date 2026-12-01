// 撤离飞机模型预览：?src=/models/plane.glb 指定模型，默认看优化后的那一份。
// 控制台：__p.size（包围盒）、__p.tris（三角面数）、__p.views()（前后左右上下六视图）、__p.view(yaw,pitch)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { startHarness } from './harness.js';

const src = new URLSearchParams(location.search).get('src') || '/models/plane.glb';

startHarness(async (h) => {
  const gltf = await new GLTFLoader().loadAsync(src);
  const root = gltf.scene;
  // 统一落地、以原点为中心：模型自带的位置偏移不去管，量出来再摆
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  root.position.sub(center).add(new THREE.Vector3(0, size.y / 2, 0));
  h.scene.add(root);

  let tris = 0, meshes = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    o.castShadow = true;
  });

  const span = Math.max(size.x, size.y, size.z);
  const view = (yaw, pitch) => h.view(yaw, pitch, span * 2.1, 0, size.y * 0.45, 0);
  const api = {
    root, size, center, tris, meshes, view,
    // 六视图：0 正前 +Z、90 右侧 +X、180 正后 -Z、270 左侧 -X，再补俯视和仰视
    views: [
      ['front', 0, 4], ['back', 180, 4], ['right', 90, 4], ['left', -90, 4], ['top', 0, 84], ['iso', 38, 20],
    ],
  };
  window.__p = api;
  window.__p.view = view;
  // 按三角形重心的高度做直方图，并给出每一层的 XZ 跨度：用来找主旋翼所在的那一层
  api.analyze = (bins = 40) => {
    const out = [];
    const g = root.children[0]?.geometry || (() => { let m; root.traverse((o) => { if (o.isMesh && !m) m = o.geometry; }); return m; })();
    const pos = g.attributes.position, idx = g.index;
    const n = (idx ? idx.count : pos.count) / 3;
    const box = new THREE.Box3().setFromBufferAttribute(pos);
    const y0 = box.min.y, y1 = box.max.y, step = (y1 - y0) / bins;
    for (let i = 0; i < bins; i++) out.push({ y: +(y0 + (i + 0.5) * step).toFixed(4), n: 0, x0: 9, x1: -9, z0: 9, z1: -9 });
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const get = (i) => (idx ? idx.getX(i) : i);
    // 顶点走一遍世界矩阵：模型自带 Z-up → Y-up 的旋转，量高度得在世界坐标里量
    let mesh = null;
    root.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    mesh.updateWorldMatrix(true, false);
    const mw = mesh.matrixWorld;
    for (let t = 0; t < n; t++) {
      a.fromBufferAttribute(pos, get(t * 3)).applyMatrix4(mw);
      b.fromBufferAttribute(pos, get(t * 3 + 1)).applyMatrix4(mw);
      c.fromBufferAttribute(pos, get(t * 3 + 2)).applyMatrix4(mw);
      const cy = (a.y + b.y + c.y) / 3;
      const k = Math.min(bins - 1, Math.max(0, Math.floor((cy - y0) / step)));
      const o = out[k];
      o.n++;
      for (const v of [a, b, c]) {
        o.x0 = Math.min(o.x0, v.x); o.x1 = Math.max(o.x1, v.x);
        o.z0 = Math.min(o.z0, v.z); o.z1 = Math.max(o.z1, v.z);
      }
    }
    return { y0: +y0.toFixed(4), y1: +y1.toFixed(4), bins: out };
  };
  document.title = `飞机预览 · ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)} m · ${Math.round(tris)} 面`;

  // 切分调试：机身 / 主旋翼拆成两个网格，旋翼绕自身轴转 spin 度并染红
  api.split = ({ cut = 0.30, hub, spin = 40, mark = true, rMax = 0.56, only = '' } = {}) => {
    root.updateMatrixWorld(true);
    let mesh = null;
    root.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    const g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld); // 顶点搬到世界坐标，切完再按世界坐标摆
    const pos = g.attributes.position, idx = g.index;
    const tri = (idx ? idx.count : pos.count) / 3;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const get = (i) => (idx ? idx.getX(i) : i);
    // 旋翼轴：先取 cut 以上的三角形重心平均值当轴心
    let hx = 0, hz = 0, n = 0;
    for (let t = 0; t < tri; t++) {
      a.fromBufferAttribute(pos, get(t * 3)); b.fromBufferAttribute(pos, get(t * 3 + 1)); c.fromBufferAttribute(pos, get(t * 3 + 2));
      if ((a.y + b.y + c.y) / 3 > cut + 0.04) { hx += (a.x + b.x + c.x) / 3; hz += (a.z + b.z + c.z) / 3; n++; }
    }
    if (n) { hx /= n; hz /= n; }
    const H = hub || { x: hx, z: hz };
    const bodyI = [], rotorI = [], tailI = [];
    for (let t = 0; t < tri; t++) {
      const i0 = get(t * 3), i1 = get(t * 3 + 1), i2 = get(t * 3 + 2);
      a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
      const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
      const r = Math.hypot(x - H.x, z - H.z);
      // 只认「轴上这个高度、半径再远就不要」：尾梁根部低于切面留在机身，尾桨和平尾在半径外
      const far = r > rMax;
      if (y > cut && !far) rotorI.push(i0, i1, i2);
      else if (far && y > cut) tailI.push(i0, i1, i2);
      else bodyI.push(i0, i1, i2);
    }
    const mk = (list, mat) => {
      const geo = new THREE.BufferGeometry();
      for (const k of Object.keys(g.attributes)) geo.setAttribute(k, g.attributes[k]);
      geo.setIndex(list);
      const m = new THREE.Mesh(geo, mat || mesh.material);
      m.castShadow = true;
      return m;
    };
    mesh.visible = false;
    const body = mk(bodyI);
    if (only === 'rotor') body.visible = false;
    if (only === 'body') body.visible = true;
    // 旋翼挂在轴心的枢轴上转：几何不动，只转 pivot
    const pivot = new THREE.Group();
    pivot.position.set(H.x, 0, H.z);
    const rotor = mk(rotorI, mark ? new THREE.MeshStandardMaterial({ color: 0xff3b30, roughness: 0.6 }) : null);
    rotor.position.set(-H.x, 0, -H.z);
    pivot.add(rotor);
    pivot.rotation.y = THREE.MathUtils.degToRad(spin);
    if (only === 'rotor') pivot.visible = true;
    root.add(body, pivot);
    api.splitInfo = { hub: H, cut, rMax, rotorTris: rotorI.length / 3, bodyTris: bodyI.length / 3, tailTris: tailI.length / 3 };
    return api.splitInfo;
  };
  view(38, 20);
  // frame 要等 setup 返回后才挂上，这里不能自己推帧，交给外面调 __h.frame
  window.__p.ready = true;
});
