// 着色器预编译：把链接请求一次全发出去，谁先链接好谁先把 uniform 表拉回来。
//
// three 的 WebGLProgram 是第一次被用到的时候才建 uniform 表（onFirstUse）：
// 先 getProgramParameter(ACTIVE_UNIFORMS) 等驱动把这个程序链接完，再逐个 uniform
// 取名字和位置 —— 每个 uniform 一次 IPC 往返。场景里一个标准材质程序带两百多个
// 灯的 uniform，几十个程序加起来三万次往返，主线程能白等十几秒（实测 15 秒）。
//
// 分成两段之后，取 uniform 的等待和剩下程序的编译在驱动那边是重叠的：
// 链接请求一次发完（compile 只建程序，不等），然后轮询，谁 ready 了就先取它的 uniform 表。
// 取过的表 three 会缓存，第一次渲染直接用，不会再付一次钱。
import * as THREE from 'three';

// 后处理链的全屏材质不在任何 Scene 里，renderer.compile(scene) 编不到它们。
// 挂到一个两三角形的小场景上先建程序，等轮询的时候一起等链接完成。
export function compileMaterials(renderer, materials) {
  if (!materials || !materials.length) return;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.PlaneGeometry(2, 2);
  for (const m of materials) scene.add(new THREE.Mesh(geo, m));
  renderer.compile(scene, camera);
  scene.clear();
  geo.dispose();
}

export async function compileScene(renderer, scene, camera, onTick, extras = []) {
  // compile 只建程序：链接请求全发出去，但不在这里等
  const materials = renderer.compile(scene, camera);
  const props = renderer.properties;
  // extras：不在这个 Scene 里的材质（特效场景、后处理链），它们的程序已经建好，
  // 这里只负责等它们链接完、把 uniform 表取回来
  let pending = [ ...new Set([...(materials ? materials : []), ...extras]) ];
  let last = 0;
  const stat = { programs: 0, uniforms: 0, fetchMs: 0, waitMs: 0, polls: 0 };
  // 就绪时间线：每个程序第一次 ready 的时刻（毫秒，相对编译开始）。
  // 用来分辨「驱动链接本身慢」和「轮询把 IPC 打满」这两种慢法：
  // 前者 ready 时间一路铺到末尾，后者 ready 时间早早集中完，剩下的都是轮询开销。
  const t0 = performance.now();
  const readyAt = [];
  let pollMs = 0;
  let readyChecks = 0;
  while (pending.length) {
    const next = [];
    for (const m of pending) {
      const p = props.get(m)?.currentProgram;
      if (!p) continue;                       // 不是网格之类的，没有程序
      const c0 = performance.now();
      const ready = p.isReady();
      pollMs += performance.now() - c0;
      readyChecks++;
      if (ready) {
        // 链接失败的程序留给第一次渲染去报错，这里别把整个启动带崩
        const f0 = performance.now();
        try {
          p.getUniforms();
          stat.programs++;
          stat.uniforms += p.getUniforms().seq.length;
        } catch (e) { /* 忽略 */ }
        stat.fetchMs += performance.now() - f0;
        readyAt.push(Math.round(performance.now() - t0));
      } else {
        next.push(m);
      }
    }
    pending = next;
    if (!pending.length) break;
    stat.polls++;
    // 进度提示别刷太勤：加载页每次都要重排 DOM
    const t = performance.now();
    if (onTick && t - last > 250) { last = t; onTick(); }
    await new Promise((r) => setTimeout(r, 10));
  }
  stat.wallMs = Math.round(performance.now() - t0);
  stat.pollMs = Math.round(pollMs);
  stat.readyChecks = readyChecks;
  stat.lastReadyAt = readyAt.length ? Math.max(...readyAt) : 0;
  stat.readyHist = readyAt.sort((a, b) => a - b).filter((_, i, arr) =>
    i === 0 || i === arr.length - 1 || i % Math.ceil(arr.length / 12) === 0);
  return stat;
}
