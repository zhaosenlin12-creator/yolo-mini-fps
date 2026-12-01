// 角色页的 3D 预览：characters.js 里带 model 字段的外观，用真实 GLB（Meshopt 压缩）替换色卡拼的方块示意。
// 只服务 meta 界面，游戏内的联机替身与登机小队仍然是 net/avatar.js 的方块人。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const TARGET_H = 1.78;          // 统一身高，和 ops/chars.html 一致
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// 站点可能在子路径下（codebn.cn/zero/），模型地址要跟着 base 拼，不能写死站点根
const fileOf = (name) => `${import.meta.env.BASE_URL || '/'}models/characters/${name}`;

// 缩略图缓存：file → dataURL，一个页面生命周期内只渲一次
const thumbCache = new Map();

// 预览和缩略图共用同一套灯与取景，避免两处参数漂移
function makeStage(aspect) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xbcd6f5, 0x161b21, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(2.2, 4.0, 3.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x86b7ff, 1.1);
  rim.position.set(-2.4, 2.0, -2.2);
  scene.add(rim);
  const camera = new THREE.PerspectiveCamera(30, aspect, 0.1, 40);
  camera.position.set(0.55, 1.15, 3.6);
  camera.lookAt(0, 0.92, 0);
  return { scene, camera };
}

// 放进场景前统一身高并落地，模型自带缩放与原点各不相同
function normalize(root) {
  const box = new THREE.Box3().setFromObject(root);
  const h = box.max.y - box.min.y;
  const k = h > 0.001 ? TARGET_H / h : 1;
  root.scale.setScalar(k);
  root.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(root);
  root.position.y -= box2.min.y;
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  return root;
}

function disposeTree(node) {
  node.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m) continue;
      m.map?.dispose();
      m.dispose();
    }
  });
}

export class CharPreview {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.canvas = this.renderer.domElement;
    this.canvas.style.cssText = 'display:block;width:100%;height:100%';

    const { scene, camera } = makeStage(0.7);
    this.scene = scene;
    this.camera = camera;
    this.holder = new THREE.Group();
    this.scene.add(this.holder);

    this.mixer = null;
    this.file = null;
    this.seq = 0;
    this.running = false;
    this.t = 0;
    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
  }

  attach(host) {
    if (this.canvas.parentElement !== host) host.appendChild(this.canvas);
    this.resize();
    this.start();
  }

  resize() {
    const w = this.canvas.clientWidth || 150;
    const h = this.canvas.clientHeight || 214;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.getDelta();
    requestAnimationFrame(this.loop);
  }

  stop() {
    this.running = false;
  }

  async show(file) {
    if (!file || file === this.file) return;
    this.file = file;
    const seq = ++this.seq;
    const gltf = await loader.loadAsync(fileOf(file));
    if (seq !== this.seq) { disposeTree(gltf.scene); return; }  // 期间又切了别的

    this.clear();
    const root = normalize(gltf.scene);
    this.holder.add(root);
    this.mixer = new THREE.AnimationMixer(root);
    const clip = gltf.animations.find((a) => /walk/i.test(a.name)) || gltf.animations[0];
    if (clip) this.mixer.clipAction(clip).play();
    this.t = 0;
  }

  clear() {
    this.mixer?.stopAllAction();
    this.mixer = null;
    for (const child of [...this.holder.children]) {
      this.holder.remove(child);
      disposeTree(child);
    }
  }

  loop() {
    if (!this.running) return;
    const dt = Math.min(0.05, this.clock.getDelta());
    this.t += dt;
    this.mixer?.update(dt);
    // 小幅摆动而不是整圈自转，正面始终能看清
    this.holder.rotation.y = Math.sin(this.t * 0.5) * 0.5;
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this.loop);
  }

  dispose() {
    this.stop();
    this.clear();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

// 列表缩略图：一个临时 renderer 依次渲完，只留 dataURL，不占常驻显存
export async function buildThumbs(files) {
  const todo = [...new Set(files)].filter((f) => f && !thumbCache.has(f));
  if (!todo.length) return thumbCache;

  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(96, 118, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const { scene, camera } = makeStage(96 / 118);
  const holder = new THREE.Group();
  scene.add(holder);

  for (const f of todo) {
    try {
      const gltf = await loader.loadAsync(fileOf(f));
      const root = normalize(gltf.scene);
      holder.add(root);
      r.render(scene, camera);
      thumbCache.set(f, r.domElement.toDataURL('image/png'));
      holder.remove(root);
      disposeTree(root);
    } catch (e) {
      console.warn('[char] 缩略图渲染失败', f, e);
    }
  }
  r.dispose();
  return thumbCache;
}
