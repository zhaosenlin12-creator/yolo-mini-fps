import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { seg } from '../engine/bootmark.js';
import { compileScene } from '../engine/precompile.js';

// 程序化贴图：所有表面细节都在 GPU 上用可平铺噪声算出来，不加载任何外部图片。
// 配方是一段 GLSL，实现 `Surf surface(vec2 uv)`（PBR 三件套）或 `vec4 pixel(vec2 uv)`（单张）。
const noiseLib = /* glsl */ `
precision highp float;
uniform float uSeed;
float gSalt = 0.0;
// PCG 哈希，写法见 Jarzynski 和 Olano 的 Hash Functions for GPU Rendering
uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
uint hashU(vec2 p) {
  ivec2 i = ivec2(floor(p));
  return pcg(uint(i.x) + pcg(uint(i.y) + pcg(uint(uSeed + gSalt * 131.0))));
}
float h21(vec2 p) { return float(hashU(p)) / 4294967295.0; }
vec2 h22(vec2 p) { uint a = hashU(p); return vec2(float(a), float(pcg(a))) / 4294967295.0; }
float sat(float x) { return clamp(x, 0.0, 1.0); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// 梯度噪声，周期 per（整数）；返回约 [0,1]
float gnoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 g00 = h22(mod(i, per)) * 2.0 - 1.0;
  vec2 g10 = h22(mod(i + vec2(1.0, 0.0), per)) * 2.0 - 1.0;
  vec2 g01 = h22(mod(i + vec2(0.0, 1.0), per)) * 2.0 - 1.0;
  vec2 g11 = h22(mod(i + vec2(1.0, 1.0), per)) * 2.0 - 1.0;
  float a = dot(g00, f), b = dot(g10, f - vec2(1.0, 0.0));
  float c = dot(g01, f - vec2(0.0, 1.0)), d = dot(g11, f - vec2(1.0, 1.0));
  return clamp(0.5 + 0.72 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
}
float fbm(vec2 uv, float freq, int oct) {
  float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < oct; i++) {
    s += a * gnoise(uv * freq, freq);
    n += a;
    freq *= 2.0;
    a *= 0.5;
  }
  return s / n;
}
// 各向异性 fbm：fx、fy 两个方向频率不同，用来做拉丝、木纹、流痕
float fbm2(vec2 uv, vec2 freq, int oct) {
  float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < oct; i++) {
    vec2 p = uv * freq;
    vec2 ip = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float v00 = h21(mod(ip, freq)), v10 = h21(mod(ip + vec2(1.0, 0.0), freq));
    float v01 = h21(mod(ip + vec2(0.0, 1.0), freq)), v11 = h21(mod(ip + vec2(1.0, 1.0), freq));
    s += a * mix(mix(v00, v10, u.x), mix(v01, v11, u.x), u.y);
    n += a;
    freq *= 2.0;
    a *= 0.5;
  }
  return s / n;
}
// Voronoi：x = F1，y = F2，z = 单元随机值
vec3 voronoi(vec2 uv, float freq) {
  vec2 p = uv * freq;
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 c = mod(i + g, freq);
      vec2 r = g + h22(c) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = h21(c + 71.0); }
      else if (d < d2) { d2 = d; }
    }
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
struct Surf { vec3 albedo; float height; float rough; float metal; float ao; float alpha; };
Surf newSurf() { return Surf(vec3(0.5), 0.5, 0.6, 0.0, 1.0, 1.0); }
`;

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const mains = {
  // 一个 surface() 配方，一份程序，三份输出：
  //   uOut = 0 反照率（sRGB 靶）  1 ORM（线性靶）  2 高度（fp32 靶）
  // surface() 只求一次，三个分支共用。
  // 从前一个配方要编三份程序（反照率、ORM、法线各一份），法线那份还把 surface() 抄了四遍。
  // 启动最慢的一步是驱动编 GLSL，程序份数比每份程序少几行要紧得多：一份程序只编一次配方。
  pbr: `uniform int uOut;
void main() {
  Surf s = surface(vUv);
  if (uOut == 0) gl_FragColor = vec4(s.albedo, s.alpha);
  else if (uOut == 1) gl_FragColor = vec4(s.ao, s.rough, s.metal, 1.0);
  else gl_FragColor = vec4(s.height, 0.0, 0.0, 1.0);
}`,
  // 只要高度（法线贴图用）
  height: `void main() { gl_FragColor = vec4(surface(vUv).height, 0.0, 0.0, 1.0); }`,
  // 法线：不再重算 surface()，改成从高度图做中心差分。
  // 高度图存的是 fp32 的 surface().height，采样点正好落在相邻纹素的中心，
  // 拿到的就是原来那四次 surface() 调用算出来的同一个数，结果逐位一样。
  // 源码所有配方都一样，three 的程序缓存会把它们并成一个程序，只编一次。
  normal: `uniform sampler2D tHeight;
uniform vec2 uTexel;
uniform float uStrength;
void main() {
  float hx = texture2D(tHeight, vUv + vec2(uTexel.x, 0.0)).r - texture2D(tHeight, vUv - vec2(uTexel.x, 0.0)).r;
  float hy = texture2D(tHeight, vUv + vec2(0.0, uTexel.y)).r - texture2D(tHeight, vUv - vec2(0.0, uTexel.y)).r;
  vec3 n = normalize(vec3(-hx * uStrength / (2.0 * uTexel.x), -hy * uStrength / (2.0 * uTexel.y), 1.0));
  gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
}`,
  pixel: `void main() { gl_FragColor = pixel(vUv); }`,
};

export class TexGen {
  constructor(renderer) {
    this.renderer = renderer;
    this.quad = new FullScreenQuad();
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    // 攒着烘的批次。非空时 run() 只建靶子和材质，flush() 时统一链接、逐张烘
    this.queue = null;
    this.batching = false;
    this.linkTarget = null;
    // 每批的链接耗时和烘图耗时：链接是等驱动，烘图是 GPU 干活的，分开看才知道慢在哪
    this.stats = { batches: [] };
    // 法线贴图程序：源码跟配方无关，所有配方共用一份（three 的程序缓存按源码合并，只编一次）
    this.normalMat = null;
  }

  // 开启批次：这段时间里生成的贴图先攒着
  begin() { this.batching = true; this.queue = []; }

  // 收摊：之后生成的贴图恢复「建一张烘一张」
  end() { this.batching = false; this.queue = null; }

  // 渲染靶子。float: true 是 fp32 单通道（高度图：要 fp32 才留得住中心差分的那点高度差）
  makeRT(width, height, { srgb = false, float = false, repeat = true, aniso = 8, mips = true } = {}) {
    const rt = new THREE.WebGLRenderTarget(width, height, {
      depthBuffer: false,
      generateMipmaps: mips,
      // fp32 靶子不能线性过滤（WebGL2 里 R32F 要 OES_texture_float_linear 才行）：
      // 法线贴图是照着纹素中心采样的，最近邻取到的就是那个纹素，一样准
      minFilter: float ? THREE.NearestFilter : (mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter),
      magFilter: float ? THREE.NearestFilter : THREE.LinearFilter,
      wrapS: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping,
      wrapT: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping,
      colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace,
      anisotropy: Math.min(aniso, this.maxAniso),
      type: float ? THREE.FloatType : THREE.UnsignedByteType,
      format: float ? THREE.RedFormat : THREE.RGBAFormat,
    });
    rt.texture.userData.rt = rt;
    return rt;
  }

  // 配方着色器。配方体（code）拼在噪声库后面，整段只出现一次
  makeMat(code, main, { width, height, seed = 1, uniforms = {} } = {}) {
    return new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: `${noiseLib}\nvarying vec2 vUv;\n${code}\n${main}`,
      uniforms: {
        uSeed: { value: seed },
        uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
        uStrength: { value: 1 },
        uOut: { value: 0 },
        ...uniforms,
      },
      depthTest: false,
      depthWrite: false,
    });
  }

  // 法线贴图程序：跟配方无关，所有配方共用
  normalMaterial() {
    if (!this.normalMat) {
      this.normalMat = new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: `varying vec2 vUv;\n${mains.normal}`,
        uniforms: {
          tHeight: { value: null },
          uTexel: { value: new THREE.Vector2() },
          uStrength: { value: 1 },
        },
        depthTest: false,
        depthWrite: false,
      });
    }
    return this.normalMat;
  }

  // 单张贴图：配方实现 vec4 pixel(vec2 uv)
  run(code, main, { width, height, srgb = false, seed = 1, uniforms = {}, repeat = true, aniso = 8, mips = true, tag = this.tag ?? '' }) {
    const rt = this.makeRT(width, height, { srgb, repeat, aniso, mips });
    const material = this.makeMat(code, main, { width, height, seed, uniforms });
    const task = { steps: [{ mat: material, rt }], own: [material], tag };
    if (this.batching) { this.queue.push(task); return rt.texture; }
    this.draw(task);
    return rt.texture;
  }

  // 烘一个任务：按 steps 顺序把程序渲进各个靶子，渲完释放自己的材质和临时靶子
  draw(task) {
    const prev = this.renderer.getRenderTarget();
    for (const step of task.steps) {
      const u = step.mat.uniforms;
      if (step.out !== undefined && u.uOut) u.uOut.value = step.out;
      if (step.height && u.tHeight) u.tHeight.value = step.height;
      if (step.texel && u.uTexel) u.uTexel.value.set(step.texel[0], step.texel[1]);
      if (step.strength !== undefined && u.uStrength) u.uStrength.value = step.strength;
      this.quad.material = step.mat;
      this.renderer.setRenderTarget(step.rt);
      this.quad.render(this.renderer);
    }
    this.renderer.setRenderTarget(prev);
    // 材质释放（程序留在 three 的缓存里）；共用程序不能释放，所以只放自己那份
    for (const m of task.own) m.dispose();
    for (const rt of task.dispose ?? []) rt.dispose();
  }

  // 把攒下的贴图一次链接完再烘。
  // three 的 getProgramParameter(ACTIVE_UNIFORMS) 会强制等驱动把程序链接完，所以「编一个用一个」
  // 完全是串行的：一个配方一份程序，六十来份程序就串成六十来秒。
  // compileAsync 走 KHR_parallel_shader_compile：先把所有程序的链接请求一起发出去，驱动那边并行编，
  // 主线程只等结果。实测同样这批程序，串行 4.1 秒、并行 1.3 秒。
  async flush(onStep) {
    const tasks = this.queue;
    this.queue = [];
    if (!tasks || !tasks.length) return;
    const t0 = performance.now();
    await this.link(tasks);
    const t1 = performance.now();
    let slow = 0, slowTag = '';
    for (let i = 0; i < tasks.length; i++) {
      const t0 = performance.now();
      this.draw(tasks[i]);
      const dt = performance.now() - t0;
      if (dt > slow) { slow = dt; slowTag = tasks[i].tag || ''; }
      onStep?.(i + 1, tasks.length, tasks[i]);
    }
    const t2 = performance.now();
    this.stats.batches.push({ n: tasks.length, link: Math.round(t1 - t0), bake: Math.round(t2 - t1) });
    seg('texgen:flush');
    if (slow > 200) console.info(`[texgen] 最慢的一张 ${slowTag} ${Math.round(slow)} 毫秒`);
  }

  // 先把所有程序的链接请求一起发出去
  async link(tasks) {
    const scene = new THREE.Scene();
    const cam = new THREE.Camera();
    // 几何体用真的那张全屏三角形，编译时的程序参数才和运行时一致
    const geo = this.quad._mesh?.geometry ?? new THREE.PlaneGeometry(2, 2);
    // 同一个材质只挂一个网格：three 按材质去重，共用的法线程序自然只编一次
    const seen = new Set();
    for (const t of tasks) {
      for (const step of t.steps) {
        if (seen.has(step.mat)) continue;
        seen.add(step.mat);
        const mesh = new THREE.Mesh(geo, step.mat);
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
    }
    // 烘贴图是渲进渲染靶子的，输出色彩空间是线性的。编译时也要绑着靶子：
    // 不绑就按「渲到画布」（sRGB）编，编出来的那套运行时一行都用不上。
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.linkTarget ??= new THREE.WebGLRenderTarget(4, 4));
    try {
      await compileScene(this.renderer, scene, cam);
    } finally {
      this.renderer.setRenderTarget(prev);
    }
  }

  // 生成出来的贴图不再用时，连同它的渲染目标一起释放
  free(texture) { texture?.userData.rt?.dispose(); }

  // PBR 三件套：map(sRGB，a = alpha)、normalMap、ormMap(r = ao，g = 粗糙度，b = 金属度)
  // 一份配方一份程序：同一个程序渲三遍（反照率 / ORM / 高度），法线再从高度图求出来
  pbr(code, opts = {}) {
    const { normal = 0.01, seed = 1, orm = true, uniforms } = opts, { width, height } = this.dims(opts);
    const aniso = opts.aniso ?? 8;
    const mapRT = this.makeRT(width, height, { srgb: true, aniso });
    const ormRT = orm ? this.makeRT(width, height, { aniso }) : null;
    const heightRT = this.makeRT(width, height, { float: true, mips: false, aniso: 1 });
    const normalRT = this.makeRT(width, height, { aniso });
    const mat = this.makeMat(code, mains.pbr, { width, height, seed, uniforms });
    const task = {
      steps: [
        { mat, rt: mapRT, out: 0 },
        ...(ormRT ? [{ mat, rt: ormRT, out: 1 }] : []),
        { mat, rt: heightRT, out: 2 },
        {
          mat: this.normalMaterial(), rt: normalRT,
          height: heightRT.texture, texel: [1 / width, 1 / height], strength: normal,
        },
      ],
      own: [mat],
      dispose: [heightRT],
      tag: opts.tag ?? this.tag ?? '',
    };
    if (this.batching) this.queue.push(task);
    else this.draw(task);
    return { map: mapRT.texture, normalMap: normalRT.texture, ormMap: ormRT ? ormRT.texture : null };
  }

  // 只要法线（高度来自 surface().height）
  normal(code, opts = {}) {
    const { normal = 0.01, seed = 1, uniforms } = opts, { width, height } = this.dims(opts);
    const aniso = opts.aniso ?? 8;
    const heightRT = this.makeRT(width, height, { float: true, mips: false, aniso: 1 });
    const normalRT = this.makeRT(width, height, { aniso });
    const mat = this.makeMat(code, mains.height, { width, height, seed, uniforms });
    const task = {
      steps: [
        { mat, rt: heightRT },
        {
          mat: this.normalMaterial(), rt: normalRT,
          height: heightRT.texture, texel: [1 / width, 1 / height], strength: normal,
        },
      ],
      own: [mat],
      dispose: [heightRT],
      tag: opts.tag ?? this.tag ?? '',
    };
    if (this.batching) this.queue.push(task);
    else this.draw(task);
    return normalRT.texture;
  }

  // 单张贴图：配方实现 vec4 pixel(vec2 uv)
  tex(code, opts = {}) {
    const { width, height } = this.dims(opts);
    return this.run(code, mains.pixel, { ...opts, width, height });
  }

  // 贴图边长：this.scale 是整体缩放，省内存档把所有贴图减半（不小于 64）
  dims(opts) {
    const { size = 1024, width = size, height = size } = opts, k = this.scale || 1;
    return { width: Math.max(64, Math.round(width * k)), height: Math.max(64, Math.round(height * k)) };
  }
}
