import * as THREE from 'three';
import { Player, DASH } from './player.js';
import { Weapons } from '../weapons/weapons.js';
import { Fx } from '../fx/fx.js';
import { DroneManager } from '../enemies/drones.js';
import { SoldierManager } from '../enemies/soldiers.js';
import { RunStats } from './run_stats.js';
import { wireAudio, updateAudio } from './game_audio.js';
import { ROUTE, ZONE_NAME, objectiveAt, objectiveToward } from '../world/plan.js';
import { Rounds } from './rounds.js';
import { Board } from './board.js';
import { Extraction } from './flight.js';
import { ExfilPoint } from './exfil.js';
import { Civilians } from '../enemies/civilians.js';
import { Sabotage } from '../world/sabotage.js';
import { missionById } from '../meta/missions.js';
import { weaponStats } from '../weapons/arsenal.js';
import { missionCoins } from '../meta/save.js';

const QUALITY = {
  // 低档不下雨、不画海面和地面倒影：开发时后台标签页默认用它
  low: { scale: 0.62, maxPixelRatio: 1, ao: false, fog: true, reflection: false, shadows: 1, rain: false, water: false },
  medium: { scale: 0.8, maxPixelRatio: 1, ao: true, fog: true, reflection: true, shadows: 1, rain: true, water: true },
  high: { scale: 1, maxPixelRatio: 1, ao: true, fog: true, reflection: true, shadows: 2, rain: true, water: true },
  // 超高和高一样按 CSS 像素出图，不跟系统缩放放大：4K 屏开 150% 缩放时跟着放大就是 3840×2160，
  // 像素是高档的 2.25 倍，一帧从 17 毫秒涨到 34 毫秒，瞄准发黏。超高比高多的是每帧重画的阴影盏数
  ultra: { scale: 1, maxPixelRatio: 1, ao: true, fog: true, reflection: true, shadows: 3, rain: true, water: true },
};
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
// 开局、重开、切模式时从黑淡入的时长（秒）；阵亡后画面最多压暗这么多
const FADE_IN = 0.35, DEATH_DIM = 0.35;
const _fwd = new THREE.Vector3(), _up = new THREE.Vector3(), _blastDir = new THREE.Vector3();
const _marks = [];
const _exfilInfo = { dist: 0, board: false }; // 撤离指引每帧复用，不新造对象
// 区域目标的驻守人数：从 3 起每两个目标加 1，6 封顶（区域自己的出生点不够时 soldiers_guard.js 再封一次）
const guards = (n, extra = 0) => Math.min(7, 3 + ((n - 1) >> 1) + extra);
const FIRST_IN = 1.5, NEXT_IN = 4; // 开局到第一个目标、清完一个区域到下一个目标出现（秒）
// 罗盘方位角：0 北（-Z），90 东（+X），和 HUD 罗盘的读数一致
const bearing = (p, from) => (Math.atan2(p.x - from.x, from.z - p.z) * 180) / Math.PI;

// 警报与援兵、误伤平民的代价
const ALARM_DELAY = 30; // 被发现后多久援兵到（秒）
const CIV_PENALTY = 20; // 误伤平民扣多少金币
const REINFORCE_DOORS = {
  // 每个区「两处门」：援兵从这两个门口进场。y 给个大概就行，soldiers.place 会吸到最近的走得到的格子
  yard: [{ x: 25.2, z: 3.0 }, { x: 21, z: -18.4 }],
  warehouse: [{ x: 6, z: -21.6, y: 1.1 }, { x: 22, z: -22.2 }],
  office: [{ x: 7.0, z: -40, y: 1.1 }, { x: -12, z: -34.0, y: 1.1 }],
  street: [{ x: 31, z: -40 }, { x: 29.9, z: 3.0 }],
  rooftop: [{ x: 11.0, z: -34.2, y: 9.0 }, { x: -26.4, z: -44.5, y: 8.1 }],
};

// 一局游戏：状态机（菜单/进行中/暂停/阵亡）、区域目标、计分，以及各子系统之间的接线
export class Game {
  constructor({ pipeline, scene, fxScene, camera, mats, sky, level, input, hud, audio, resize, settings, profile, mission, net, heli }) {
    Object.assign(this, { pipeline, scene, fxScene, camera, mats, sky, level, input, hud, audio, resize, settings, heli });
    // 行动（地图 + 难度）和玩家档案（金币、解锁、装备）。没有档案也能玩：按默认的第一次行动算
    this.mission = mission || missionById('m01');
    this.profile = profile || null;
    this.net = net || null;
    // 一次行动要清几个区域目标：码头的路线是五个区域，迷阵是一张单区图，靠连续三波把区域打空
    this.missionWaves = this.mission.layout === 'maze' ? 3 : ROUTE.length;
    this.missionAt = 0;
    this.finished = false;
    this.extraction = null;
    this.exfil = null;      // 撤离阶段：清完区域后先去绿烟处，按 F 才登机（见 startExfil）
    this.exfilPoint = null; // 登机坪上的绿烟、光柱和地雷（game/exfil.js）
    this.onMissionEnd = null; // 由 main.js 接到结算面板上（参数见 finishMission / missionFailed）
    this.netSession = null;   // 联机会话（net/session.js），单机时是 null
    this.respawnAt = 0;
    this.onNetDeath = () => { if (this.netSession) this.respawnAt = this.time + 5; };
    this.state = 'menu';
    this.want = null;
    this.time = 0;
    this.menuTime = 0;
    // 区域目标：wave 是目标序号（也是敌人的 level），zone 是当前目标的区域名，cleared 是已肃清的区域数。
    // nextWaveAt 设成 Infinity 就不再自动给目标（dev 的量法脚本用），字段名沿用波次时的
    this.wave = 0;
    this.zone = '';
    this.routeI = 0;
    this.cleared = 0;
    this.kills = 0;
    this.score = 0;
    this.nextWaveAt = Infinity;
    this.waveActive = false;
    this.deadAt = 0;
    this.heartbeatAt = 0;
    this.musicHeat = 0; // 交火热度，见 hot()：配乐选层用
    this.damageFx = 0;
    this.indoor = 0;
    this.indoorT = 0;
    this.indoorKind = 'room'; // 'room' 小房间，'hall' 仓库大厅
    this.quality = 'high';
    // 玩法：waves 实战（一个区域一个区域地肃清），range 练习场（没有敌人，只有靶子，弹药不限）
    this.mode = 'waves';
    this.wantMode = null;
    this.targets = null;
    this.smoke = null;
    this.run = new RunStats();
    // 轮次和排行榜：清完一圈五个区域算一轮，成绩报给 board。开过无敌、用脚本注入输入的局不上榜（本机开发除外）
    this.rounds = new Rounds();
    this.board = new Board();
    this.cheated = false;
    hud.bindBoard?.(this.board);
    this.fadeT = 1;
    this.reducedMotion = false;
    this.smokeWant = 0;
    this.brightness = 1;
    scene.add(camera);

    this.player = new Player(camera, level.phys, input);
    this.fx = new Fx({ scene, fxScene, mats, pipeline, phys: level.phys });
    this.drones = new DroneManager({ scene, phys: level.phys, mats, fx: this.fx, audio });
    this.drones.kind = 'drone';
    this.soldiers = new SoldierManager({ scene, phys: level.phys, mats, fx: this.fx, audio, level });
    this.soldiers.kind = 'soldier';
    // 平民 / 人质：不能打，误伤扣金币（enemies/civilians.js）
    this.civilians = new Civilians({ scene, phys: level.phys, level, fx: this.fx, audio });
    // 可引爆的油桶 + 可切断的警报箱（world/sabotage.js）
    this.sabotage = new Sabotage({ scene, phys: level.phys, mats, level, fx: this.fx, audio });
    // 警报状态机：idle → countdown（30 秒）→ 刷援兵；箱子被切断就不会走进 countdown
    this.alarm = { state: 'idle', t: 0, zone: '', sec: 0, cutT: 0 };
    this.alarmZones = new Set();   // 这一局已经叫过援兵的区（每个区只叫一次）
    this.alarmCutTold = new Set(); // 已经提示过「这个区警报箱切断了」
    // 武器每次射线都现查这张表，后加载的靶场直接 push 进来
    this.enemyGroups = [this.drones, this.soldiers, this.civilians, this.sabotage];
    this.weapons = new Weapons({
      camera, pipeline, scene, fxScene, mats, input, audio, hud,
      player: this.player, phys: level.phys, fx: this.fx, enemies: this.enemyGroups,
    });
    level.lighting.addFogLights(this.drones.lights, 0.55);
    this.fx.setRainLights(level.lighting.fogLights.map((f) => f.light));
    this.wire();
    this.player.respawn(level.spawn);
    this.weapons.setVisible(false);
    // 撤离点和登机演出提前建好：登机坪的灯只有在可见时才算进灯光数量，直升机和小队平时也是隐藏的。
    // 等到撤离那一刻才第一次亮出来，着色器就只能在主线程上现场编——本机实测撤离那一帧卡 100 秒
    //（画面不动、音乐照响）。提前建好，加载页的 compileAsync 会把它们一起编掉（见 main.js 的 warmExtraction）
    this.exfilPoint = new ExfilPoint({ scene, fx: this.fx, audio, pad: this.padPoint(), phys: level.phys });
    if (heli) this.extraction = new Extraction({ scene, camera, level, heli });
    this.loadExtras();
    if (settings) {
      settings.onChange((key, value) => this.applySetting(key, value));
      input.onFullscreenWant = (on) => settings.set('fullscreen', on ? 'on' : 'off');
      for (const key of settings.keys()) this.applySetting(key, settings.get(key));
    }
  }

  // 加载页里预热撤离要用的着色器：直升机、小队、登机坪的绿烟平时都藏着，
  // renderer.compileAsync 会跳过隐藏对象，等到撤离那一刻才亮出来就得在主线程上现场编
  warmExtraction(on = true) {
    if (!this.extraction) return;
    this.extraction.plane.visible = on;
    for (const a of this.extraction.squad) a.setVisible(on);
    this.exfilPoint?.setVisible(on);
  }

  // 靶场和烟雾弹各是一个独立模块：加载失败只少一个功能，不拖垮启动
  async loadExtras() {
    const { scene, mats, fx, audio, level } = this, phys = level.phys;
    try {
      const m = await import('../enemies/targets.js');
      const t = new m.TargetRange({ scene, phys, mats, fx, audio, level });
      t.kind = 'target';
      t.onKill = (target, info) => this.killFeedback('target', info);
      this.enemyGroups.push(t);
      this.targets = t;
      t.setActive(this.mode === 'range' && this.state !== 'menu');
    } catch (e) { console.warn('[game] 靶场没加载起来', e); }
    try {
      const m = await import('./smoke.js');
      this.smoke = new m.SmokeGrenades({ scene, phys, mats, fx, audio });
    } catch (e) { console.warn('[game] 烟雾弹没加载起来', e); }
  }

  applySetting(key, value) {
    if (key === 'sensitivity') this.player.sensitivity = 0.0021 * value;
    else if (key === 'adsSensitivity') this.player.adsScale = value;
    else if (key === 'brightness') { this.brightness = value; this.applyExposure(); }
    else if (key === 'timeOfDay') {
      this.level.setTime?.(value);
      const tod = this.level.tod;
      if (tod?.ambient) this.fx.ambient.set(tod.ambient.r, tod.ambient.g, tod.ambient.b);
      this.fx.rain.intensity = tod?.rain ?? 1;
      this.audio.setRain?.(tod?.rain ?? 1);
      this.audio.setTimeOfDay?.(value); // 环境层和地面湿度（沥青上叠不叠水声）跟着时段走
      this.applyExposure();
    }
    else if (key === 'knifeSkin') this.weapons.knife.setSkin?.(value);
    else if (key === 'sprintMode') this.player.sprintMode = value;
    else if (key === 'fullscreen') this.input.setFullscreen(value === 'on');
    else if (key === 'volume') this.audio.setMaster(value);
    else if (key === 'name') this.board.setName(value);
    else if (key === 'quality') this.applyQuality(value);
    else if (key === 'motion') {
      // 减弱：视野拉伸和喷气滚转只留三成，喷气的后处理（模糊、速度线）关掉，低血红晕不脉动
      this.reducedMotion = value === 'reduced';
      this.player.motion = this.reducedMotion ? 0.3 : 1;
    } else if (key === 'fov') {
      const d = value - this.player.baseFov;
      this.player.baseFov = value;
      // 对局中（含暂停）相机直接挪到新视野，不等阻尼；菜单镜头固定 46 度
      if (d && this.state !== 'menu') { this.camera.fov += d; this.camera.updateProjectionMatrix(); }
    }
  }

  // 曝光 = 当前时段的基准 × 玩家调的亮度
  applyExposure() {
    this.pipeline.final.uExposure.value = (this.level.tod?.exposure ?? 1) * this.brightness;
  }

  // 击杀反馈：音效、准心上的击杀标记、加分飘字。实战和练习场共用
  killFeedback(kind, info = {}) {
    const headshot = !!info.headshot;
    const mult = this.mode === 'range' ? 1 : Math.max(1, this.wave);
    const bonus = headshot ? 70 * mult : 0;
    const points = (kind === 'soldier' ? 150 : 100) * mult + bonus;
    this.kills++;
    this.run.kill(headshot);
    this.score += points;
    this.profile?.addCoins(headshot ? 11 : 8);
    if (this.netSession?.isHost) this.netSession.lan.reportKills(this.kills);
    this.hud.setScore(this.score);
    this.hud.kill?.({ kind, headshot, points, bonus, dist: info.dist, time: this.time });
    this.audio.play(headshot ? 'killHeadshot' : 'killConfirm', { volume: 0.8 });
    this.hot(0.3);
  }

  // 交火热度 0..1：开火、命中、挨打都往上推，每帧按时间衰减（game_audio.js）。配乐按它选层
  hot(amount) {
    this.musicHeat = Math.min(1, (this.musicHeat || 0) + amount);
  }

  // ---- 平民、警报箱、油桶 ----

  // 打中平民：扣金币、扣分，出提示；一局里每个平民只扣一次（打伤扣，补枪不重复扣）
  civilianHit(c, { fatal, first }) {
    if (first) {
      const taken = this.profile ? this.profile.takeCoins(CIV_PENALTY) : 0;
      this.score = Math.max(0, this.score - 50);
      this.hud.setScore(this.score);
      this.hud.notice(fatal ? `误伤平民 · 扣 ${taken || CIV_PENALTY} 金币` : `平民不能打 · 扣 ${taken || CIV_PENALTY} 金币`, 2400);
      this.audio.play('uiClick', { volume: 0.5, pitch: 0.7 });
    }
    this.audio.play('npcAlert', { position: c.pos, volume: 0.8 });
  }

  // 油桶炸开：按距离给附近的人、无人机、平民和玩家算伤害（中心 250，边缘 0）
  blastDamage({ x, y, z, radius, power }) {
    const falloff = (d) => (d >= radius ? 0 : power * Math.pow(1 - d / radius, 1.25));
    const p = this.player.position;
    const dp = Math.hypot(p.x - x, p.y + 1 - y, p.z - z);
    if (dp < radius && this.state === 'playing') {
      const dmg = falloff(dp) * 0.55;
      this.damageFx = Math.min(1, this.damageFx + 0.7);
      this.player.takeDamage(dmg, { x, z }, 'explosion');
      this.hot(0.5);
    }
    for (const s of this.soldiers.active) {
      if (!s.alive) continue;
      const d = Math.hypot(s.chest.x - x, s.chest.y - y, s.chest.z - z);
      const dmg = falloff(d);
      if (dmg <= 0) continue;
      _blastDir.set(s.pos.x - x, 0, s.pos.z - z).normalize();
      this.soldiers.hit(s, dmg, s.chest, _blastDir, 'torso', { silent: true });
    }
    for (const d of this.drones.drones) {
      if (!d.alive) continue;
      const dist = d.position.distanceTo(_blastDir.set(x, y + 0.8, z));
      const dmg = falloff(dist);
      if (dmg > 0) this.drones.hit(d, dmg, d.position, null);
    }
    for (const c of this.civilians.list) {
      if (!c.alive) continue;
      const dist = Math.hypot(c.pos.x - x, c.pos.y + 1.1 - y, c.pos.z - z);
      const dmg = falloff(dist);
      if (dmg > 0) this.civilians.hit(c, dmg, null, null);
    }
  }

  // 有人在某个区看见玩家：这个区的警报箱还没被切断就叫援兵
  onSpotted(s) {
    if (this.state !== 'playing' || this.exfil) return;
    const a = this.alarm;
    if (a.state !== 'idle') return;
    const zone = s.zone || objectiveAt(s.pos.x, s.pos.y, s.pos.z);
    if (!zone || this.alarmZones.has(zone)) return;
    const label = ZONE_NAME[zone] || '本区';
    if (this.sabotage.isCut(zone)) {
      if (!this.alarmCutTold.has(zone)) {
        this.alarmCutTold.add(zone);
        this.hud.notice(`${label}的警报箱已切断 · 不会叫援兵`, 2600);
      }
      return;
    }
    a.state = 'countdown';
    a.t = ALARM_DELAY;
    a.zone = zone;
    a.sec = ALARM_DELAY;
    this.sabotage.boxOf(zone) && (this.sabotage.boxOf(zone).fast = true);
    this.hud.notice(`警报触发 · ${ALARM_DELAY} 秒后援兵从两处门进场`, 3200, 'wave');
    this.audio.play('npcAlert', { volume: 1 });
    this.hot(0.3);
  }

  // 切断警报箱
  onAlarmCut(box) {
    const a = this.alarm;
    const label = ZONE_NAME[box.zone] || '本区';
    if (a.state === 'countdown' && a.zone === box.zone) {
      a.state = 'idle';
      a.cutT = 3.6;
      this.hud.notice('警报已切断 · 援兵取消', 2800, 'wave');
    } else {
      this.hud.notice(`${label}警报箱已切断 · 不会再叫援兵`, 2600);
    }
  }

  // 警报的每帧：倒计时 / 切断提示；走到箱子旁边给「按 F 切断」
  alarmTick(dt) {
    const a = this.alarm;
    // 提示和 F 先处理：警报已经响了也还能跑过去切断，把援兵叫停
    const box = this.sabotage.nearBox(this.player.position);
    this.hud.setPrompt(box ? '按 F 切断警报箱' : '');
    if (box && this.input.pressed('KeyF')) this.sabotage.cut(box);
    if (a.state === 'countdown') {
      a.t -= dt;
      if (a.t > 0) {
        this.hud.setAlarm({ sec: a.t, zone: ZONE_NAME[a.zone] || '' });
        return;
      }
      a.state = 'idle';
      a.cutT = 0;
      this.spawnReinforcements(a.zone);
    }
    if (a.cutT > 0) {
      a.cutT -= dt;
      this.hud.setAlarm({ cut: true, zone: ZONE_NAME[a.zone] || '' });
      return;
    }
    this.hud.setAlarm(null);
  }

  // 援兵：从这一区的两处门各进一半人，直接朝玩家压过来
  spawnReinforcements(zone) {
    const doors = REINFORCE_DOORS[zone] || REINFORCE_DOORS.yard;
    const n = Math.min(5, 2 + Math.floor(this.wave / 2));
    for (let i = 0; i < n; i++) {
      const d = doors[i % doors.length];
      const a = (i / n) * Math.PI * 2;
      this.soldiers.place(d.x + Math.cos(a) * 0.9, d.y || 0, d.z + Math.sin(a) * 0.9, this.wave, { hunter: true, wait: i * 0.12 });
    }
    this.alarmZones.add(zone);
    const box = this.sabotage.boxOf(zone);
    if (box) box.fast = false; // 援兵到了，灯不用再急闪
    this.hud.notice(`${ZONE_NAME[zone] || '本区'}援兵抵达 · ${n} 人从两处门进场`, 3200, 'wave');
    this.audio.play('waveStart', { volume: 0.9 });
    this.hot(0.4);
  }

  wire() {
    const { player, hud, audio, input, fx, drones } = this;
    wireAudio(this); // 脚步、下蹲、探头这类拟音，弹壳，界面声，遮挡和灯具嗡声
    player.onDash = () => {
      audio.play('dash', { volume: 0.8 });
      fx.dashJet?.(player.position, player.dashX, player.dashZ, player.grounded);
    };
    player.onDamage = (angle, amount, from) => {
      hud.damage(angle, from?.x, from?.z);
      audio.play('hurt', { volume: 0.7 });
      this.damageFx = Math.min(1, this.damageFx + amount / 28);
      this.rounds.hurt(amount);
      this.weapons.vm.punch(0.25, -0.1, 0.5, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.2);
      this.hot(0.55);
    };
    player.onDeath = () => {
      this.deadAt = this.time;
      this.run.died(this.time, player.lastHit);
      this.state = 'dying';
      this.weapons.setVisible(false);
      // 撤离路上踩了雷：绿烟和光柱一起收掉，不然阵亡镜头里还有一柱烟在飘
      this.endExfil();
      audio.setMuffle(1);
      audio.play('playerDeath');
    };
    drones.onKill = () => this.killFeedback('drone');
    this.soldiers.onKill = (soldier, info) => this.killFeedback('soldier', info);
    // 有人看见玩家：警报响，30 秒后两处门刷援兵（这个区的警报箱切断过就不叫了）
    this.soldiers.onSpot = (s) => this.onSpotted(s);
    this.sabotage.onBlast = (e) => this.blastDamage(e);
    this.sabotage.onCut = (box) => this.onAlarmCut(box);
    this.civilians.onHit = (c, info) => this.civilianHit(c, info);
    this.weapons.onShot = () => {
      this.soldiers.hear(player.position, 45);
      this.civilians.alarm(player.position.x, player.position.z, 20); // 枪一响，附近的平民抱头跑开
      this.run.shot();
      this.netSession?.sendShot(this.weapons.rifle.s.damageSoldier);
      if (this.mode === 'range' && this.weapons.rifle.reserve < 60) this.weapons.resupply();
      this.hot(0.14);
    };
    // 命中率只算步枪：刀砍中也会走这个钩子，但不算开枪
    this.weapons.onHit = () => {
      if (this.weapons.current === this.weapons.rifle) this.run.hit();
      this.hot(0.1);
    };
    // 菜单的开始按钮带上玩法（'waves' 或 'range'）；不带就沿用上一次的
    hud.on('start', (mode) => this.request('start', mode));
    hud.on('resume', () => this.request('resume'));
    hud.on('restart', () => this.request('start'));
    // 真锁定了鼠标在玩的时候，误按 Ctrl+W 之类先弹确认，不直接丢进度
    window.addEventListener('beforeunload', (e) => { if (input.locked && this.state === 'playing') e.preventDefault(); });
    input.onLockChange = (locked) => {
      if (locked && this.want) this.enter();
      else if (!locked && this.state === 'playing') this.pause();
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') { e.preventDefault(); hud.toggleFps(); }
    });
  }

  // 开始/继续都要先拿到指针锁定；拿到后才真正进入游戏
  request(what, mode) {
    this.want = what;
    if (mode === 'waves' || mode === 'range') this.wantMode = mode;
    this.audio.unlock();
    if (this.input.active) this.enter();
    else this.input.lock();
  }

  enter() {
    const what = this.want;
    this.want = null;
    if (what === 'start' || this.state !== 'paused') this.newRun();
    this.state = 'playing';
    this.hud.showMenu({ mode: 'hidden' });
    this.audio.resume();
    this.audio.setWorldPaused(false);
    this.audio.setMuffle(0);
  }

  newRun() {
    if (this.wantMode) this.mode = this.wantMode;
    this.wantMode = null;
    const range = this.mode === 'range';
    this.drones.clear();
    this.soldiers.clear();
    this.smoke?.clear();
    this.civilians.reset();
    this.sabotage.reset();
    Object.assign(this.alarm, { state: 'idle', t: 0, zone: '', sec: 0, cutT: 0 });
    this.alarmZones.clear();
    this.alarmCutTold.clear();
    this.hud.setAlarm?.(null);
    this.hud.setPrompt?.('');
    this.targets?.reset();
    this.targets?.setActive(range);
    this.run.reset(this.time);
    this.rounds.reset(this.time);
    this.leadRound = 1;
    this.cheated = false;
    if (!range) this.board.begin();
    this.smokeWant = 0;
    this.fx.clear();
    this.wave = 0;
    this.zone = '';
    this.routeI = 0;
    this.cleared = 0;
    this.kills = 0;
    this.score = 0;
    this.musicHeat = 0;
    this.waveActive = false;
    this.nextWaveAt = range ? Infinity : this.time + FIRST_IN;
    this.missionAt = this.time;
    this.finished = false;
    this.extraction?.reset();
    this.endExfil();
    this.damageFx = 0;
    this.pipeline.final.uDesat.value = 0; // 阵亡时的去色，不清的话淡入完还要灰半秒
    // 从黑淡入：这一帧就压黑，TAA 的历史帧（菜单镜头或上一局）作废，相机视野在 respawn 里直接设到位
    this.fadeT = 0;
    this.pipeline.final.uFade.value = 0;
    this.pipeline.historyValid = false;
    // 装备：军械库里选的枪和升级在这一刻生效（数值换掉，模型和动作不变）
    if (this.profile) {
      const st = weaponStats(this.profile.loadout, this.profile.levelsOf(this.profile.loadout));
      Object.assign(this.weapons.rifle.s, st);
      this.weapons.rifle.name = st.name;
    }
    this.applyMods();
    this.player.respawn(this.spawnPoint());
    this.weapons.reset();
    this.weapons.setVisible(true);
    this.netSession?.onRunStart();
    this.hud.setScore(0);
    this.hud.setObjective('', 0);
    this.hud.resetRun?.();
    this.hud.setMode?.(this.mode);
    this.hud.layer?.removeAttribute('data-cine');
    // 实战的第一句提示是第一个目标（objectives 里出）
    if (range) this.hud.notice('练习场：只有靶子，弹药不限', 2800);
  }

  // 出生点：联机时按自己在房间里的序号往两侧错开一米多，几个人不会叠在一起
  spawnPoint() {
    const b = this.level.spawn, i = this.netSession ? this.netSession.spawnIndex() : 0;
    if (!i) return b;
    const side = i % 2 ? 1 : -1, step = Math.ceil(i / 2) * 1.7;
    return { ...b, x: b.x + side * step * Math.cos(b.yaw || 0), z: b.z - side * step * Math.sin(b.yaw || 0) };
  }

  // 行动难度：回血速率、补给系数、每个区域多几个守卫、无人机多几架
  applyMods() {
    const mods = this.mission.mods || {};
    this.player.regenScale = mods.regen ?? 1;
    this.ammoScale = mods.ammo ?? 1;
    this.extraDrones = mods.drone || 0;
    this.extraGuards = mods.guards || 0;
  }

  // 换行动：同一张图直接重开，换了图（码头 ↔ 迷阵）只能重载页面换几何
  setMission(mission) { this.mission = mission; this.missionWaves = mission.layout === 'maze' ? 3 : ROUTE.length; }

  startMission(id) {
    const m = missionById(id);
    if (!m) return;
    if (m.layout !== this.level.layout) {
      const q = new URLSearchParams(location.search);
      q.set('mission', m.id);
      location.search = q.toString();
      return;
    }
    this.setMission(m);
    this.settings?.force?.('timeOfDay', m.tod);
    this.request('start', 'waves');
  }

  // 目标区域的中文名：迷阵是单区图，报「转运区」；码头按分区名
  zoneLabel() { return this.mission.layout === 'maze' ? '转运区' : ZONE_NAME[this.zone] || ''; }

  // 登机坪的坪心：码头在卸货场北侧（19, -40），迷阵在北面那块画着 H 的坪上，由 level.exit 给
  padPoint() {
    const e = this.level.exit || { x: 19, z: -40 };
    return { x: e.x, z: e.z };
  }

  // 撤离阶段：最后一个区域清完，坪上点起绿烟，玩家自己走过去。这一段照常能走能开枪，
  // 只是没有新目标了；走到坪边按 F 才进登机演出（startExtraction）。
  // 坪这一片有 45% 的概率埋了雷（exfil.js 里掷），踩上就炸死——撤离前最后一段路。
  startExfil() {
    if (this.exfil || this.state !== 'playing' || this.finished) return;
    // 打完收工：警报倒计时作废，撤离路上不会再有援兵
    this.alarm.state = 'idle';
    this.alarm.cutT = 0;
    this.hud.setAlarm?.(null);
    this.hud.setPrompt?.('');
    const pad = this.padPoint();
    this.exfil = { near: false };
    this.exfilPoint ||= new ExfilPoint({
      scene: this.scene, fx: this.fx, audio: this.audio, pad, phys: this.level.phys,
    });
    this.exfilPoint.start(this.player.position);
    this.hud.setObjective('', 0);
    this.hud.notice('全员撤离：顺着绿烟到登机坪', 3200, 'wave');
    this.audio.play('waveClear', { volume: 0.8 });
    this.netSession?.lan.send({ t: 'ev', e: { k: 'exfilCall' } });
  }

  endExfil() {
    this.exfil = null;
    this.exfilPoint?.stop();
    this.hud.setExfil?.(null);
    this.hud.setCompassGoal?.(null);
  }

  // 撤离阶段的每帧：罗盘指绿烟、HUD 报距离、贴近了给 F 提示，顺便查有没有踩雷
  exfilTick() {
    const st = this.exfil, p = this.player.position, pad = this.exfilPoint.pad;
    const d = this.exfilPoint.distTo(p);
    this.hud.setCompassGoal(bearing(pad, p));
    const near = d < 6.2;
    _exfilInfo.dist = d;
    _exfilInfo.board = near;
    this.hud.setExfil(_exfilInfo);
    if (near && !st.near) {
      st.near = true;
      this.hud.notice('登机坪就在前面 · 按 F 登机', 2400, 'wave');
    }
    const mine = this.exfilPoint.step(p);
    if (mine) this.blowMine(mine);
    if (this.input.pressed('KeyF') && this.exfilPoint.near(p)) this.boardHeli();
  }

  // 踩中地雷：一团火光，人当场没了（撤离在即，抬走就等于这一局白打）
  blowMine(mine) {
    const p = { x: mine.x, y: 0.25, z: mine.z };
    this.fx.explosion(p, { scale: 2.6 });
    this.audio.play('droneExplode', { position: p, volume: 1 });
    this.audio.play('impactGravel', { position: p, volume: 0.9 });
    this.damageFx = 1;
    this.weapons.vm.punch(0.6, -0.2, 0.5, 0.5, 0.9);
    this.player.takeDamage(500, { x: mine.x, z: mine.z }, 'mine');
  }

  // 按 F 登机：绿烟收掉，交给 flight.js 的登机演出
  boardHeli() {
    this.endExfil();
    this.startExtraction();
  }

  // 撤离：清完全部区域后小队登机。这一段不放玩家操作，镜头由 flight.js 控
  startExtraction() {
    if (this.state === 'extract' || this.finished) return;
    this.state = 'extract';
    this.weapons.setVisible(false);
    this.hud.layer?.setAttribute('data-cine', '');
    this.hud.setCrosshair?.({ visible: false });
    this.hud.notice('全员登机撤离', 2600, 'wave');
    this.player.velocity.set(0, 0, 0);
    this.extraction ||= new Extraction({ scene: this.scene, camera: this.camera, level: this.level, heli: this.heli });
    this.extraction.start(this.player, this.netSession?.squadNames() || [], this.profile?.squadLooks?.() || null);
    this.audio.setMuffle?.(0.35);
    this.netSession?.lan.send({ t: 'ev', e: { k: 'exfil' } });
    this.coinsPending = missionCoins({ kills: this.kills, headshots: this.run.headshots, zones: this.cleared, reward: this.mission.reward });
  }

  // 行动完成：结算金币、解锁下一个行动，交给外面的结算面板
  finishMission() {
    if (this.finished) return;
    this.finished = true;
    this.state = 'menu';
    this.input.unlock();
    this.pipeline.final.uFade.value = 0;
    this.audio.setWorldPaused(true);
    const coins = this.coinsPending ?? missionCoins({ kills: this.kills, headshots: this.run.headshots, zones: this.cleared, reward: this.mission.reward });
    const rec = this.profile
      ? this.profile.completeMission(this.mission.id, { time: this.time - this.missionAt, kills: this.kills, coins })
      : { coins, unlocked: null };
    this.onMissionEnd?.({ ok: true, mission: this.mission, coins, unlocked: rec.unlocked ?? null, stats: this.stats() });
  }

  // 阵亡：这一局没打完，只结算击倒拿到的金币
  missionFailed() {
    const coins = this.kills * 8 + this.run.headshots * 3;
    if (coins) this.profile?.addCoins(coins);
    this.onMissionEnd?.({ ok: false, mission: this.mission, coins, unlocked: null, stats: this.stats() });
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.hud.showMenu({ mode: 'paused', stats: this.stats() });
    // 只停世界里的声音，菜单的界面声照常；上下文不挂起，继续时没有爆音
    this.audio.setWorldPaused(true);
  }

  // 本局战绩：暂停和阵亡菜单用，字段见 hud.js 的 fillStats
  stats() {
    return { mode: this.mode, wave: this.wave, round: this.rounds.n, zones: this.cleared, kills: this.kills, score: this.score, ...this.run.snapshot(this.time) };
  }

  // 只在本次运行切画质（省内存档、调试）：设置面板跟着显示，存档里还是玩家选的档
  setQuality(name) {
    if (!QUALITY[name]) return;
    this.settings?.force?.('quality', name);
    if (this.quality !== name) this.applyQuality(name);
  }

  applyQuality(name) {
    const q = QUALITY[name];
    if (!q) return;
    this.quality = name;
    const s = this.pipeline.settings;
    s.scale = q.scale; s.maxPixelRatio = q.maxPixelRatio; s.ao = q.ao; s.fog = q.fog;
    this.level.ground.enabled = q.reflection;
    this.level.lighting.perFrame = q.shadows;
    this.fx.rain.enabled = q.rain;
    const sea = this.scene.getObjectByName('sea');
    if (sea) sea.visible = q.water;
    this.resize();
  }

  // 区域目标：沿 ROUTE 一圈圈推进。敌人驻守在目标区域里等玩家过去（soldiers_guard.js），无人机出几架由 drones.spawnFor 定；
  // 清完补弹药，NEXT_IN 秒后给下一个。目标序号就是敌人的 level。走完一圈算一轮（roundDone），不停，接着走下一圈
  objectives() {
    if (this.netSession?.pvp) return; // 对战：没有区域目标，也不刷人机
    if (this.exfil) return this.exfilTick(); // 打完了：不再刷新目标，改指路去登机坪
    const { drones, soldiers, hud, audio, player } = this, p = player.position;
    if (player.invulnerable || this.input.fake) this.cheated = true;
    if (!this.waveActive && this.time >= this.nextWaveAt) {
      this.wave++;
      this.waveActive = true;
      this.waveAt = this.time;
      // 某个分区没建起来（没有出生点）就跳到路线上的下一个
      const extra = this.extraGuards || 0;
      if (this.mission.layout === 'maze') {
        // 单区图：每波都刷在车道口，不等玩家走到别的区域
        this.zone = 'yard';
        this.routeI++;
        soldiers.spawnGarrison(this.zone, guards(this.wave, extra), this.wave, player);
      } else {
        for (let i = 0; i < ROUTE.length; i++) {
          this.zone = ROUTE[this.routeI++ % ROUTE.length];
          if (soldiers.spawnGarrison(this.zone, guards(this.wave, extra), this.wave, player)) break;
        }
      }
      // 无人机：迷阵这类行动从第一波就配，多配几架（spawnFor 内部按等级决定几架）
      const droneLevel = this.wave + (this.extraDrones ? 3 : 0);
      for (let d = 0; d <= (this.extraDrones || 0); d++) drones.spawnFor?.(droneLevel, this.zone);
      audio.play('waveStart', { volume: 0.8 });
      const here = objectiveAt(p.x, p.y, p.z) === this.zone;
      // 路线已经走进下一圈而这一轮还没结（最后一个区域没建起来被跳过了）：在这里补上
      if (Math.ceil(this.routeI / ROUTE.length) > this.rounds.n) this.roundDone();
      // 第 2 轮起每轮的第一个目标带上轮次
      const lead = this.rounds.n > 1 && this.leadRound !== this.rounds.n ? `第 ${this.rounds.n} 轮 · ` : '';
      this.leadRound = this.rounds.n;
      hud.notice(`${lead}${here ? '肃清' : '前往'}${this.zoneLabel()}`, 2600, 'wave');
    }
    const alive = drones.aliveCount + soldiers.aliveCount;
    if (this.waveActive && alive === 0 && this.time - this.waveAt > 1) {
      this.waveActive = false;
      this.nextWaveAt = this.time + NEXT_IN;
      this.cleared++;
      this.score += 250 * this.wave;
      this.profile?.addCoins(25);
      hud.setScore(this.score);
      audio.play('waveClear', { volume: 0.8 });
      // 清够这次行动要求的区域数：上报这一轮成绩，小队登机撤离
      if (this.cleared >= this.missionWaves) {
        this.roundDone();
        this.startExfil();
        return; // 这一帧不要再写目标区域：撤离阶段 HUD 换成绿烟指引
      }
      else hud.notice('区域已肃清', 2400, 'wave');
      this.weapons.resupply(this.ammoScale);
    }
    hud.setObjective(this.zoneLabel(), alive);
    hud.setRound?.(this.rounds.live(this.time, this.run, this.kills));
    // 罗盘：玩家不在目标区域里时标区域的方位；剩下不多于 2 个敌人时标出他们（还没落地的士兵不标）
    _marks.length = 0;
    let goal = null;
    if (this.waveActive) {
      if (alive > 0 && alive <= 2) {
        for (const s of soldiers.active) if (s.alive) _marks.push(bearing(s.pos, p));
        for (const d of drones.drones) if (d.alive) _marks.push(bearing(d.position, p));
      }
      if (objectiveAt(p.x, p.y, p.z) !== this.zone) {
        const to = objectiveToward(this.zone, p.x, p.z);
        if ((to.x - p.x) ** 2 + (to.z - p.z) ** 2 > 1) goal = bearing(to, p);
      }
    }
    hud.setCompassMarks?.(_marks);
    hud.setCompassGoal?.(goal);
  }

  // 清完一圈：这一轮的成绩定格、上报，下一轮从这一刻起算。难度跟着目标序号涨，第 2 轮起打空罚时（rounds.js）
  roundDone() {
    const r = this.rounds.close(this.time, this.run, this.kills);
    this.hud.roundDone?.(r);
    if (!this.cheated || this.board.local) this.board.report(r, this.settings?.get('timeOfDay'));
  }

  // 菜单背景：贴着地面的慢速环绕镜头
  menuCamera(dt) {
    this.menuTime += dt;
    const t = this.menuTime * 0.045 + 0.6, cam = this.camera;
    cam.position.set(Math.sin(t) * 7 - 1.5, 1.1 + Math.sin(t * 1.7) * 0.2, 14.5 + Math.cos(t) * 1.6);
    cam.lookAt(1 + Math.sin(t * 0.6) * 3, 2.3, -9);
    if (Math.abs(cam.fov - 46) > 0.01) { cam.fov = 46; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }

  update(dt, force = false) {
    if (this.frozen && !force) dt = 0;
    const { player, hud, audio, input, weapons, drones, fx, camera, pipeline } = this;
    const playing = this.state === 'playing', dying = this.state === 'dying';
    const sim = playing || dying ? dt : 0;
    this.time += sim;
    this.fadeT += sim;

    // 撤离演出：世界继续走（雨、灯、粒子），玩家和武器不动，镜头归 flight.js
    if (this.state === 'extract') {
      this.time += dt;
      const done = this.extraction?.update(dt);
      this.fx.update(dt, camera);
      this.level.lighting.update(dt);
      this.level.update(dt);
      this.sky.update(dt);
      pipeline.final.uFade.value = 1; // 1 = 不压黑（0 才是全黑），撤离时不淡出
      pipeline.final.uDamage.value = 0;
      pipeline.final.uAds.value = 0;
      pipeline.final.uDash.value = 0;
      hud.setHealth(Math.round(player.health));
      updateAudio(this, dt, 0);
      if (done) this.finishMission();
      return;
    }

    if (this.state === 'menu') this.menuCamera(dt);
    else if (sim > 0) {
      player.update(sim);
      weapons.update(sim, playing && player.alive);
      // 多人合作：敌人打「离自己最近的那个真人」，单机时就是本地玩家（不额外分配对象）
      const tgt = this.netSession ? this.netSession.combatTarget(player) : player;
      drones.update(sim, tgt);
      this.soldiers.update(sim, tgt);
      this.targets?.update(sim, tgt);
      // 烟雾弹：左手腾不出来时（换弹、切枪途中）把这次按键留 1 秒，腾出来就扔
      if (playing && player.alive && input.pressed('KeyG')) this.smokeWant = 1;
      if (this.smokeWant > 0) {
        this.smokeWant -= sim;
        const smoke = this.smoke;
        if (!player.alive || !smoke || smoke.ready < 1) this.smokeWant = 0;
        else if (weapons.throwOffhand(() => smoke.throw(camera, player))) this.smokeWant = 0;
      }
      this.smoke?.update(sim);
      // 平民和油桶、警报箱：撤离演出那一段世界仍在走，但这里只跟正常对局
      this.civilians.update(sim, tgt);
      this.sabotage.update(sim, tgt);
      if (playing) this.alarmTick(sim);
      else this.hud.setPrompt?.('');
      if (playing && this.mode === 'waves') this.objectives();
      // 和暂停菜单同一份数据（stats()）：命中只算步枪，刀砍中靶子不算
      else if (playing) hud.setRange?.({ shots: this.run.shots, hits: Math.min(this.run.hits, this.run.shots), kills: this.kills, headshots: this.run.headshots });
    }
    fx.update(this.state === 'paused' ? 0 : dt, camera);
    // 撤离点的绿烟、光柱和引信：待撤离和阵亡镜头里都要接着飘
    this.exfilPoint?.update(this.state === 'paused' ? 0 : dt, player.alive ? player.position : null);
    this.level.lighting.update(dt);
    this.level.update(this.state === 'paused' ? 0 : dt);
    this.sky.update(dt);

    if (dying && this.time - this.deadAt > 1.6) {
      // 只有在房间里（联机）才原地复活：单机一个人倒下就是这一局结束，走阵亡结算
      if (this.netSession?.lan?.state?.room) {
        // 联机：小队还在打，几秒后原地复活（不然一个人倒下整局就结束了）
        if (this.time >= this.respawnAt) this.respawnPlayer();
      } else {
        this.state = 'dead';
        this.input.unlock();
        this.missionFailed();
        // 结算页上世界已经停住：世界的声音一起停（阵亡音走界面总线，尾巴照常放完）
        audio.setWorldPaused(true);
      }
    }

    // HUD 和画面反馈
    const hp = player.health;
    hud.setHealth(Math.round(hp));
    hud.setCompass((((-player.yaw * 180) / Math.PI) % 360 + 360) % 360);
    hud.updateArcs?.(player.position.x, player.position.z, player.yaw);
    hud.setAbility?.('dash', 1 - Math.max(0, player.dashCool) / DASH.cooldown);
    hud.setAbility?.('smoke', this.smoke ? this.smoke.ready : 0, this.smoke?.cool);
    this.damageFx = damp(this.damageFx, 0, 2.2, dt);
    const low = playing ? Math.max(0, 1 - hp / 45) : 0;
    const f = pipeline.final;
    const pulse = this.reducedMotion ? 0.75 : 0.75 + 0.25 * Math.sin(this.time * 5.2);
    f.uDamage.value = Math.min(0.85, this.damageFx * 0.55 + low * 0.38 * pulse);
    f.uDesat.value = damp(f.uDesat.value, dying || this.state === 'dead' ? 0.85 : low * 0.45, 4, dt);
    f.uAds.value = weapons.ads;
    f.uDash.value = playing && !this.reducedMotion ? player.dash : 0;
    const dead = dying || this.state === 'dead';
    const dim = dead ? DEATH_DIM * smooth((this.time - this.deadAt) / 1.6) : 0;
    f.uFade.value = this.state === 'menu' ? 1 : smooth(this.fadeT / FADE_IN) * (1 - dim);
    f.uDashDir.value.set(player.dashS, player.dashF);
    updateAudio(this, dt, low);
    if (playing && player.sliding && player.grounded) fx.slideDust?.(player.position, player.velocity, player.surface);

    camera.getWorldDirection(_fwd);
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.setListener(camera.position, _fwd, _up);
    this.netSession?.update(dt);
  }

  // 联机复活：回到出生点，弹药补满（不然死一次就没子弹了）
  respawnPlayer() {
    this.player.respawn(this.spawnPoint());
    this.weapons.reset();
    this.weapons.setVisible(true);
    this.state = 'playing';
    this.fadeT = 0;
    this.pipeline.final.uDesat.value = 0;
    this.hud.notice('小队把你拉了回来', 2200, 'wave');
    this.audio.setMuffle?.(0);
    this.netSession?.sendPos();
  }
}
