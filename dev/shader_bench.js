// 着色器编译基准：把「首次编译要多久」拆成几个可控变量，替优化定方向。
//
//   1. 聚光灯数量：每盏灯都会进每片元着色器（three 编译时把灯光循环展开），
//      灯越多程序越大、编译越慢。这个项目全场 25 盏聚光灯。
//   2. 渲染目标色彩空间：渲到画布走 sRGB 输出、渲到普通靶子走线性输出，
//      两套是不同的程序。游戏实际渲到线性 HDR 靶子，所以「绑着画布预热」会白编一整套。
//   3. 程序个数：贴图生成器每个配方一份程序，二十来份程序要编二十来次。
//
// 打开 dev/shader_bench.html 就能跑，结果直接打在页面上，控制台里也有 __bench。
import * as THREE from 'three';

const out = document.getElementById('out');
const log = [];
const say = (s) => { log.push(s); out.innerHTML = log.join('\n'); console.log(s); };

const canvas = document.createElement('canvas');
canvas.width = 512;
canvas.height = 512;
document.body.prepend(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.debug.checkShaderErrors = false; // 和生产构建一样：不查链接日志
const gl = renderer.getContext();
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
say(`显卡：${gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)}`);
say(`KHR_parallel_shader_compile：${gl.getExtension('KHR_parallel_shader_compile') ? '有' : '无'}`);
say('');

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
camera.position.set(0, 0, 5);

// 一张标准材质 + 一盏主光，场景越简单越好，测的只是编译本身
// variant：换个贴图配置，让程序缓存键变一下 —— 缓存键里没有着色器块的内容，
// 改了 ShaderChunk 之后老程序照样会被复用，不换键就测不准
function baseScene(spots, variant = 0) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x000000, 0.5));
  const dir = new THREE.DirectionalLight(0xffffff, 1);
  dir.position.set(3, 5, 2);
  scene.add(dir);
  for (let i = 0; i < spots; i++) {
    const s = new THREE.SpotLight(0xffffff, 100, 40, 1, 0.5, 2);
    s.position.set((i % 5) - 2, 4, Math.floor(i / 5) - 1);
    scene.add(s);
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.7 });
  if (variant) {
    const tex = new THREE.DataTexture(new Uint8Array(4 * 4 * 4).fill(128), 4, 4, THREE.RGBAFormat);
    tex.needsUpdate = true;
    mat.normalMap = tex;
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  scene.add(mesh);
  return scene;
}

// 每个场景都用全新材质，程序缓存不命中，测的就是真编译
async function compileMs(scene, { linear = false, async = true } = {}) {
  let rt = null;
  if (linear) {
    rt = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType });
    renderer.setRenderTarget(rt);
  } else {
    renderer.setRenderTarget(null);
  }
  const t0 = performance.now();
  if (async && renderer.compileAsync) await renderer.compileAsync(scene, camera);
  else renderer.compile(scene, camera);
  // 链接状态查一下，逼驱动把后台编译真的收完
  gl.finish();
  const dt = performance.now() - t0;
  renderer.setRenderTarget(null);
  rt?.dispose();
  return Math.round(dt);
}

say('【一】聚光灯数量对编译时间的影响（标准材质，绑线性靶子）');
say('灯数\t毫秒');
const lightRows = [];
for (const n of [0, 1, 4, 8, 16, 25]) {
  const ms = await compileMs(baseScene(n), { linear: true });
  lightRows.push([n, ms]);
  say(`${n}\t${ms}`);
}
say('');

say('【二】渲染目标色彩空间：同一套材质，渲到画布 vs 渲到线性靶子');
say('目标\t毫秒');
for (const [name, opt] of [['画布 sRGB', { linear: false }], ['线性靶子', { linear: true }]]) {
  const ms = await compileMs(baseScene(25), opt);
  say(`${name}\t${ms}`);
}
say('');

say('【三】程序个数：N 份互不相同的程序（贴图生成器那种）');
say('份数\t毫秒\t每份');
for (const n of [1, 5, 10, 20]) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x000000, 0.5));
  const dir = new THREE.DirectionalLight(0xffffff, 1);
  dir.position.set(3, 5, 2);
  scene.add(dir);
  for (let i = 0; i < n; i++) {
    // 每份程序都不一样：噪声库 + 一段带序号的配方
    const m = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + ${i}.0) * 43758.5453); }
        float fbm(vec2 uv){ float a=0.5,s=0.0; for(int i=0;i<6;i++){ s+=a*h(uv); uv*=2.03; a*=0.5; } return s; }
        void main(){ float v = fbm(vUv * 8.0); gl_FragColor = vec4(vec3(v), 1.0); }`,
    });
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m));
  }
  const ms = await compileMs(scene, { linear: true });
  say(`${n}\t${ms}\t${Math.round(ms / n)}`);
}
say('');

say('【四】同一份程序用 uniform 分支（把所有配方塞进一个程序）');
{
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x000000, 0.5));
  const dir = new THREE.DirectionalLight(0xffffff, 1);
  dir.position.set(3, 5, 2);
  scene.add(dir);
  let src = 'precision highp float;\nvarying vec2 vUv;\n';
  src += 'float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n';
  src += 'float fbm(vec2 uv){ float a=0.5,s=0.0; for(int i=0;i<6;i++){ s+=a*h(uv); uv*=2.03; a*=0.5; } return s; }\n';
  src += 'void main(){ float v = 0.0;\n';
  for (let i = 0; i < 20; i++) src += `  if (uWhich == ${i}) v = fbm(vUv * ${8 + i}.0);\n`;
  src += '  gl_FragColor = vec4(vec3(v), 1.0); }';
  const m = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; uniform int uWhich; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: src,
    uniforms: { uWhich: { value: 0 } },
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m));
  const ms = await compileMs(scene, { linear: true });
  say(`1 份（20 个分支）\t${ms}`);
}

say('');
// ---------------------------------------------------------------------
// 【五】真实贴图配方：启动时 20 秒就花在这儿。分清楚是「编程序」还是「GPU 画」，
// 优化方向完全不一样：编程序要合并配方，画得慢要减采样次数。
// ---------------------------------------------------------------------
say('【五】真实贴图配方（贴图生成器的活儿）');
{
  const { TexGen } = await import('/src/gfx/texgen.js');
  const W = await import('/src/gfx/recipes_world.js');
  const G = await import('/src/gfx/recipes_gear.js');
  const gen = new TexGen(renderer);
  const jobs = [
    ['asphalt', () => gen.pbr(W.asphalt, { size: 2048, normal: 0.0035, orm: false, aniso: 16 })],
    ['concrete', () => gen.pbr(W.concrete, { size: 1024, normal: 0.006, seed: 3 })],
    ['wearMask', () => gen.tex(W.wearMask, { size: 2048, seed: 5 })],
    ['wearNormal', () => gen.normal(W.wearNormal, { size: 2048, normal: 0.004, seed: 5 })],
    ['wood', () => gen.pbr(W.wood, { size: 1024, normal: 0.006, seed: 7 })],
    ['galv', () => gen.pbr(W.galv, { size: 1024, normal: 0.003, seed: 9 })],
    ['chainlink', () => gen.pbr(W.chainlink, { size: 512, normal: 0.02 })],
    ['groundMacro', () => gen.tex(W.groundMacro, { size: 2048, seed: 11, repeat: false })],
    ['fabric', () => gen.pbr(G.fabric, { size: 512, normal: 0.012 })],
    ['camo', () => gen.pbr(G.camo, { size: 1024, normal: 0.012, seed: 13, orm: false })],
    ['polymer', () => gen.pbr(G.polymer, { size: 512, normal: 0.012, seed: 15 })],
    ['gunmetal', () => gen.pbr(G.gunmetal, { size: 1024, normal: 0.0025, seed: 17, aniso: 16 })],
    ['blade', () => gen.pbr(G.bladeSteel, { size: 1024, normal: 0.0015, seed: 19, aniso: 16 })],
    ['g10', () => gen.pbr(G.g10, { size: 512, normal: 0.01, seed: 21 })],
    ['bullet', () => gen.tex(G.bulletAtlas, { size: 512, srgb: true, seed: 23, repeat: false })],
    ['blob', () => gen.tex(G.softBlob, { size: 128, repeat: false })],
    ['smoke', () => gen.tex(G.smoke, { size: 512, seed: 25, repeat: false })],
    ['flash', () => gen.tex(G.flash, { size: 512, seed: 27, repeat: false })],
    ['lensDirt', () => gen.tex(G.lensDirt, { size: 1024, seed: 29, repeat: false, mips: false })],
  ];
  say('配方\t首次(含编译)\t二次(纯GPU)\t差值=编译');
  let tAll = 0, tGpu = 0;
  for (const [name, fn] of jobs) {
    const t0 = performance.now();
    const tex = fn();
    gl.finish();
    const first = performance.now() - t0;
    // 再跑一遍同一个配方：程序已经在缓存里，这���就是纯 GPU + 靶子开销
    const t1 = performance.now();
    const tex2 = fn();
    gl.finish();
    const second = performance.now() - t1;
    tAll += first;
    tGpu += second;
    say(`${name}\t${Math.round(first)}\t${Math.round(second)}\t${Math.round(first - second)}`);
    for (const t of [tex?.map, tex?.normalMap, tex?.ormMap, tex2?.map, tex2?.normalMap, tex2?.ormMap]) gen.free(t);
  }
  say(`合计\t${Math.round(tAll)}\t${Math.round(tGpu)}\t${Math.round(tAll - tGpu)}`);
}

say('');
// ---------------------------------------------------------------------
// 【六】聚光灯循环改成动态循环：three 编译时把灯光循环展开，25 盏灯的代码在每个
// 程序里各存一份，程序大小随灯数涨、编译时间跟着涨。带阴影的灯采样器只能用常量
// 下标索引，必须展开；其余的灯改成动态循环，程序大小就与灯数无关了。
// ---------------------------------------------------------------------
say('【六】聚光灯循环：展开 vs 动态（带阴影的 5 盏保持展开）');
{
  const SPOT_N = 5;
  const orig = THREE.ShaderChunk.lights_fragment_begin;
  const start = orig.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
  const end = orig.indexOf('#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )');
  if (start < 0 || end < 0) say('（找不到聚光灯块，跳过）');
  else {
    const dyn = `#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )

	SpotLight spotLight;

	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif

	#pragma unroll_loop_start
	for ( int i = 0; i < ${SPOT_N}; i ++ ) {

		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );

		#if defined( USE_SHADOWMAP )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif

		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

	}
	#pragma unroll_loop_end

	for ( int i = ${SPOT_N}; i < NUM_SPOT_LIGHTS; i ++ ) {

		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );

		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

	}

#endif

`;
    THREE.ShaderChunk.lights_fragment_begin = orig.slice(0, start) + dyn + orig.slice(end);
    for (const n of [5, 25]) {
      const ms = await compileMs(baseScene(n, 7), { linear: true });
      say(`${n} 盏（动态循环）\t${ms}`);
    }
    // 原版对照：同样的贴图配置，展开循环
    for (const n of [5, 25]) {
      const ms = await compileMs(baseScene(n, 8), { linear: true });
      say(`${n} 盏（展开循环）\t${ms}`);
    }
    THREE.ShaderChunk.lights_fragment_begin = orig;
  }
}

say('');
// ---------------------------------------------------------------------
// 【七】驱动能不能并行编着色器。
// three 的 getProgramParameter(ACTIVE_UNIFORMS) 会强制等链接完成，所以「编一个用一个」
// 完全是串行的。要是驱动支持并行（KHR_parallel_shader_compile），先把所有程序的
// 链接都发出去、再挨个取结果，总时间应该接近单个程序的时间。
// ---------------------------------------------------------------------
say('【七】并行编译：先全部发出去再取 vs 编一个用一个');
{
  const { FullScreenQuad } = await import('three/addons/postprocessing/Pass.js');
  // 大着色器：25 盏灯那种体量（真实项目里每个程序差不多这么大）
  const big = (i) => {
    let body = '';
    for (let k = 0; k < 25; k++) {
      body += `
  vec3 spot${k} = spotLights[ ${k} ];
  float cone${k} = smoothstep( spot${k}.coneCos, spot${k}.penumbraCos, dot( normalize( geometryPosition ), spot${k}.direction ) );
  vec3 direct${k} = spot${k}.color * cone${k} / ( 1.0 + dot( geometryPosition, geometryPosition ) );
  reflectedLight.directDiffuse += direct${k} * BRDF_Lambert( material.diffuseColor, geometryNormal, geometryViewDir );`;
    }
    return `
      precision highp float;
      varying vec2 vUv;
      uniform vec3 geometryPosition;
      uniform vec3 geometryNormal;
      uniform vec3 geometryViewDir;
      struct Spot { vec3 color; vec3 direction; float coneCos; float penumbraCos; };
      uniform Spot spotLights[ 25 ];
      struct M { vec3 diffuseColor; };
      uniform M material;
      struct RL { vec3 directDiffuse; };
      uniform RL reflectedLight;
      vec3 BRDF_Lambert( vec3 c, vec3 n, vec3 v ) { return c * max( dot( n, v ), 0.0 ); }${body}
      void main(){ gl_FragColor = vec4( reflectedLight.directDiffuse, ${(i / 100).toFixed(3)} ); }`;
  };
  const mkMaterial = (i, bigShader = false) => new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: bigShader ? big(i) : `
      precision highp float;
      varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + ${i}.0) * 43758.5453); }
      float fbm(vec2 uv){ float a=0.5,s=0.0; for(int i=0;i<6;i++){ s+=a*h(uv); uv*=2.03; a*=0.5; } return s; }
      void main(){ float v = fbm(vUv * 8.0); gl_FragColor = vec4(vec3(v), 1.0); }`,
  });
  const N = 8;
  {
    const t0 = performance.now();
    const quad = new FullScreenQuad();
    for (let i = 0; i < N; i++) { quad.material = mkMaterial(i, true); quad.render(renderer); }
    gl.finish();
    say(`串行 ${N} 份大程序\t${Math.round(performance.now() - t0)} 毫秒`);
  }
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const cam = new THREE.Camera();
    const mats = [];
    for (let i = 0; i < N; i++) {
      const m = mkMaterial(100 + i, true);
      mats.push(m);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    await renderer.compileAsync(scene, cam);
    say(`  链接阶段\t${Math.round(performance.now() - t0)} 毫秒`);
    const t1 = performance.now();
    const quad = new FullScreenQuad();
    for (const m of mats) { quad.material = m; quad.render(renderer); }
    gl.finish();
    say(`并行 ${N} 份大程序\t${Math.round(performance.now() - t0)} 毫秒（渲 ${Math.round(performance.now() - t1)}）`);
  }
}

say('');
// ---------------------------------------------------------------------
// 【八】真实标准材质 + 25 盏灯：8 个不同的程序，一次性链接 vs 一个一个来。
// 项目的场景就是这种程序（每个材质组合一个），所以这一条直接决定启动要等多久。
// ---------------------------------------------------------------------
say('【八】真实标准材质 × 25 盏灯：8 个不同程序');
{
  const tex = new THREE.DataTexture(new Uint8Array(4 * 4 * 4).fill(128), 4, 4, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const combos = [
    {},
    { map: tex },
    { normalMap: tex },
    { map: tex, normalMap: tex },
    { roughnessMap: tex },
    { roughnessMap: tex, metalnessMap: tex },
    { aoMap: tex },
    { map: tex, normalMap: tex, roughnessMap: tex, metalnessMap: tex, aoMap: tex },
  ];
  const scene25 = () => {
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xffffff, 0x000000, 0.5));
    const dir = new THREE.DirectionalLight(0xffffff, 1);
    dir.position.set(3, 5, 2);
    s.add(dir);
    for (let i = 0; i < 24; i++) {
      const sp = new THREE.SpotLight(0xffffff, 100, 40, 1, 0.5, 2);
      sp.position.set((i % 5) - 2, 4, Math.floor(i / 5) - 1);
      s.add(sp);
    }
    return s;
  };
  const camera2 = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera2.position.set(0, 0, 5);
  const rt = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType });
  {
    const t0 = performance.now();
    for (let i = 0; i < combos.length; i++) {
      const s = scene25();
      s.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(combos[i])));
      renderer.setRenderTarget(rt);
      await renderer.compileAsync(s, camera2);
      renderer.setRenderTarget(null);
    }
    say(`一个一个来\t${Math.round(performance.now() - t0)} 毫秒`);
  }
  {
    const t0 = performance.now();
    // 换一组材质组合：程序缓存键一样就命中缓存，测出来的 1 毫秒是假的
    const combos2 = [
      { emissive: 0x222222 },
      { map: tex, aoMap: tex },
      { normalMap: tex, roughnessMap: tex },
      { transparent: true, opacity: 0.5 },
      { side: THREE.DoubleSide },
      { flatShading: true },
      { map: tex, transparent: true },
      { normalMap: tex, aoMap: tex, roughnessMap: tex },
    ];
    const s = scene25();
    for (const c of combos2) s.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(c)));
    renderer.setRenderTarget(rt);
    await renderer.compileAsync(s, camera2);
    renderer.setRenderTarget(null);
    say(`一次全部\t${Math.round(performance.now() - t0)} 毫秒`);
  }
  rt.dispose();
}

say('');
say('做完了。');
window.__bench = { log, lightRows };
