import * as THREE from 'three';
import { Pipeline } from './engine/pipeline.js';
import { PERF } from './engine/perf_flags.js';
import { Input } from './engine/input.js';
import { TouchControls, isTouchDevice } from './engine/touch.js';
import { TexGen } from './gfx/texgen.js';
import { Materials } from './gfx/materials.js';
import { Sky } from './gfx/sky.js';
import { buildLevel } from './world/level.js';
import { Game } from './game/game.js';
import { Settings } from './game/settings.js';
import { Hud } from './ui/hud.js';
import { AudioEngine } from './audio/audio.js';
import { Profile } from './meta/save.js';
import { MetaUI } from './meta/meta_ui.js';
import { missionById, MISSION_ORDER } from './meta/missions.js';
import { Lan } from './net/lan.js';
import { NetSession } from './net/session.js';
import { loadHeli } from './game/plane_model.js';
import { gpuInfo } from './engine/gpu.js';
import { seg, bootStats } from './engine/bootmark.js';
import { compileScene, compileMaterials } from './engine/precompile.js';
import { registerPWA } from './engine/pwa.js';

const canvas = document.getElementById('view');
const pipeline = new Pipeline(canvas);
const renderer = pipeline.renderer;
// 生产构建不查着色器日志：three 取 getProgramInfoLog 会把驱动按在同步链接上等结果，
// 几十个程序只能一条条编，启动要多花二十多秒。开发构建保留，编不过时看得到原因
renderer.debug.checkShaderErrors = import.meta.env.DEV;
const scene = new THREE.Scene();
const fxScene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, 0.03, 1500);
camera.layers.enable(1);
scene.fog = new THREE.FogExp2(0x0c1a2e, 0.0045);
scene.environmentIntensity = 1.5;
// 这局跑在什么卡上。核显上启动要多花一分钟，告诉用户一句比让人干等着强
const gpu = gpuInfo(renderer);

const hud = new Hud(document.getElementById('hud'));
// 手机/平板：没有指针锁定，改用摇杆和按键（engine/touch.js）。这一档也按省内存档起步：手机跑不动完整画质
// 面板要等 game 建好才挂得上，但这个标记现在就打：加载页的键位说明在触屏上要立刻收起来
const touch = isTouchDevice();
hud.layer.toggleAttribute('data-touch', touch);
// 省内存档：开发服务器上后台打开的标签页（agent 开的验收页）或地址带 ?lite 时启用。
// 贴图和阴影图边长减半，画质从「低」起步（不下雨、不画海面和倒影）。地址带 ?full 强制关掉
const query = new URLSearchParams(location.search);
// 验收用的 5184 端口一律按省内存档开（面板里的后台标签页不一定报 hidden）；要看完整画面加 ?full
const lite = !query.has('full') && (query.has('lite') || touch || (import.meta.env.DEV && (document.visibilityState === 'hidden' || location.port === '5184')));
const settings = new Settings();
hud.bindSettings?.(settings);
// 玩家档案（金币、解锁、装备）和这次要打哪一场行动。地址带 ?mission= 就按它来，否则从第一个没通关的行动起
const profile = new Profile();
const firstOpen = MISSION_ORDER.find((id) => profile.isUnlocked(id) && !profile.best[id]);
const mission = missionById(query.get('mission') || firstOpen || MISSION_ORDER[MISSION_ORDER.length - 1]);
// 行动的时段是定好的（夜袭、暴雨），盖住设置里的时段；玩家在设置里改还是能改，只是重开行动会回到行动的时段
settings.force('timeOfDay', mission.tod);
const dbg = (window.__dbg = { pipeline, scene, fxScene, camera, hud, perf: PERF, fps: 0, ready: false, error: null });
// 可安装（PWA）：装到桌面后断网也能打开。开发构建里不注册，免得缓存住热更新
registerPWA();
// 前 12 帧的渲染耗时（毫秒），启动验收用
dbg.frameTimes = [];
// 浏览器有没有 KHR_parallel_shader_compile：有的话链接可以在驱动那边并行，
// 没有的话三个的 isReady() 只会立刻说「好了」，取 uniform 表就会把链接的等待全算到主线程头上
dbg.parallelCompile = renderer.extensions.has('KHR_parallel_shader_compile');
// 启动分段计时：每一段用 performance.measure 记一笔，名字就是段名。
// tools/perf_boot.mjs 和验收脚本都按这个名字读，改动启动流程时不用再插临时打印。
dbg.boot = bootStats;
// 让出一帧给浏览器画进度条；标签页在后台时 rAF 不触发，用定时器兜底
const nextFrame = () => new Promise((r) => {
  const id = setTimeout(r, 60);
  requestAnimationFrame(() => { clearTimeout(id); r(); });
});
// 等到「这一帧真的画到屏幕上」：rAF 回调之后还有一次绘制，setTimeout(0) 通常排在它后面。
// 后台标签页没有 rAF，用 200ms 超时兜底，不会把启动卡死。
const afterPaint = () => new Promise((r) => {
  const id = setTimeout(r, 200);
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(id); r(); }, 0));
});

async function boot() {
  const t0 = performance.now();
  // 并行编译整场的着色器。不支持 KHR_parallel_shader_compile 的浏览器直接跳过，代价是第一帧现场编译
  const compileAll = async (onTick) => {
    // 场景是渲进 rt.scene（线性 HDR 靶子）的，不是直接渲到画布。three 按「渲到哪里」决定输出色彩空间：
    // 渲到画布是 sRGB，渲到普通靶子是线性，这是两套完全不同的程序。
    // 早先这里不绑靶子就开编，编出来的是画布那套 —— 运行时一行都用不到，白花三十多秒。
    // 绑上普通靶子再编，编出来的才是运行时真正要用的那套；反射探针渲到立方体靶子，也是线性，
    // 同一套程序，不用再编第二遍。
    try {
      seg('compile');
      const rt = pipeline.rt?.scene ?? new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType });
      renderer.setRenderTarget(rt);
      try {
        // 先把后处理链和特效场景的程序建出来：它们都不在主 Scene 里，
        // 不提前编的话第一帧要现编（实测 0.4 秒，核显上要几秒），
        // 主线程一卡，加载页就僵在 95%。
        const postMats = Object.values(pipeline.mat);
        compileMaterials(renderer, postMats);
        const fxMats = renderer.compile(fxScene, camera) || [];
        // 建程序和取 uniform 表分开：链接请求一次发完，谁先链接好谁先取 uniform 表。
        // 取表要等驱动链接完再逐个 uniform 取位置，几十个程序加起来是几万次 IPC 往返，
        // 跟剩下的编译重叠着做，比等全编完再一次性取要快十几秒
        dbg.compileStat = await compileScene(renderer, scene, camera, onTick, [...postMats, ...fxMats]);
      } finally {
        renderer.setRenderTarget(null);
        if (!pipeline.rt?.scene) rt.dispose();
      }
      seg('compile');
    } catch (e) {
      console.warn('[boot] 着色器并行编译没走通，改由第一帧现场编译', e);
      renderer.setRenderTarget(null);
    }
  };
  hud.showMenu({ mode: 'loading', progress: 0, note: '准备中…' });
  await nextFrame();
  const texgen = new TexGen(renderer);
  texgen.scale = lite ? 0.5 : 1;
  const mats = new Materials(texgen, pipeline);
  seg('texgen');
  await mats.build((p, name, note) => hud.showMenu({
    mode: 'loading', progress: p * 0.7,
    note: note ?? (name === 'photo' ? '对齐照片贴图…'
      : name.startsWith('link') ? `编译贴图着色器… 已 ${name.slice(5)} 秒`
      : `生成贴图 · ${name}`),
  }));
  seg('texgen');
  const sky = new Sky();
  scene.add(sky.mesh);
  seg('sky:env');
  sky.bakeEnvironment(renderer, scene);
  seg('sky:env');
  hud.showMenu({ mode: 'loading', progress: 0.72, note: '布置关卡…' });
  seg('level');
  const level = await buildLevel({ scene, mats, sky, lite, layout: mission.layout });
  seg('level');
  // 分区模块（办公室、楼顶、街道）各带自己的贴图配方，刚才都攒着没烘：
  // 一次把链接请求发出去让驱动并行编，比一个一个等快三倍
  hud.showMenu({ mode: 'loading', progress: 0.74, note: '烘分区贴图…' });
  seg('texgen:zones');
  await mats.flushTextures((p, name) => hud.showMenu({
    mode: 'loading', progress: 0.74 + p * 0.04,
    note: name.startsWith('link') ? `编译贴图着色器… 已 ${name.slice(5)} 秒` : `烘贴图 · ${name}`,
  }));
  seg('texgen:zones');
  // 时段模块单独加载：加载失败只是切不了时段，不拖垮启动
  try {
    const m = await import('./world/timeofday.js');
    const tod = new m.TimeOfDay({ renderer, scene, camera, sky, level, pipeline, mats });
    level.tod = tod;
    level.setTime = (name) => tod.set(name);
    dbg.tod = tod;
  } catch (e) { console.warn('[boot] 时段模块没加载起来', e); }
  pipeline.fogLights = level.lighting.fogLights;
  pipeline.final.tDirt.value = mats.tex.lensDirt;
  pipeline.final.uDirt.value = 0.035;
  pipeline.mat.fog.uniforms.uDensity.value = 0.008;
  hud.showMenu({ mode: 'loading', progress: 0.8, note: '载入撤离直升机…' });
  await nextFrame();

  // 撤离用的直升机：5.6 MB 的 GLB，和关卡一起在加载页里读完，免得开局时卡一下
  seg('heli');
  const heli = await loadHeli();
  seg('heli');

  const input = new Input(canvas);
  // 触屏：request() 不必等指针锁定（手机上根本没有），直接进局
  input.touch = touch;
  const audio = new AudioEngine();
  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    pipeline.resize(w, h);
    level.ground.resize(pipeline.size.x, pipeline.size.y);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();
  const game = new Game({ pipeline, scene, fxScene, camera, mats, sky, level, input, hud, audio, resize, settings, profile, mission, heli });
  // 触屏面板挂在 HUD 层里：菜单打开时跟着 HUD 一起收起，也不会在暂停菜单上接手指
  if (touch) {
    const pad = new TouchControls(input, { player: () => game.player, onPause: () => game.pause() });
    hud.layer.append(pad.el);
    dbg.touch = pad;
  }

  // 所有灯和材质都到位后再拍反射探针（金属和积水才映得出灯）。拍之前先把整场的着色器编译掉：
  // compileAsync 走 KHR_parallel_shader_compile，驱动那边并行编译、主线程让得出来，加载条不会僵住。
  // 不先编的话，第一次渲染要在主线程上一条条串行编，这台机器上实测四十秒，看着就像卡死了
  renderer.setRenderTarget(null);
  // 省内存档随后会切到低画质（不下雨）：拍探针前先按那个状态算夜空，第一帧就不用再重烤一遍
  if (lite) level.ground.enabled = false;
  hud.showMenu({ mode: 'loading', progress: 0.85, note: '编译着色器…（第一次进图要慢一点）' });
  await nextFrame();
  // 编译期间主线程大部分是空的（等待都在驱动那边），把秒数写回加载页：卡住的时候玩家能看出还在走
  const compileAt = performance.now();
  const compileNote = () => hud.showMenu({
    mode: 'loading',
    note: `编译着色器… 已 ${Math.round((performance.now() - compileAt) / 1000)} 秒（第一次进图要慢一点，之后就快了）`,
  });
  // 撤离演出和登机坪平时是隐藏的，compileAsync 会跳过隐藏对象：先亮出来一起编，编完再收起来。
  // 不先编的话，撤离那一刻直升机第一次出现，主线程要串行编几十个程序，画面会僵住不动
  game.warmExtraction(true);
  await compileAll(compileNote);
  game.warmExtraction(false);
  hud.showMenu({ mode: 'loading', progress: 0.9, note: '拍反射探针…' });
  await nextFrame();
  seg('probe');
  sky.bakeProbe(renderer, scene, new THREE.Vector3(0, 2.4, 3));
  seg('probe');
  hud.showMenu({ mode: 'loading', progress: 0.95, note: '收尾…' });
  await nextFrame();

  if (lite) {
    game.setQuality('low');
  }
  Object.assign(dbg, { mats, sky, level, input, audio, game, settings, lite, player: game.player });
  let last = performance.now(), time = 0, fpsAt = 0;
  // 调试和自动化验收用：不需要指针锁定就能开局、摆机位、模拟按键
  dbg.play = (mode) => { input.fake = true; game.request('start', mode); };
  dbg.view = (x, z, yawDeg = 0, pitchDeg = 0, y = 0) => {
    game.player.position.set(x, y, z);
    game.player.velocity.set(0, 0, 0);
    game.player.yaw = THREE.MathUtils.degToRad(yawDeg);
    game.player.pitch = THREE.MathUtils.degToRad(pitchDeg);
  };
  dbg.god = (on = true) => { game.player.invulnerable = on; };
  // 冻结游戏时间，方便给动画逐帧截图：dbg.freeze(true) 后用 dbg.step(秒) 推进
  dbg.freeze = (on = true) => { game.frozen = on; };
  dbg.step = (t) => { for (let left = t; left > 1e-6; left -= 1 / 120) { game.update(Math.min(1 / 120, left), true); input.endFrame(); } };
  dbg.tap = (code, ms = 60) => { input.press(code); setTimeout(() => input.release(code), ms); };
  // 标签页在后台时 rAF 不跑：手动推进 n 帧（更新 + 渲染），之后截图就是最新画面
  dbg.frame = (n = 1, dt = 1 / 60) => {
    for (let i = 0; i < n; i++) {
      time += dt;
      game.update(dt);
      pipeline.render({ scene, fxScene, camera, dt, beforeMain: (r) => level.ground.update(r, scene, camera, time, pipeline.frame) });
      input.endFrame();
    }
    return { state: game.state, pos: game.player.position.toArray().map((v) => +v.toFixed(2)), hp: Math.round(game.player.health) };
  };
  // 自动走到某点（对准目标按住 W）：验收门洞、楼梯走不走得通。返回 { reached, t, pos }
  dbg.walkTo = (x, z, seconds = 12) => {
    const p = game.player;
    let t = 0, reached = false;
    input.press('KeyW');
    for (; t < seconds; t += 1 / 60) {
      const dx = x - p.position.x, dz = z - p.position.z;
      if (Math.hypot(dx, dz) < 0.35) { reached = true; break; }
      p.yaw = Math.atan2(-dx, -dz);
      p.pitch = 0;
      game.update(1 / 60, true);
      input.endFrame();
    }
    input.release('KeyW');
    return { reached, t: +t.toFixed(2), pos: p.position.toArray().map((v) => +v.toFixed(2)) };
  };
  // 连跑 n 帧并等 GPU 画完，返回每帧毫秒数和这一帧的 draw call、三角形数
  dbg.bench = (n = 60) => {
    const gl = renderer.getContext(), px = new Uint8Array(4), t0 = performance.now();
    dbg.frame(n);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const ms = (performance.now() - t0) / n;
    return { ms: +ms.toFixed(2), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  };

  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    // 读数按时间平滑（时间常数约三分之一秒），高刷新率下不会跳得更快
    dbg.fps += (1 / Math.max(dt, 1e-3) - dbg.fps) * (1 - Math.exp(-dt / 0.325));
    if (now - fpsAt > 250) { fpsAt = now; hud.setFps(Math.round(dbg.fps)); }
    game.update(dt);
    dbg.touch?.sync();
    // 前 12 帧的渲染耗时：启动收尾卡不卡，看这一串就知道
    const rt0 = performance.now();
    pipeline.render({
      scene, fxScene, camera, dt,
      beforeMain: (r) => level.ground.update(r, scene, camera, time, pipeline.frame),
    });
    if (dbg.frameTimes.length < 12) dbg.frameTimes.push(Math.round(performance.now() - rt0));
    if (!dbg.firstRenderMs) dbg.firstRenderMs = Math.round(performance.now() - rt0);
    input.endFrame();
    requestAnimationFrame(tick);
  };
  // 第一帧放到收尾那一步再启动（见下面 98% 的注释），这里先只把循环定义好
  // 联机：房间、替身、伤害结算。房间里没人时这些对象都空转，不影响单机
  seg('ui:net');
  const lan = new Lan();
  const session = new NetSession({ game, lan });
  game.netSession = session;
  game.net = lan;
  lan.on(() => { if (meta?.visible) meta.refresh(); });
  seg('ui:net');

  // 界面：行动地图 / 军械库 / 联机。设置和排行榜还是用原来的 HUD 菜单（那边已经绑好排行榜后端）
  hud.showMenu({ mode: 'loading', progress: 0.97, note: '准备行动地图…' });
  const clock = (sec) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.floor(Math.max(0, sec)) % 60).padStart(2, '0')}`;
  seg('ui:meta');
  // 局内「开始行动」只负责把选中的行动准备好，然后进「设置 / 准备」页。
  // 鼠标锁定必须由那页的「开始实战」按钮触发：从行动地图直接请求锁定，
  // 部分浏览器会拒绝，界面收起后就停在黑屏，看起来像卡死。
  let pendingRoomStart = false;
  const prepareMission = (id) => {
    const m = missionById(id);
    game.setMission(m);
    settings.force?.('timeOfDay', m.tod);
    pendingRoomStart = !!(lan.state.room && lan.state.host);
  };
  const meta = new MetaUI({
    profile, net: lan, settings,
    // 地址里指定的行动（战区地图页选完行动带着 ?mission= 进来）：浮层直接选中它，不再让人选第二遍
    mission: mission.id,
    // 本页已经加载好的关卡几何；局内只允许启动同一张图
    layout: mission.layout,
    onStart: (id) => {
      if (lan.state.room && !lan.state.host) return meta.toast('等房主开始');
      meta.clearResult();
      meta.hide();
      prepareMission(id);
      hud.showMenu({ mode: 'start' });
    },
    onSettings: () => { prepareMission(meta.selected); meta.hide(); hud.showMenu({ mode: 'start' }); },
  });
  // 房主在准备页点「开始实战」时，才通知房间里的人一起开局
  hud.on('start', () => {
    if (!pendingRoomStart) return;
    pendingRoomStart = false;
    lan.start(game.mission.id);
  });
  seg('ui:meta');
  // 房间里的消息：房主开局 → 所有人进同一场行动；换了地图（码头 ↔ 迷阵）就跟住房主的图重载
  lan.onGame((m) => {
    if (m.t === 'start') {
      meta.clearResult();
      meta.hide();
      game.startMission(m.mission || lan.state.mission);
    }
    if (m.t === 'room' && m.mission) {
      const want = missionById(m.mission);
      if (want.layout !== mission.layout) {
        const q = new URLSearchParams(location.search);
        q.set('mission', want.id);
        location.search = q.toString();
      }
    }
  });
  // 带 ?room=XXXX 进来：自动加入那个房间（房主把链接发出去就能开黑）
  const roomCode = query.get('room');
  if (roomCode) lan.join({ name: settings.get('name') || '指挥官', code: roomCode.trim().toUpperCase() });
  game.onMissionEnd = ({ ok, mission: m, coins, unlocked, stats }) => {
    const acc = stats.shots ? `${Math.round((Math.min(stats.hits, stats.shots) / stats.shots) * 100)}%` : '—';
    meta.result({
      title: ok ? '撤离成功' : '行动失败',
      sub: `${m.code} · ${m.name}${ok ? '' : ' · 小队未能撤离'}`,
      rows: [['肃清区域', `${stats.zones ?? 0} / ${game.missionWaves}`], ['击倒', stats.kills ?? 0], ['命中率', acc], ['用时', clock(stats.time || 0)], ['结算金币', `+${coins}`, true]],
      coins,
      unlocked,
      onAgain: () => { meta.clearResult(); meta.hide(); game.startMission(m.id); },
      onBack: () => { meta.clearResult(); meta.show('missions'); },
    });
  };
  // 第一帧要拍阴影图、跑倒影、上传模型贴图，核显上要好几百毫秒到几秒。
  // 这一帧不画完，浏览器来不及把新进度画出来，玩家看到的就是停在 95% 的加载页。
  // 所以：先把 98% 真画到屏幕上，再跑第一帧，最后才开行动地图。
  hud.showMenu({ mode: 'loading', progress: 0.98, note: '准备画面…' });
  await afterPaint();
  requestAnimationFrame(tick);
  await afterPaint();
  hud.showMenu({ mode: 'loading', progress: 1, note: '进入行动地图…' });
  await afterPaint();
  seg('ui:open');
  meta.open();
  seg('ui:open');
  Object.assign(dbg, { meta, profile, mission, lan, session });
  dbg.gpu = gpu;
  dbg.renderer = renderer;
  dbg.gpuApi = gpu.api;
  dbg.ready = true;
  bootStats.total = performance.now() - t0;
  console.info(`[boot] 就绪，用时 ${((performance.now() - t0) / 1000).toFixed(1)} 秒，着色器程序 ${renderer.info.programs.length} 个`);
}

boot().catch((e) => {
  dbg.error = String(e?.stack || e);
  console.error(e);
  // 别让人卡在加载页：游戏本体已经起来了就直接放「开始实战」，没起来就在进度条下面写清楚是哪一步炸的
  if (dbg.game) {
    dbg.ready = true;
    hud.showMenu({ mode: 'start' });
    hud.notice?.('界面没加载起来，可以直接开打（按 F12 看报错）', 6000);
    return;
  }
  hud.showMenu({ mode: 'loading', note: `加载失败：${e?.message || e}` });
});
