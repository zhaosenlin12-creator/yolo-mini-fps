# dev 预览页

模型和特效单独看效果用，不进游戏。开发服务器跑着时打开 `http://localhost:5183/dev/<名字>.html`。

每个预览页是一对文件：`dev/<名字>.html` 引入 `dev/<名字>.js`，后者调用 `startHarness(setup)`：

```js
import { startHarness } from './harness.js';
startHarness(async ({ THREE, scene, mats, gear, view }) => {
  // mats：场景材质（Materials 实例）；gear：武器材质（未加第一人称补丁）
  // scene.add(...)
  view(30, 15, 1.2); // 偏航、俯仰（度）、距离（米）、目标点 xyz
});
```

控制台里 `__h.view(yaw, pitch, dist, tx, ty, tz)` 换视角，`__h.onFrame = (dt, t) => {}` 做动画。 标签页在后台时 rAF 不跑，用 `__h.frame(n, dt)` 手动推进再截图。

## 游戏页的调试接口

不带热更新的服务在 5184 端口（`.claude/launch.json` 的 `game-nohmr`），改完文件手动刷新。控制台里用 `__dbg`：

- `play()` 不要指针锁定直接开局，`god(true)` 无敌，`view(x, z, 偏航度, 俯仰度, y)` 传送并摆视角（偏航 0 朝北即 -Z，正值左转）。
- `frame(n, dt)` 同步跑 n 帧（更新加渲染），后台标签页里截图前先调它。`freeze(true)` 加 `step(秒)` 冻结后逐帧推进。
- 冻结时 `frame()` 只渲染不更新，相机也不跟：`view()` 之后先 `step(1/60)` 让相机跟到新机位，再 `frame(4)`，等 300 毫秒再截图。`step` 会让敌人也走一小步。隐藏第一人称武器用 `__dbg.camera.children[0].visible = false`。
- `walkTo(x, z, 秒)` 对准目标按住 W 自动走过去，返回 `{ reached, t, pos }`，验收门洞和楼梯用。
- `bench(n)` 连跑 n 帧，返回每帧毫秒数、draw call 和三角形数。
- `input.press(code)` / `input.release(code)` 模拟按键，`game`、`player`、`level`、`scene`、`camera`、`pipeline`、`mats`、`audio`、`hud` 直接可用。

## 触屏（手机、平板）

- 判断条件：`(pointer: coarse)` 且有触点（`engine/touch.js` 的 `isTouchDevice`）。地址带 `?touch=1` / `?touch=0` 可以强制开或关，桌面上验收触屏面板就用这个。
- 触屏下不做指针锁定：`Input.touch` 为真时 `active` 直接成立，`game.request()` 开打不再等锁。摇杆和按键往 `Input` 里写键码，划屏走 `input.look(dx, dy)`，玩法和武器代码不知道输入来自手指。
- 面板是 `engine/touch.js` 生成的 `.touch`（挂在 `.hud` 里，菜单打开时随 HUD 收起）。版式照《三角洲行动》手游：左下固定摇杆（盘常驻在 `hud.css` 的 `left/bottom`，手指落在 96px 内就用盘心当圆心，落得远才退成浮动摇杆）；右下拇指弧线是开火 96 / 瞄准 62 / 换弹 48 / 跳 58 / 蹲 48 / 滑铲 52 / 喷气 48 / 左右探头 46；换枪、烟、登机三个低频键缩到左边缘竖列（40px、半透明）；左上暂停，竖屏盖一层「请横屏」。
- 手机没有多余手指去点冲刺键：摇杆前推过 `SPRINT_PUSH`（0.86）时 `touch.js` 每帧把 `player.sprintAuto` 写成 true，`player.update` 里「`sprintAuto && f > 0` 就 wantSprint」，切换式和按住式两种冲刺模式都认。
- 滑铲是一个键：按下直接调 `player.trySlide()`（冲刺中按蹲的同一段逻辑），站着没速度时返回 false，退化成下蹲，按键不会看起来没反应。探头是按住的 `KeyQ` / `KeyE`，按住侧身、松开回正。
- 开火键按住后手指滑出键外照样转视角（`pointermove` 走指针捕获），倍率 `LOOK_FIRE` 比纯划屏低，泼水压枪时不会被自己的手指带飞。
- 竖屏遮罩由 JS 量视口宽高后打 `data-portrait`（`resize` / `orientationchange` 时重算），不走 CSS 的 `orientation` 媒体查询：手机内嵌浏览器在系统开了方向锁、或浏览器自己锁竖屏时不重排视口，媒体查询会一直停在 portrait。遮罩上的「自动横屏」先要全屏 + `screen.orientation.lock('landscape')`，转成横屏就自己撤掉遮罩；浏览器拒绝时按钮换成「浏览器不让转，竖屏继续」，再点一次就按竖屏玩。转出横屏一次后 `rotateSkipped` / `rotateTried` 复位，转回竖屏会重新提示。
- 触屏一律按省内存档起步（`main.js` 的 `lite`），画质可以在设置里往上调；`?full&touch=1` 看完整画面。
- 验收：`node tools/mobile_probe.mjs 844 390 land`（宽、高、截图前缀）。脚本按真实手指操作走完「行动地图 → 开打 → 摇杆 → 划屏 → 开火 → 换弹 → 跳 → 暂停 → 继续 → 练习场打靶」，量有没有越出视口的元素，截图落在 `shots/mobile/`。桌面端对照：`node tools/mobile_probe.mjs 1280 800 desk desk`。

## 线上版本（GitHub Pages）

- 推到 `main` 的提交由 `.github/workflows/pages.yml` 打包，发布到 `https://cyancity.github.io/yolo-mini-fps/`。打包入口只有 `index.html`，`dev/` 的预览页不上线。
- 站点在子路径下。base 由工作流用 `--base` 传进去，仓库里没有写死，本地 `npm run build`、`npm run preview` 仍在根路径。
- 改了资源加载、动态 `import()` 或 `index.html` 之后，按线上的子路径在本地核对一遍：`npm run build -- --base=/yolo-mini-fps/` 打包（Git Bash 里前面加 `MSYS_NO_PATHCONV=1`，否则这个路径会被改写成 Windows 路径），再起 `.claude/launch.json` 的 `game-pages`（端口 5185，等同 `npm run preview -- --base=/yolo-mini-fps/`），打开 `http://localhost:5185/yolo-mini-fps/?lite`。子路径下写成根路径的地址会直接 404。
- 核对项：控制台没有报错，网络里没有 404，`__dbg.mats.photo` 为 true（照片贴图加载到了），`__dbg.game.soldiers.debugInfo().body` 是 `rig`（骨骼模型打进了包，`standin` 说明退回了胶囊小人）。

## 发布与验收工具

发布到官网（`codebn.cn/zero/`）相关的脚本都在 `tools/` 与 `deploy/`，不动游戏代码：

| 命令 | 做什么 | 产物 |
|---|---|---|
| `npm run release:codebn` | 构建（`--base=/zero/`）+ 四项校验 + 打 tar.gz | `release/dock-zero-<日期>-zero.tar.gz` |
| `npm run release:desktop` | 构建 `base=/` 的一份 + 校验 + 打包 Windows 安装包与绿色版 | `release/desktop/DockZero-Setup-1.0.0.exe`、`DockZero-1.0.0-portable.exe` |
| `node tools/serve_dist.mjs --port=8399` | 把 `dist/` 按 `/zero/` 子路径挂起来（复现线上 nginx 挂法） | http://127.0.0.1:8399/zero/ |
| `node tools/ui_check.mjs http://127.0.0.1:8399/zero` | 门户 → 选行动 → 部署 → 游戏内浮层，全链路点一遍 | 控制台报告 |
| `node tools/perf_boot.mjs http://127.0.0.1:8399/zero/fps/` | 启动分段耗时、前 12 帧毫秒数、着色器程序数 | 控制台报告 |
| `node tools/desktop_check.mjs --exe=... --fresh` | 桌面版冷启动：全新 profile、GPU 后端、启动耗时 | 控制台报告 |
| `node tools/shots_release.mjs http://127.0.0.1:8399/zero` | 出发布用三张截图 | `shots/release-*.webp` |
| `node tools/inject_students_card.mjs --fetch` | 拉线上 `students.html`，幂等插入作品卡片 | `deploy/codebn-site/students.patched.html` |
| `node tools/check_students_card.mjs` | 用线上真实 CSS 渲染 patched 页，验卡片位置、轮播、链接 | `shots/students-card.png` |
| `node server/smoke.mjs` | 服务端与前端契约回归（157 项） | 逐项 PASS |

**两份构建产物，别搞混**（资源地址按 base 拼，base 错了就是一片 404）：

| 目录 | base | 谁在用 |
|---|---|---|
| `dist/` | `/zero/` | 官网 `codebn.cn/zero/` 的线上产物（`release:codebn` 打的 tar.gz 就是它） |
| `dist-local/` | `/` | 本地 `start-game.cmd` 起的服务，和 Windows 桌面安装包 |

裸的 `npm run build` 写的是 `dist/`，base 是 vite 默认的 `/`。
所以本地要跑的是 `dist-local/`：`release:desktop` 会顺手把它建出来，
`start-game.cmd` 找不到时会自己 `npm run build -- --base=/ --outDir=dist-local` 补上
（顺带把 `DIST_DIR=dist-local` 设上，`tools/ops_entry.mjs` 靠它放入口页）。

**cmd 里的两个坑**（`start-game.cmd` 都绕开了）：

- `set VAR=value && 别的命令` 会把 `&&` 前面那个空格算进值里（值变成 `value `，带尾随空格）。
  一律写成 `set "VAR=value"`。
- `timeout /t 1 /nobreak` 在 stdin 被重定向时会报错直接退出，等待循环一秒都不等。
  用 `ping -n 2 127.0.0.1 >nul` 代替。

**改完东西先跑本地的，再上服务器。** `tools/serve_dist.mjs` 存在的意义就是：
线上是 nginx 把 `/zero/` 指向一个目录，本地要复现同一套路径规则，
才能在交上去之前发现「资源指到站点根去了」这类问题。

`npm run release:codebn` 的四项校验（任意一项不过就不出包）：
入口页与游戏本体都在、产物里没有残留 `/src/` 源码引用、资源前缀按 base 改好、
HTML 里引用的本地文件都真实存在。

### 照片贴图转 WebP

照片级贴图在 `public/assets/tex/polyhaven` 下，**仓库里存的是 Poly Haven 的原始 JPG**，
上线用的是同目录下的 WebP（12 张 1k，7.45 MB → 2.33 MB）。

- 转码：`python tools/photo_webp.py`（目录写死在脚本里；默认 diff/arm q=90、nor_gl q=95）
- 只校验不写：`python tools/photo_webp.py --check`
- **ICC 配置文件必须保留**：`container_side` 的底色带 Poly Haven 自家的 `container_wall.icm`，
  丢了整体偏色，实测平均差 19/255。脚本会自动带上。
- 等价性对照：`node tools/photo_ab.mjs` 复制一份 dist 做 JPG 对照产物，
  同版本跑两遍当噪声基线，再做源图级像素比对。
- 产物里只有 WebP：`tools/ops_entry.mjs` 在 postbuild 阶段删掉所有 `.jpg`
  以及没用上的 `corrugated_iron_02`。

运行时（`src/gfx/photo_tex.js`）先请求 `.webp`，取不到再退回 `.jpg`；
下载进度回调喂给加载页，避免看着像卡住。整批超时 30 秒。

## 分区模块

堆场以外的区域各是一个模块：`src/world/zones/<名>.js` 导出 `build(ctx)`，`level.js` 建完堆场后依次调用，某个模块抛错只会少掉那一块。总平面、标高、门洞、哪道墙归谁建都在 `src/world/plan.js`。

`ctx` 里有：

- `batch`：`batch.add(material, geometry, matrix, { tile })`，同材质的几何体最后合并成一个网格，所以材质实例要共用。`tile` 是一张贴图覆盖的米数（混凝土 3，涂装金属 5.2，镀锌件 1.2），不传就保留几何体自带的 UV。
- `decals` 和 `atlas`：喷字、标牌。`atlas.add(w, h, draw)` 或 `atlas.cached(key, w, h, draw)` 返回 UV 矩形，配 `labels.js` 的 `decalQuad` 贴到墙上。
- `phys`：`addBox(cx, cy, cz, hx, hy, hz, yaw, surface)`、`addCyl(x, z, r, y0, y1, surface)`。返回值上设 `playerOnly = true` 就只挡人不挡子弹。没有斜面，上下楼全靠台阶。
- `mats`：共享材质（`concrete`、`galv`、`steelDark`、`rubber`、`glass`，室内版 `concreteIn`、`concreteInDark`、`woodIn`、`galvIn`、`steelIn`），`mats.paint(color, { wear, dirt, rough, wet, indoor })` 涂装金属，`mats.pbr(set, { color, rough, metal, wet, indoor })`，`mats.emissive(color, intensity)` 发光体。自己的贴图用 `mats.set(name, glsl, opts)`（配方写法见 `src/gfx/recipes_world.js`），自己的材质用 `mats.one(key, make)`，都按名字缓存。
- `rand`：带种子的随机数。`scene`：只给必须单独成网格的东西用。

墙、楼板、楼梯、坡道、栏杆用 `src/world/build.js`：`wallX`、`wallZ`（带门洞、窗洞、玻璃和门框）、`slab`（带楼梯口）、`stairs`、`ramp`、`railing`，一次调用同时出几何体和碰撞体。

`build` 返回 `{ lights, spawns, paint, update }`：

- `lights`：`[{ pos: [x, y, z], aim: [x, y, z], color, intensity, distance, angle, penumbra, fog }]`。都是不投影的聚光灯，每个分区的上限在 `plan.js` 的 `LIGHT_BUDGET`。不投影的灯会穿墙穿楼板，靠 `distance` 收住。`fog` 大于 0 的灯会在体积雾里出光柱。
- `spawns`：`[{ x, y, z }]`，敌人出生点（脚底位置）。
- `paint(ctx2d, toPx, ppm)`：往室外地面（y = 0 的湿沥青）上画标线和喷字，`toPx(x, z)` 把世界坐标换成画布像素。
- `update(dt, time, lights)`：每帧调用，`lights` 是这个分区的灯（顺序同上），只许改亮度做闪烁，不许增删。

地面材质名（脚步声和弹着点效果按它分）：`asphalt`、`concrete`、`metal`、`wood`、`carpet`、`gravel`、`glass`。

## 玩法模块的接口（2026-11-12 新增）

- 玩法：`game.mode` 是 `waves`（实战，一个区域一个区域地肃清，见「区域目标和驻守」）或 `range`（练习场，没有敌人、只有靶子、弹药不限）。菜单发 `hud.emit('start', mode)`，调试用 `__dbg.play('range')`。
- 设置：`src/game/settings.js` 的 `SETTING_DEFS` 和 `Settings`（`get / set / onChange`，存 localStorage）。界面用 `hud.bindSettings(settings)` 拿到它，调试用 `__dbg.settings`。
- HUD 新增（游戏都用可选链调用）：`hud.kill({ kind, headshot, points, dist })`、`hud.setAbility('dash' | 'smoke', ready01)`、`hud.setRange({ shots, hits, kills, headshots })`、`hud.setMode(mode)`。
- 喷气：V 或 `Mouse4`。`player.dashing / dash / dashF / dashS / dashX / dashZ / dashCool`，回调 `player.onDash`。0.32 秒、约 6.4 米，结束后 0.25 秒内下落只吃三成重力。画面效果在 `post_final.js`（`uDash`、`uDashDir`）。
- 下蹲和冲刺：`player.crouchLatch`（C 切换）、Ctrl 按住；`player.sprintMode`（`'toggle'` 或 `'hold'`，设置项 `sprintMode`）、`player.sprintLatch`、`player.cancelSprint()`（步枪开火和开镜时由 `weapons.js` 调用，两种模式都把这一帧的 `sprinting` 置 false）。
- 跳：`JUMP` 6.4（原地，脚底到 1.2 米）到 `JUMP_RUN` 7.05（冲刺或滑铲的速度，1.46 米）；跳跃键有 0.12 秒缓冲；落地后 0.25 秒内再跳，水平速度封顶在落地速度的九成。落地按这一帧起点的高度找台面，低帧率也不会穿楼板。
- 副手投掷：`weapons.throwOffhand(onRelease)`，武器实现 `offhandThrow()` 返回 `{ release, total }`（秒）或 `null`（左手腾不出来）；没实现的武器 0.1 秒后直接出手。G 键被拒时保留 1 秒重试。步枪的动作在 `rifle_act_throw.js`（轨迹写在相机坐标里）；持刀时 `knife_throw.js` 给同一套动作配一只平时在画面外的左手。
- 步枪的 `offhandThrow()`：正在收枪、已经在扔时返回 `null`；换弹到弹匣离枪前 0.1 秒以后返回 `null`（战术换弹 0.42 秒，空仓换弹 0.28 秒，按 `CUES` 的第一个节点算），更早则取消换弹再扔。扔的过程中 `rifle.throwing` 为真，不能开火和开镜，已开镜的会退回、扔完恢复。
- 检视：`~` 键，步枪 2.5 秒（`rifle.inspectT`，-1 = 没在检视；`startInspect()` / `stopInspect()`），开火、开镜、换弹、扔雷、切枪、冲刺、喷气都会打断（切换式冲刺中按 `~` 会先退出冲刺）；爪刀是 `MOVES.inspect`。
- 激光点：`rifle.laser`（`rifle_act_laser.js`），字段 `opacity`、`dist`（米）、`offLine`（枪口偏离归零线的角度，度），`hide()` 立刻关掉。腰射才画，开镜、收枪、喷气、左手离枪时淡掉；网格在 `fxScene`，名字 `rifle.laserDot`。
- 瞄具的布局都在 `rifle_optics.js`：`EYE_RELIEF`（开镜眼距，决定镜片在画面里多大）、`OPTIC`（两层增高架的高度、镜片和立柱的尺寸）。改完在 `dev/rifle.html` 里跑 `__measure()` 和 `__transit()` 看取景和枪托有没有入画。
- 切枪（`src/weapons/weapons.js`）：各武器实现 `unequip()`（返回从当前姿态收到底要多久）、`cancelUnequip(min)`（从收到一半的位置举回来，`min` 是至少要沉到的程度，0 到 1）、`equip({ instant })`（不播举枪动作）。`env.state.tuck` 是喷气时枪收在身前的程度。喷气途中切枪瞬间完成，并解除喷气后的收枪硬直。
- 摇枪：1、3、1 连按得再快（同一帧里按完也算），枪也至少沉下去全程的 11% 再回来（`weapons.js` 的 `WIGGLE_MIN`，`anim.js` 的 `dipKick` 给下沉补一个初速度）；这一小段下沉不挡开火。同一帧里的切枪键按 `input.seq`（本帧按下的键，按先后排）依次处理，`input.hit` 是集合，不分先后。左手的烟雾弹还没出手时按切枪键会先排队（`weapons.queued`），出手后再切。
- 命中标记：准星上只有四道斜线围成的空心 X，命中白色、击倒黄色，出现时从外面向中心收 `--hit-in`。尺寸在 `tokens.css` 的 `--hit-len`、`--hit-gap`、`--hit-w`。击倒时准星上没有别的框，分数在准星下方的加分条（`hud_kill.js`）。
- HUD 的备弹在练习场固定显示 ∞（`hud.js` 的 `setAmmo` 按 mode 决定，调用方传什么数都一样）；`hud.kill` 的 `bonus` 是爆头加分（含目标序号的倍率），不传时 HUD 按 `points` 反推。
- `tokens.css` 由页面用 `<link>` 在 `hud.css` 前面引入（`index.html`、`dev/hud.html`），`hud.css` 里不再 `@import`。罗盘、目标区域、得分和练习场统计共用一层暗底 `--hud-scrim`，朝天看时压在亮云上也读得清。
- 靶场：`src/enemies/targets.js` 的 `TargetRange`（`kind = 'target'`，`setActive / reset / update / raycast / hit / stats / onKill`）。
- 烟雾弹：G。`src/game/smoke.js` 的 `SmokeGrenades`（`ready`、`throw(camera, player)`、`update`、`clear`）。烟团登记在 `phys.smokes`（`{ x, y, z, r }`），`phys.blocked()` 的视线会被它挡住，子弹和人不受影响。
- 时段：`src/world/timeofday.js` 的 `TimeOfDay`（`names`、`set(name)`、`exposure`、`rain`、`ambient`），`level.setTime(name)`，调试用 `__dbg.tod`。
- 新音效名：`weaponSwitch`、`dash`、`smokeThrow`、`smokeBounce`、`smokeBurst`、`targetHit`、`targetDown`、`killHeadshot`。新特效：`fx.smokeCloud(point, { radius, life })`、`fx.dashJet(position, dirX, dirZ, grounded)`。
- 省内存档：5184 端口、后台标签页或地址带 `?lite` 启动时，贴图和阴影图边长减半、画质从「低」起步（不下雨、不画海面和倒影），`__dbg.lite` 为 true。地址带 `?full` 强制完整画面；`__dbg.game.setQuality('high')` 只恢复画质，贴图仍是减半的。
- 敌人调试：`game.soldiers.debugInfo()` 返回存活数、状态分布、开火人数、`updateMs` 和寻路网格统计；地址带 `?standin` 强制用胶囊小人，用来区分是 AI 还是模型的问题；`dev/soldiers.html` 是寻路网格俯视图，控制台有 `__nav.path / floor / rebuild`。
- 敌方识别色：无人机和武装人员共用一套橙色。无人机是橙色装甲板加机腹、侧甲、机臂下的灯条（`drone_model.js` 的 `HOSTILE`）；武装人员是橙色的前后插板、袖标、头盔（软帽）一圈识别带、胸前识别板，加上肩带、胸前、后背、上臂外侧的小灯条（配色在 `soldier_mesh.js` 的 `mark`、`markHard`、`plate`、`light`）。识别色带一点自发光打底，背光和夜里也认得出；`soldier_mat.js` 的 `soldierGlow` 是自发光总开关，尸体那套材质恒为 0。
- 无人机的受击体是压扁的椭球，比外形大 15%（`drones.js` 的 `HIT_SCALE`）。`DroneManager.warmup()` 和士兵的做法一样：启动时把池底的一架放到地下画几遍，第一波不再现编着色器。
- 敌人轮廓光：`soldier_mat.js` 导出 `soldierRim`（夜晚 4、下午 0.05、白天 0，由 `TimeOfDay.apply` 按预设的 `rim` 字段写入）。颜色取半球补光的天空色，菲涅尔六次方，用没叠法线贴图的法线。`createSoldierMaterials` 返回 `{ soft, hard, dead: { soft, hard } }`；`attachSoldierMesh` 的返回值有 `setDead(on)`，`SoldierRig.die()` 换尸体材质，`reset()` 换回，两套材质共用着色器程序。
- `SoldierManager.warmup()`：身体建好后自动调用，把 0 号身体放到地下画几遍预编着色器，第一波刷人不再现编。`soldier_ai.js` 的 `TWIST`（0.9 弧度）：瞄准方向和身体朝向差得比它多时全身跟转，开火判定也用它。`SOLDIER.crouchEye` 是 1.1。
- 后处理：最后一遍（`post_final.js`）也拿主场景深度 `tDepth`，`onWorld(uv)` 返回 1 是世界、0 是第一人称武器。喷气的模糊、速度线和加强色差只作用在世界像素上。最后一遍共 4 个采样器。
- 视图模型：喷气的位移、转角和侧移倾斜用 `knife_anim.js` 的 `follow` 做临界阻尼跟随。验收时逐帧看 `__dbg.game.weapons.vm.root.position` 的变化量，喷气第一帧不应明显大于后几帧。
- 物理：`phys.blocked(a, b)` 和 `phys.rayDist(o, d, max)` 不分配内存，每帧多次调用的视线判定用它们；`phys.raycast` 会新建命中点和法线。
- 步枪预览页 `dev/rifle.html`：`__ads(fov = 55)` 把相机放到开镜眼位，`__arms(on)` 挂上双手，`__reload(t, empty)` 把手和弹匣摆到换弹第 t 秒。

## 照片贴图

- `src/gfx/photo_tex.js` 在 `mats.build()` 里加载 `public/assets/tex/polyhaven` 的图并烘成游戏用的贴图，`__dbg.mats.photo` 为 true 表示用上了。地址带 `?nophoto` 跳过照片、全部用程序化贴图（前后对比用），可以和 `?full`、`?lite` 一起写。加载失败只 `console.warn` 一次（`[photo]` 开头）并退回程序化。
- 省内存档下照片在解码时缩到 512；`setQuality('high')` 不恢复贴图尺寸，要看 1024 的用 `?full`。
- `mats.tex.asphalt` 带 `tile`（一张图的米数，照片 2.5，程序化按 3）和 `normal`（法线强度），`ground.js` 按它铺。
- `mats.tex.concrete` 用上照片时带 `floor`：凡是 `mats.pbr(mats.tex.concrete, …)` 建的材质，朝上的面自动用地面那套图，其余面用墙面那套；UV 仍按 `tile: 3` 给。
- `mats.paint(color, { photo: false })`：不叠照片细节的涂装金属（默认叠）。细节图是 `mats.tex.paintDetail`。`texgen.free(texture)` 释放生成的贴图和它的渲染目标。
- 采样器现状（上限 16）：地面 13，混凝土 12，涂装金属 11。往这三种材质上加贴图前先数一遍。

## 性能测量

- `bench` 的毫秒数在多个 agent 共用机器时有三成上下的波动：比较改动要在同一个页面里 A、B 交替测，不拿两次启动的数直接比。
- 分遍的 GPU 耗时：后台标签页里用 `EXT_disjoint_timer_query_webgl2` 包住 `pipeline.render` 和 `renderer.shadowMap.render`，分别得到整帧和阴影遍的毫秒数。
- 已量过的占比（高画质，堆场中央）：阴影加合批约一成；地面倒影那一遍（`src/world/ground.js`）占 25% 到 30%，约 227 次 draw call、105 万三角形。
- 阴影调度（`src/world/shadow_sched.js`，开关 `__dbg.perf.shadow`）按时间刷新，不按帧：每盏投影灯的刷新率是 `10 × perFrame × 权重` 次每秒（`perFrame` 低 1、高 2、超高 3，单盏上限 60），一帧最多排 `perFrame` 张；只有投影范围里有东西在动（网格的世界矩阵、骨骼、实例矩阵变了，或者显隐变了）的灯才排进来，停下来之后再刷 0.3 秒，没有东西在动的灯每 1.5 秒轮一盏兜底。60 帧时和原来的每帧 `perFrame` 张基本一样，帧率越高省得越多：144 帧、第 5 波、高画质，每帧重画的阴影图从 2 张降到 0.7（下午）到 0.8（夜晚）张，超高从 3 张降到 0.85 到 1.18 张，没有敌人时约 0.005 张。关掉开关就是原来的做法。
- 地面倒影（`src/world/ground.js`，开关 `__dbg.perf.mirror`）两件事：用遮挡查询包住主相机画地面的那一次（地面 `renderOrder = 1` 排到最后画），连续 3 帧一个像素都没画出来就不画倒影（仓库和办公楼里四个朝向、堆场里抬头 30 度以上都是这样）；帧间隔短于 1/95 秒时倒影最多每 1/90 秒画一次（144 帧时是 72 次每秒），不画的那一帧沿用上一张，画的时候视野放大一成留出转动的余量，瞬移或转得太快就当帧重画。同步连推的工具（`__dbg.frame(n)`、`__perf.run`、`__trace.rates`）里查询结果回不来，过 4 帧就按看得见处理，所以「看不见就不画」只在一帧一帧隔开量的工具里才看得到。
- 体积雾（`src/engine/post_fog.js`，开关 `__dbg.perf.fog`）的步数跟着视线长度走：每步不短于 `FOG_STEP_LEN`（1 米），最少 8 步、最多 22 步，22 米以外和原来一样。13 个对比机位平均每像素 22 步降到 12.6 步。步长放到 1.5 米以上，灯头正下方那段光柱在关掉 TAA 时看得出横纹，所以定在 1 米。
- 性能探针 `dev/perf_probe.js`（游戏页里 `await import('/dev/perf_probe.js?v=' + Date.now())`，用 `?full` 开）：`__perf.stage(5)` 放一波敌人；`__perf.run({ w, h, quality, spot })` 不限帧连跑，返回每帧毫秒数（四个朝向的平均和最差）；`__perf.single(...)` 一帧一帧隔开量，分出 JS 自己的时间和 GPU 进程的时间；`__perf.census(...)` 各遍的 draw call、三角形和 JS 耗时，加场景里的对象、材质、程序数；`__perf.passes(...)` 各遍的 GPU 计时；`__perf.glCalls(...)` 一帧里各种 GL 调用的次数；`__perf.restore()` 回到窗口尺寸。内部分辨率直接设成 `w × h`，和面板多大无关。`spot` 是分区名（取该区第一个出生点）或 `[x, z, y]`。
- 同页面 A/B 不够用时（例如改的是内联 three.js 的着色器）：`node dev/hound_quality.js <url>` 量 `/ops/hound.html` 的告警计数、每次降档时间点和稳态帧率；`node dev/shadow_ab.js shot <url> <out.png>` 截固定机位（1280×720，等 `__ready` 再停 2.5 秒），`node dev/shadow_ab.js diff <a.png> <b.png> [y0] [y1]` 逐像素比。showcase 里有云和光晕在动，先连拍两张当噪声基线，只比下半屏（`300 720`）才看得出改动，做法见 README「入口页」一节。
- 计时查询 `TIME_ELAPSED` 量的是 GPU 进程里两条命令之间的墙上时间：这一遍如果卡在 CPU 提交上，量到的其实是 CPU 时间。判断瓶颈看 `single` 的 js 和 gpu 哪个大，再用 320×180 量一次分出与分辨率无关的部分。
- 2026-11-12 的基线（RTX 3070，2560×1440 输出，堆场中央，7 个武装人员加 3 架无人机，其他 agent 同时在用机器）：低 6.3 毫秒（内部 1587×893）、中 9.6（2048×1152）、高 11.6；高画质仓库里 11.9，办公楼和屋面量到 17 到 19（受干扰，偏大）。高画质一帧约 900 次 draw call、360 万三角形：主场景 256 次、倒影 232 次、阴影重画 402 次。逐项关掉：倒影约占 GPU 4 毫秒、JS 3 到 4 毫秒，阴影重画 GPU 约 2 毫秒，体积雾 1.5，AO 0.6；填充成本约每百万像素 1.6 毫秒，与分辨率无关的部分约 3.4 毫秒。
- 灯光着色器块的两处早退在 `src/gfx/light_loop.js`（模块加载时改 three 的全局着色器块，`materials.js` 引入）：照不到的灯不算 BRDF；照不到的灯不采阴影图（`getShadow` 里的 `texture()` 换成 `textureLod(..., 0.0)`，三目改成 `if`，否则 ANGLE 转出的 HLSL 会把分支摊平、每个像素对每张阴影图都采满 5 次）。画面不变（逐像素最大差 1）。第一处在 3840×2160 只画主通道时 GPU 时间少 12%；第二处的收益还没量。`__perf.lightSkip(false)` 换回 three 原来的两个着色器块做对比。
- 优化开关 `src/engine/perf_flags.js`（`__dbg.perf`）：`merge` 合批、`mirror` 倒影、`shadow` 阴影调度、`submit` 提交开销、`step` 帧率无关，默认全开。`shadow`、`mirror` 和后加的 `fog`（体积雾步数）已经落地，做法见上面三条；`merge`、`submit`、`step` 还没有代码读，落地以后也要受对应的开关控制。网址加 `?perfoff=merge,shadow` 关掉几项，`?perfoff=all` 全关；除 `merge` 外运行中改 `__dbg.perf.mirror = false` 立即生效，可以在同一个页面里 A、B 交替量。
- 定标表 `await __perf.table()`：中、高两档 × 五个机位（堆场中央、仓库、办公楼、楼顶、街道），2560×1440，放第 5 波敌人，四个朝向取平均，返回每行的 js、gpu 毫秒数、draw call 和按两者较大值算的帧率，大约 25 秒。`__perf.census()` 的 draw call 和三角形、`__perf.glCalls()` 的 GL 调用数不受机器负载影响，比较改动优先看它们。
- 逐像素对比 `dev/perf_snap.js`（装在 `__perf` 里）：`await __perf.snap('名字')` 在 13 个固定机位（`__perf.SNAP_POSES`，可以在运行中往里加）× 下午和夜晚各截一张存进 IndexedDB，刷新或换了代码以后 `await __perf.diff('名字')` 逐机位返回 `[最大差, 平均差, 差大于 2 的通道数]`。截图时游戏冻结、清空敌人、藏起武器和粒子层、关掉雨和 TAA、钉住云和闪烁灯的时间并重烤环境探针，内部分辨率 1280×720，连画三帧取最后一帧。同一份代码刷新前后大多数机位最大差是 0 或 1，但天空和远处发光体有几个机位每次都不一样（下午的 `office` 5、`roofN` 8，夜晚的 `yardS` 5、`dock` 6、`roof` 11）：比较改动前先拿同一份代码对一遍，把这几个机位当噪声底。量过性能（放过敌人、开过枪）的页面留着弹孔和尸体，截图前先刷新。`__perf.showDiff('night:yardN')` 把上一次 diff 的差值放大贴在画面上，`__perf.dropSnap('名字')` 删掉一套（每套约 96 兆）。截完页面停在冻结状态，要继续量性能就刷新页面。
- 着色开销拆解 `dev/perf_ablate.js`（`const a = await import('/dev/perf_ablate.js?v=' + Date.now())`）：`a.set({ spots: 5 })` 让聚光灯循环只算前 5 盏（带阴影的那 5 盏），`a.set({ noShadow: true })` 不采阴影图，`a.set()` 还原；每次都要重新编译全部受光着色器（十几秒），量完刷新页面。2026-11-12 在 3840×2160、关掉倒影、阴影重画、雾和 AO 时量到（堆场、办公楼、仓库四个机位，其他 agent 同时占着机器，波动一成）：整帧 9 到 11 毫秒，其中 23 盏不带阴影的聚光灯约 2.3 毫秒，5 盏带阴影的聚光灯约 0.8 毫秒，采阴影图约 1 到 1.5 毫秒，剩下 5.7 到 6.2 毫秒是不算聚光灯的着色加后处理。换算到 2560×1440 灯光合计约 2 毫秒。
- 验证阴影没有丢、没有漏光：`__dbg.freeze(true)`，藏起靶子，`Lighting.refreshAllShadows()` 后 `frame(1)`，用 `renderer.properties.get(light.shadow.map.depthTexture).__webglTexture` 拿到深度纹理；临时把 `TEXTURE_COMPARE_MODE` 设成 `NONE`，用全屏三角形读出来，读完恢复成 `COMPARE_REF_TO_TEXTURE` 并调用 `renderer.resetState()`。同一份代码重复读两次差异为 0，改动前后逐字节比。
- 逐帧跟踪 `dev/perf_trace.js`（`await import('/dev/perf_trace.js?v=' + Date.now())`，装在 `__trace` 里，用 `?full` 开）：`hold(true)` 停掉页面自己的循环；`setRes(画质, w, h)` 定内部分辨率；`await run({ frames, dt, each })` 一帧一帧隔开推进，每帧记 js、gpu（计时查询）、各段的独占时间（player、weapons、soldiers、drones、fx、hud、spawn、pf.flood、mirror、shadow、main、post、matrixWorld）、着色器编译和贴图上传的次数、堆的增量；`stats(recs)` 出 p50、p95、最大值和最慢的几帧各段的时间。现成的场景：`combat()` 交火、`spawns()` 连刷几波只看刷出来的那一帧、`dash({ variant })` 喷气前中后三段（`noJet` 去掉粒子、`noBlur` 去掉模糊）、`ab(set, { rounds, frames })` 同一个页面 A、B 交替、`rates({ seconds, dt })` 每盏灯的阴影每秒重画几次和倒影每秒画几次（只数次数，不受机器负载影响）。
- 2026-11-12 的诊断（RTX 3070，其他 agent 同时占着机器，毫秒数有三成波动）。2560×1440、堆场中央、7 个武装人员加 3 架无人机，一帧一帧隔开量的中位数：中 js 8.6、gpu 7.0，高 js 9.9、gpu 8.8，超高（同样的输出像素）js 9.6、gpu 8.5；320×180 时 gpu 约 2、js 约 4.4，所以 1440p 的瓶颈是像素填充。主线程里玩法更新只有 0.46 毫秒（敌人 0.27、武器 0.13、玩家 0.11、HUD 0.06），其余 5.7 毫秒是提交渲染命令（主场景 3.2 到 4.3、倒影 2.1 到 2.6、阴影 0.8 到 0.9、矩阵 0.45），一帧 7780 次 GL 调用，其中 uniform 4974 次。卡顿帧：刷一波的那一帧多 4 到 8 毫秒（`soldiers_spawn.js` 的 `pf.flood` 2.7 到 4.3），每局第一波 29.6 毫秒（flood 8.4、建人 2.9、18 次 `bufferData`、2 次 `texStorage2D`）；交火中没有新编译的着色器，没有超过 2 兆的回收。喷气前、中、后三段的帧时间差不到 0.6 毫秒，没有尖峰。
- 同一轮改完以后（阴影调度、倒影、体积雾三项全开，高画质、堆场中央、第 5 波、144 帧）：draw call 880 降到 495，三角形 361 万降到 192 万，GL 调用 8152 降到 5248；超高 1067 降到 528、460 万降到 209 万；60 帧时高画质 869 降到 817。2560×1440 的 gpu 中位数，阴影加倒影两项同页面连推 10.6 降到 9.6，体积雾一项交替量 8.6 降到 7.6。剩下的填充成本（同页面逐项关掉）：体积雾约 1.4（改前 2.5），倒影 0.6，AO 0.35，粒子层 0.3；渲染比例降到 0.8 能再省 2.5。
- 超高不再按系统缩放放大出图（`game.js` 的 `QUALITY.ultra.maxPixelRatio` 2 改 1）：4K 屏开 150% 缩放时原来渲染 3840×2160，是高档的 2.25 倍像素。同一页面交替量（视口 2560×1440，每帧后 `readPixels` 等 GPU 画完，机器上有别的负载）：高 2560×1440 中位数 16.8 毫秒，超高 4032×2268 中位数 33.8 毫秒。想要更锐的画面再单独加渲染分辨率选项，不绑在画质档上。
- 喷气的画面效果（`player.dash`，视野、模糊、速度线、枪的位移都乘它）在 `src/game/player.js`：前三分之二全开，之后按 `DASH_EASE × (1 - u²)` 随减速收，结束时剩 0.3，结束后按 `DASH_FADE`（16 每秒）收完，视野往回收时按 `DASH_FOV_BACK`（30 每秒）跟；`dashF`、`dashS` 每帧按当前偏航重算，模糊方向跟着视角转。结束后 100 毫秒视野只多 1.6 度（原来 9.7 度），模糊 0.06（原来 0.5）。位移和速度曲线没动。

### 2026-11-28：ANGLE 后端是启动慢的主要瓶颈

- 同一份代码、同一张 GTX 1060，只换 `--use-angle`：D3D11 整局 40–46 秒（`boot:compile` 24.4–29.7 秒），Vulkan 5.7–8.2 秒（`boot:compile` 0.68–1.53 秒）。`compileStat` 里 `pollMs` 只有 0.18–0.37 秒，说明慢在驱动**链接**本身而不是主线程轮询：`readyHist` 在 D3D11 上一路铺到 29 秒，就是一个一个串行编完。
- 判定写在 `src/engine/gpu.js`（`api` / `serialCompile`），`main.js` 在 D3D11 上浮一句提示，让玩家用 `start-game.cmd` 换 Vulkan。核显提示（`gpu.weak`）和这条互斥。
- 画质没变：`tools/play_bench.mjs` 两个后端各截一张同机位图，`tools/img_diff.mjs` 逐像素比。跨后端平均通道差 4.48、同后端两次 3.77，差异都来自雨滴和敌人所处动作阶段（`pctOver32` 1.64% 对 1.04%），不是后端。着色器、贴图、后处理走的是同一套源码。
- 量法：`PERF_GPU=d3d11|vulkan PERF_OUT=.run/perf-x.json node tools/perf_boot.mjs`；进局帧率与截图用 `node tools/play_bench.mjs <url> d3d11|vulkan <名字>`；逐像素比用 `node tools/img_diff.mjs <http 地址 a> <http 地址 b>`（先切到同源页面，图片画进 canvas 才不会被跨源污染）。
- 这台机器上 Chrome 开着自己的标签页时会抢 GPU，两次测量差得很开（Vulkan 5.7 秒和 24.7 秒各测到过）。比较优劣要在同一轮连跑，别拿不同时间的绝对值直接比。
- 2026-11-28 补测 1920×1080（`BENCH_W=1920 BENCH_H=1080 node tools/play_bench.mjs <url> auto|vulkan <名字>`，加 `BENCH_QUALITY=low|medium|high` 切档）：Chrome 默认（Intel UHD 630，D3D11）高画质 191–234 毫秒（5.2 帧）、低画质 76–100 毫秒（13 帧）；`--force_high_performance_gpu --use-angle=vulkan`（GTX 1060）高画质 21.6–25 毫秒（41–46 帧）、中画质 15.9–17.1 毫秒（58–63 帧）。核显这边不是「降档能救」的量级，只能换独显。
- 因为 Chrome 默认挑核显，游戏里加了两处提示：顶栏的 `.meta-gpu` 徽标（`弱` 时标黄，title 给完整 renderer 和启动办法）、行动地图上方 `.meta-warn` 警示条；同时 `MetaUI` 接了 `settings`，行动地图的 `.meta-quality` 里可以直接切低/中/高/超高（和设置页同一项，会持久化）。
- 2026-11-28 修「卡在 95%」：后处理链（`pipeline.mat` 的 9 个全屏材质）和特效场景都不在主 `Scene` 里，`compileScene` 编不到，第一帧会现编——Vulkan 实测 431 毫秒、D3D11 673 毫秒，主线程卡着，浏览器来不及画出新进度，看起来就停在 95%。`src/engine/precompile.js` 加了 `compileMaterials`，`main.js` 先把后处理材质挂到临时场景建程序、把 `fxScene` 一起编，再一起轮询；第一帧降到 207 毫秒（Vulkan）。收尾顺序也改了：98%「准备画面…」→ 真正画一帧（`afterPaint`）→ 100%「进入行动地图…」→ 才 `meta.open()`。`__dbg.frameTimes` 记前 12 帧渲染耗时，`perf_boot` 会带出来。
- 界面验收脚本 `node tools/ui_check.mjs <站点根>`：走一遍「门户 → 选玩法 → 选行动 → 部署链接 → 游戏内浮层选中同一场行动」，输出卡片状态、解锁逻辑和截图到 `shots/ui-*.png`。

## 手感（2026-11-12 打磨）

- 冲刺和开火：`player.sprintBlock` 由 `weapons.js` 每帧写，步枪开火（含缓冲）、开镜、检视期间为真，这时不许冲刺；按住式松开后 Shift 还按着就接着跑，检视中新按下 Shift 由冲刺打断检视。冲刺姿态 `run.weight` 降到 `RUN_READY`（0.2）以下才出膛，60Hz 下第 6 帧出第一发。
- 射速不跟帧率走：`cooldown` 不截断，一帧里欠的发数照补，卡顿那一帧最多补 `CATCH_UP`（3）发；30 到 240Hz 都是 720 RPM。
- 输入缓冲（`rifle.buf`）：动作锁定（掏枪、扔雷、喷气收枪、冲刺收枪）期间按的 R、B 留 `BUF_KEY`（0.75 秒，比掏枪全程略长），左键留 `BUF`（0.2 秒）；爪刀右键重击 `knife.heavyBuf` 留 0.2 秒。只在 `input.active` 时记，阵亡、切枪、reset 时清。
- 开镜：`rifle.runK`（二阶跟随 `1 - smoothstep(ads)`，ω 30）乘在冲刺姿态的混合、晃动和肩膀转动上，冲刺中开镜不甩枪；滑铲姿态仍乘 hip。
- 后坐力：开火走 `env.fireKick`（`weapons.shotKick`，`Spring(2, 300, 60)` 过阻尼，第 2 帧到顶）和 `vm.firePunch`；刀、受击、拍匣仍走 `kickView` 和 `punch`。横向是按发数取值的值噪声 `rifle.sideDrift(n)`，每串第一发重抽。开镜时枪口上抬的冲量乘 `1 - 0.8·ads`。
- 空仓换弹是单独的时间线（`rifle.js` 的 `CUES`、`rifle_reload.js`）：0.38 秒旧弹匣脱落并交给世界道具，1.12 入匣，1.70 放枪机，2.5 结束；战术换弹 0.52、1.40、2.1 不变。`rifle.magGone` 为真表示旧匣已掉、新匣未入（被切枪打断时保持），这时第一人称弹匣藏起来，下次换弹不再掉第二个。
- 掉落弹匣：`fx.mags`（`src/fx/mags.js` 的 `MagDrops`，池子 4 个，用 `mats.rubber`，不新编着色器），外形来自 `rifle_magdrop.js` 的 `magShape`（匣体加底板）。交接时按 `tan(vmFov/2) / tan(fov/2)` 换算深度，屏幕上的位置和大小与第一人称一致。
- 落地：`player.land`（下沉）和 `player.landP`（低头）都是二阶，ω 是 `LAND_W`（15），最低点在落地后约 67 毫秒；低头只在落地速度超过 8 m/s 时出现，开镜乘 0.2。`stepSmooth` 只记真的上下台阶，站立眼高不随帧率变。
- 滚转：`player.roll = rollS.x + rollD.x`，侧移那项 ω 10，喷气侧倾 `ROLL_DASH_W`（17）、系数 0.06。
- 回血：脱战 `REGEN_DELAY`（4 秒）后每秒回 `REGEN_RATE`（25）。
- 命中钩子：`weapons.onHit({ kind, part, killed, headshot })`，子弹和刀每次命中调用一次，`kind` 是 `soldier`、`drone`、`target`。`onShot` 按每帧少掉的子弹数逐发调用。
- 量手感的方法：60Hz 推进用 `game.update(1/60, true)` 加 `input.endFrame()`，`__dbg.step` 是 120Hz 子步；比较后坐力时把 `Math.random` 换成带种子的 LCG，多个种子取平均。

## HUD 与设置（2026-11-12 打磨）

- 设置项新增 `fov`（60 到 95，默认 72，写 `player.baseFov`）、`quality`、`motion`（`full` 或 `reduced`；玩家没亲手改过时跟系统的 prefers-reduced-motion，不写进存档，见 `settings.js` 的 `FOLLOW_SYSTEM`）、`volume`（接 `audio.setMaster`）。只应用不存档用 `game.applySetting(key, value)`。5184 端口的存档是各 agent 共用的，验收前先看一眼 `__dbg.settings.values`。
- 减弱动效：`player.motion` 为 0.3，乘在冲刺、滑铲、喷气的视野拉伸和喷气滚转上；`game.reducedMotion` 为真时 `uDash` 恒为 0，低血红晕不脉动；HUD 的 CSS 挂在 `.hud[data-motion="reduced"]`。
- 开局淡入：`game.newRun` 把 `uFade` 置 0，`FADE_IN`（0.35 秒）内升到 1；阵亡后 1.6 秒内压暗。刚 `play()` 就冻结会截到黑屏，先推进 60 帧。
- 受击方向：`player.onDamage(angle, amount, from)` 交给 `hud.damage(angle, fromX, fromZ)`，`hud.updateArcs(px, pz, yaw)` 每帧让弧跟着来源转；`hud.resetRun` 清掉上一局的弧。
- 战绩：`game.stats()` 返回 `{ mode, wave, zones, kills, score, shots, hits, headshots, time, death }`（`src/game/run_stats.js`；`wave` 是目标序号，`zones` 是肃清的区域数，结算页显示后者），命中只算步枪；暂停菜单、阵亡结算和练习场右上角同一口径（`targets.stats` 是靶子自己的计数，刀砍也算）。
- 目标和罗盘：`hud.setObjective(name, remaining)` 写目标区域的中文名和剩余敌人数，`name` 为空时收起；`hud.setCompassGoal(deg)` 在罗盘上用品牌色菱形标目标区域的方位，传 `null` 收起（玩家已经在区域里）；`hud.setCompassMarks(degs)` 用橙色三角画最后几个敌人的方位。三种标记在视野外都钉在 17% 和 83%。`hud.kill` 带 `time`（游戏时间），连杀窗口按它算。右上的击杀信息栏（`hud.feed`）已删。
- 暂停菜单：左边本局战绩，右边设置；实战里第一个目标出现以后，「重新开始」和切玩法要点第二次确认。
- 字阶、透明度都在 `tokens.css`（caption 0.875、label 1、body 1.125 个单位）。`dev/hud.html` 有「目标」一组按钮。
- 看细节：预览面板窄，1440 的视口会被缩小，给画布或 `document.body` 设 `transform: scale(N)` 加 `transform-origin` 放大。后台标签页里 CSS 动画不按游戏时间走，要看某一刻就把那个元素的 `animation-play-state` 设成 `paused`，或者读 `getComputedStyle`。

## 掩体（2026-11-12 打磨）

- 堆场补的掩体都在 `src/world/yard_cover.js` 的 `buildYardCover(ctx)`，`level.js` 在摆件之后调用，用自己的随机数 `mulberry32(4471)`；街上的送货车和货堆在 `street_layout.js` 的 `roadside()`（`mulberry32(7411)`）。增减这两处不会让别处摆件和远景的随机结果跟着变。
- 高度约定：矮掩体顶高 1.07 到 1.1 米（蹲姿眼高 1.02，原地能跳上去），高掩体 1.8 米以上，1.15 到 1.35 米之间不用。`palletStack({ n: 5, load: 0.22 })` 是 5 层托盘压一托薄货（顶高 1.084）；7 层托盘只有 1.008 米，蹲着露头，不当掩体用。
- 防攀爬：矮件挨着 1.8 米左右的高件会变成台阶。`props.js` 的 `noPerch(ctx, { x, z, yaw, hw, hd, top })` 在高件顶上罩一块只挡玩家的空气盒（到 5 米），站立判定不把它当地面，射线和敌人寻路忽略它。南围栏只挡玩家的碰撞体高 4 米（网栏外观 2.5 米）。
- 省三角形的简版：`palletStack / crate / tarpCargo / addContainer` 都有 `lean: true`，默认不开。
- 量法 `dev/cover_measure.js`（游戏页里 `await import('/dev/cover_measure.js?v=' + Date.now())`，先 `__dbg.play('waves')`）：`__cover.run({ save: 'base' })`、`__cover.run({ cmp: 'base' })` 给出到最近掩体的距离、暴露度、各区最长视线和最差 15 处；`__cover.heat(ppm, only)` 叠俯视热力图；`__cover.paths()` 是各敌人出生点到玩家出生点的步行米数。当前数（矮掩体判定线 1.05 米）：地面到最近掩体 90 分位 2.9 米、最大 5.8 米，暴露最高一成的平均暴露度 0.35，出生点 1.9 米内有高掩体。
- 摆掩体后的核对清单：练习场靶子视线 `auditLayout` 为 0；新碰撞体之间的缝要么小于 0.3 米、要么不小于 1.3 米；敌人出生点 1.5 米内不放东西；`__cover.paths()` 的步行距离变化不超过 15%；`dev/jump_test.js` 的 `__scanRun` 对每件矮件 16 个方向试跳，落脚不高于 1.1 米、不出围栏；堆场中央 (0, 2) 朝北、朝西的三角形增加不超过 3%。
- 已知：玩家出生点一带仍是全图暴露度最高的地方（练习场 14 个靶子的视线扇面里不能放高东西）。出生点的选法（驻守用 `soldiers_guard.js`，`spawnWave` 用 `soldiers_spawn.js`）都不用玩家 12 米内和看得见的点，开局不会贴脸刷人。

## 音效接线（2026-11-12 打磨）

- 游戏和音频之间的接线都在 `src/game/game_audio.js`：`wireAudio(game)` 挂玩家动作的拟音（`player.onStep / onJump / onLand / onSlide / onCrouch / onLean / onSlideEnd / onRegen`）、弹壳落地（`fx.onShellBounce`，材质用 `surfaceAt(phys, p)` 查）、界面声和灯具嗡声；`updateAudio(game, dt, low)` 每帧管心跳、低血闷音和室内程度。
- 界面声：`src/ui/hud_sound.js` 的 `bindUiSounds(hud, keyGuardMs)` 在 HUD 层上做事件委托，发 `uiHover`、`uiClick`。开始菜单时音频上下文还没建，`wireAudio` 在捕获阶段的 `pointerdown`、`keydown` 里先解锁，紧接着的那下点击才响得出来。
- 暂停：`audio.setWorldPaused(on)` 只停世界声，界面声照响；切到别的标签页是整个上下文挂起，两者互不影响。
- 室内程度 `game.indoor`（0 到 1）和 `game.indoorKind`（`hall` 或 `room`）每 0.2 秒按头顶净空和所在分区算一次：仓库里算大厅（长混响），办公楼里净空小于 6 米算全室内，月台雨棚、街边雨篷这类头顶有东西的室外是 0.6（雨声只闷一半）。
- 换弹的拟音跟 `rifle.js` 的 `CUES` 走，`rifle_reload.js` 的关键帧改了要一起改；`MAG_DROP_T` 对着空仓换弹的 `magOut`。
- 喷气的音色（`sounds_kit.js` 的 `dash`）是一声爆发：3 毫秒到顶，前 80 毫秒占九成以上能量；开头两侧喷口一口亮的气，随后噪声过三个共振峰（`DASH_FORMANTS`，中心从 u 滑到 a），再叠一声 460 到 300 赫兹往下掉的空腔共振。要更亮就加大共振峰那一路，要更闷就加大空腔那两行。
- 量一个音：`dev/audio.html` 里 `await __audio.measureSound('dash')`（峰值、最响 50 毫秒、A 计权、时长、频谱重心），`__audio.decay(buf, 0.45)` 看衰减；`__audio.renderOffline((a) => a.play(name), { seconds, raw: true })` 拿到波形自己分窗看频谱。改了音色以后「最响 50 毫秒」要和改前接近，不然去调 `table.js` 里的 `gain`。
- 没接的：`boltRack` 没有地方用；移动靶没有电机声；被顶住起不来的强制下蹲没有装具声。

## 室内灯光（2026-11-12 打磨）

- `withIndoor(mat, k)`（`src/gfx/materials.js`）按世界坐标起作用：片元落在房间盒里时，天光（半球补光和环境贴图）只剩门窗洞附近那些，另加这个房间自己的环境照度；房间盒外和没打补丁时一样，所以室内外都会摆的材质也能用。`k` 是环境贴图的保留比例（场景材质 0.3，第一人称武器 1）。
- 数据：房间盒 `ROOMS`、通天的门洞 `SKY_DOORS`、房间之间的门 `ROOM_DOORS` 都在 `src/world/plan.js`；`src/world/indoor.js` 的 `IndoorLight` 把它们和办公楼的窗、灯板密度表填进 `src/gfx/indoor_light.js` 的 uniform，每帧按各房间里灯的亮度更新房间照度。全是 uniform，不占纹理单元。
- 前后对比：`__dbg.level.lighting.indoor` 是 `IndoorLight` 实例；控制台里 `(await import('/src/gfx/indoor_light.js')).indoorUniforms.uIndoorOn.value = 0` 关掉补丁，设回 1 打开。
- 第一人称武器和手（`Materials.gear` 里受光的材质）也打了这个补丁：进屋以后跟着房间的照度走，不再吃满天光。镜片、发光件、贴花不打。敌人不打，在屋里仍然吃全量半球光，为的是看得清。
- 传送验收时注意标高：仓库和办公楼一层的地面在 y 1.1，用 `__dbg.level.spawns` 里对应分区的点最稳。
- 没做的：仓库里几种室内外共用的材质（车辆、货物、卷帘门内侧）还是室外版，在屋里偏亮。

## 室外远景和屋面（2026-11-12 打磨）

- `geo.js` 的 `extrude(pts, depth, bevel, holes, { inset })`：默认倒角会把侧壁往外推 `bevel`；按轮廓尺寸贴附件的车壳（面包车）传 `inset: true`，侧壁正好落在轮廓上。叉车还没开。
- 最靠围栏的两排远景箱堆用 `yard.js` 的 `backdropBox`（波纹侧板、角柱、上下梁、箱门和锁杆），后排还是平盒子。远景新加的件只用本来就铺得很开的材质：往一个只在局部用的材质上加远处的几何体，会把它合批后的包围球撑大，多出 draw call。
- 仓库屋面的补丁按世界坐标摆，清单在 `rooftop_shell.js` 的 `PATCHES`。卷材贴图 `MEMBRANE` 的幅面是 4 米，里面不要加低频或成格子的图案，会按 4 米周期重复。
- 核对碰撞体没变：两次加载各对 `phys.boxes` 的 `cx/cy/cz/hx/hy/hz`（`q` 字段会随查询变化，不算）加 `phys.cyls` 的数值字段算哈希，比较是否一致。

## 雨夜（2026-11-12 打磨）

- 夜空：`Sky` 有 `rain`、`rainShown()`、`onRainChange`、`setRain(amount)`、`syncRain()`。着色器里的 `uRain` 等于雨量乘这一档画质有没有雨（`rainShown` 由 `TimeOfDay` 接成 `level.ground.enabled`）。下雨时云盖满天，星星、月亮和余晖收掉，云底映城市光：近地平线偏橙，天顶偏冷灰（让无人机的橙色识别色仰视时还跳得出来）。省内存档和低画质下 `uRain` 为 0，夜空是晴的。
- 看得见的雨量一变（切时段、切画质），`sky.update` 调 `onRainChange`（即 `tod.bake()`）重烤环境贴图，一次约 50 毫秒。`Sky.bakeProbe` 拍探针前先 `syncRain()`，启动时不会多烤一遍；省内存档在 `main.js` 拍探针前先把 `ground.enabled` 关掉，原因相同。
- 地面：`ground.setWet(wetness, puddle, rain, rainPuddle)`，`ground.wet` 存这四个值，`syncWet()` 每帧按 `enabled` 算出 `uWetRain`（看得见的雨）和 `uPuddle = puddle + rainPuddle × uWetRain`。夜晚的参数是 `timeofday_presets.js` 的 `NIGHT_GROUND`。
- 湿路面上的灯带：地面着色器用 `inject` 展开了 three 的 `lights_physical_pars_fragment`，把 `RE_Direct_Physical` 里的 `BRDF_GGX` 换成 `groundGGX`。`uWetRain` 大于 0 时直射高光沿视线方向拉长（`aT = alpha·(1 + 2·uWetRain)`），平面倒影的竖向拉伸也加长。升级 three 后控制台出现 `[shader]` 找不到锚点，先查这里。地面的采样器还是 13 个。
- 量法 `dev/rain_measure.js`：`__rm.setup('night')` 进练习场并切时段，`__rm.shot(x, z, yaw, pitch, y)` 返回整帧均值、画面下部 40% 的均值和最亮的几列，`__rm.col(px)` 是某一列从中线往下的亮度，`__rm.sky()` 是天空平均色；`__ab(true)` 在同一页面退回不下雨的样子，`__ab(false)` 换回来。
- 没看过的：前台连续运行加镜头移动时，倒影竖条在 TAA 下会不会闪；中画质没有单独截图。

## 轮次和排行榜（2026-11-13）

- 轮次在 `src/game/rounds.js`：`game.rounds.n` 是当前第几轮，`game.rounds.done` 是这一局打完的各轮成绩，`game.rounds.live(time, run, kills)` 是当前这一轮到现在的成绩（`{ round, time, penalty, shots, hits, headshots, kills, damage }`，`time` 已含罚时）。`game.js` 的 `objectives()` 在清完街道（`routeI` 走满一圈）时调 `roundDone()`：成绩定格、横幅「第 N 轮完成」、上报，下一轮从这一刻起算。打空罚时的起始轮次和秒数是 `MISS_FROM`、`MISS_PENALTY`。
- 排行榜客户端在 `src/game/board.js`（`game.board`）：开局 `begin()` 领凭据，`report(r, tod)` 把一轮成绩放进 `pending`（存在 localStorage 的 `dockzero.board.pending.v1`），有名字就 `flush()` 报上去，`top(round, sort)` 拉榜单。`state` 是 `idle`、`sending`、`offline`、`rejected`，`last` 是最近报上去的一轮和名次。名字是设置项 `name`（`settings.js` 的 `cleanName` 和服务端同一套规整规则）。
- 服务地址：页面开在 localhost 上时报给 `http://localhost:8823`（本机起 `node server/board.js`），正式站点（`cyancity.github.io`）报给正式地址，别的域名默认不连，打包时用 `VITE_BOARD_URL` 指定。本机没起服务时菜单里显示「排行榜连不上」，不影响玩。
- 不上榜的局：开过 `__dbg.god()` 或用 `__dbg.play()` 注入输入的（`game.cheated`）。页面开在 localhost 上时照样报，方便脚本验收。
- 界面在 `src/ui/hud_board.js`：`BoardView` 是菜单里的榜单（阵亡页直接带，开始和暂停页点「排行榜」把正文换成它，`.hud` 上挂 `data-board`），`RoundClock` 是右上角的轮次计时（`hud.setRound(r)`）。榜单显示前 10 名，自己不在里面时补在最后一行。
- 脚本走一轮：`__dbg.play('waves')` 后每个目标等敌人刷出来，`game.soldiers.kill(s, null, 'torso')`、`game.drones.kill(d)` 清掉，`__dbg.frame(45, 1/30)` 推进；清完第 5 个目标看 `game.rounds.done` 和 `game.board.pending`、`game.board.last`。

## 区域目标和驻守（2026-11-12）

- 流程在 `game.js` 的 `objectives()`：一局沿 `plan.js` 的 `ROUTE`（堆场、仓库、办公楼、楼顶、街道，卸货场并在街道里）一圈圈推进。开局 1.5 秒出第一个目标，清完（`drones.aliveCount + soldiers.aliveCount === 0`）补弹药，4 秒后出下一个。
- 游戏对象上的字段：`game.wave` 是目标序号，也是敌人的 level（下面各节说的「第 N 波」现在就是第 N 个目标）；`game.zone` 是当前目标的区域名；`game.cleared` 是肃清的区域数；`game.routeI` 是路线上走到第几格；`game.waveActive` 是当前目标还没清完；`game.nextWaveAt` 是下一个目标出现的时刻，设成 `Infinity` 就不再自动出目标（量法脚本都这么做）。
- 每个目标开始时：`soldiers.spawnGarrison(zone, count, level, player)` 刷驻守的人，返回刷了几个（0 表示这个区域没有出生点，流程跳到路线上的下一个）；`drones.spawnFor?.(level, zone)` 出无人机。人数是 `min(6, 3 + floor((序号 - 1) / 2))`，再按区域的出生点数量封顶。
- 驻守（`src/enemies/soldiers_guard.js`）：只用 `level.spawns` 里 `zone` 相同的点，玩家看得见（头和胸口两条视线，不管朝向）或者离玩家不到 `guardNear` 12 米的不用；一个都不满足时取最远的那个；合格的点不够就共用，后来的在旁边错开一格。记录上的 `s.zone` 是所守的区域（`spawnWave` 进场的人是空串），`s.station` 是岗位。上一次刷在哪记在 `soldiers.spawnLog`（`{ x, y, z, zone, dist, ok }`）。
- 站岗时每 3 到 7 秒在岗位周围 `guardRoam` 4 米内挪一处（要还在自己的区域里、从脚下直着走得到），或者原地换个方向看。只对 `guardHear` 20 米内的枪声有反应，只去看自己这一队的尸体。看见玩家、挨打、听见枪声以后走原来的交战逻辑，可以追出区域；丢了玩家转入搜索，`guardSearch` 15 秒还没找到就走回岗位（从丢失视线算起约 26 到 35 秒）。
- 区域的判定：`objectiveAt(x, y, z)`（脚底坐标）返回五个区域名之一，脚底高过 7.5 米又在屋面板范围里算 `rooftop`，其余按 `zoneAt`。`objectiveToward(zone, x, z)` 是罗盘上往哪个点标：区域范围里离玩家最近的一点，楼顶标最近的上楼口（办公楼楼梯间、卸货场的消防梯）。`ZONE_NAME` 是中文名。
- 伤害：武装人员血量固定 `TUNE.soldierHp` 100，不随 level 涨。步枪打武装人员一发 36（`rifle.js` 的 `DAMAGE_SOLDIER`），部位倍率头 4、躯干 1、四肢 0.7：躯干 3 发、四肢 4 发、爆头 1 发。靶子和无人机仍按 `DAMAGE` 26 结算（靶子躯干 4 发）。爪刀轻击 55、重击 140 没动。
- 回归 `dev/review_waves.js`：`__rw.start(6)`，反复 `__rw.run(60)` 直到 `done`，`__rw.report()`。每个目标记区域、人数、刷出时离玩家最近多少米 `spawnMin`、玩家看得见的个数 `spawnSeen`、不在目标区域的个数 `spawnOut`、玩家在原地等的 20 秒里出了区域的人数 `leftZone`、清完到下一个目标的间隔 `gap`。

## 敌人和难度（2026-11-12 第二轮）

- 数字都在 `src/enemies/tuning.js` 的 `TUNE`，`game.soldiers.tune` 和 `game.drones.tune` 指向它，控制台里改了立刻生效。
- 交战分工（`soldiers_roles.js`）：每个士兵的 `role` 是 `assault` 或 `support`。突击手人数按波次取 `TUNE.assault`（1、1、2、2、2、3，之后都是 3），往前压、绕侧翼，最近到 `keepDist` 8 米。其余是压制手，各自在 `supportDist` 13 到 18 米里取一个交战距离，守在能打到玩家最后位置的掩体后探头点射；蹲守 4 到 7 秒轮不到开火名额就在附近换掩体，方位变化不超过 40 度。全队 6 秒看不见玩家，压制手的交战距离每秒收 1 米，收到 8 米后再等 4 秒转入搜索。突击手全死 8 秒后提最近的压制手补上。`soldiers.debugInfo()` 里有 `roles` 计数。
- 被冲脸不后撤：只在玩家自己冲过来时放宽最近距离，依据是 `s.holdDist`（选点时记下的所守掩体离玩家最后位置的距离，不少于 `keepDist` 才算）。自己走近的人照常退回交战距离。
- 开火名额：第 1 波 1 个，之后 2 个，第 7 波起 3 个；第 3 波起玩家连续 2 秒站在明处多放一个，加上以后不超过 `shootersCap` 3。突击手没掩体时最多站 3.5 秒就挪。
- 无人机：全队相邻两次点射的间隔乘 `droneInterval` 1.8。悬停点离目标水平不少于 6 米（`drone_ai.js` 的 `NEAR_MIN`），不堵在集装箱口和门口往里打。全队连续 `droneLeave` 40 秒看不见玩家就撤离：爬高飞出地图后回收，不算击杀、不加分、不留残骸。
- 无人机守区域（2026-11-12 第三轮）：每个区域目标开始时 `game.js` 调 `drones.spawnFor(level, zone)`，出不出、出几架都在 `drones.js` 里定：只有露天区域（`HOME` 里的堆场、楼顶、街道）配，第 4 个目标起一架，第 9 个起两架（`tuning.js` 的 `droneFrom`、`droneTwoFrom`）。守区域的无人机绕 `HOME` 的椭圆巡逻；玩家进了椭圆外扩 `m` 米的地盘并且看得见才交火，交火时不飞出地盘；`droneForget` 6 秒看不见就回去巡逻，不再凭空知道玩家的位置（挨打后 `droneAlert` 4 秒内知道）；见过玩家以后才按 `droneLeave` 撤离。血量固定 50（步枪两发），每轮 4 发，预警和点射时不横移，俯冲概率 0.12，同时只有一架开火。`drones.spawnWave(n, level)` 不给 `home` 仍是跟着玩家打的旧刷法，量法脚本在用。
- `hit` 的选项：`soldiers.hit(target, dmg, point, dir, part, { silent })` 和 `drones.hit(drone, dmg, point, dir, part, { silent })`，`silent` 时不放受击声（刀砍用）。
- 敌人音效：士兵换弹放 `npcMagOut`、`npcMagIn`（按换弹进度现放，中途死亡或清场后不再响）；敌方子弹落在玩家 10 米内放着弹声，金属面 3 米内三成放跳弹声；无人机残骸落地放 `droneCrash`，落定后 `droneSpark` 循环 6 秒，清场时也会停。
- 士兵移动（`soldiers_move.js`）：身体台阶 0.48 米，比寻路网格的 0.42 宽一点，用来吸收网格采样误差；卡住按 0.7 秒里往当前路点靠近不到 0.15 米判断，先侧挤，再重新寻路，第 4 次吸附到最近的网格点。
- 手感目标：站桩挨到 100 点伤害 7 到 9 秒；横向跑动 15 秒挨的伤害中位不超过 40；在高掩体后探头，躲着时 30 秒挨的伤害中位不超过 20，头 0.6 秒不中弹的比例不低于 0.9；躲好以后到第一次被看见中位不少于 12 秒；第 6 波站桩不少于 4.5 秒，第 7 波以后不少于 4 秒；无人机每秒伤害第 3 波 2 架站着不超过 4、跑动不超过 2，第 6 波 3 架站着不超过 7、跑动不超过 3.5。量法是 `tune_measure.js` 和 `tune_cover.js`，结果噪声大，判断要 30 局以上。
- 量法的坑：`t2` 和 `t5n` 的跑动档会留下 `__tuneState.mv.fn`，之后在同一页面跑 `review_waves.js` 前先设成 `null`，不然玩家会被拖走。量开枪发数时不要把 `Math.random` 整个换成常数（`soldiers_roles.js` 的 `waveRoles` 和 `audio.js` 选音效变体的地方靠随机数跳出循环，会卡死），把 `rifle.spreadRad` 临时换成返回 0 的函数。
- 已知的场地漏点：街上送货车正南约 19 米处能直接看见车后的躲藏位；堆场中部那只集装箱朝西开口，无人机能从西边隔着箱口打进去。

## 量法脚本一览

都在游戏页里用 `await import('/dev/<名字>?v=' + Date.now())` 加载，先 `__dbg.play('waves')`：

- `tune_measure.js`：敌人强度。`__tune.t1` 到 `t5`、`t5n(n, level, run, count)`、`check()`、`waves.start() / run(60) / report()`。`waves` 量的是敌人上门的波次（`spawnWave`），游戏流程已经不这么刷，由脚本自己按原来的数刷。
- `tune_cover.js`：掩体可靠度。`__tune.cover(n, site, level, count)`，`site` 是 `yard`、`west`、`van`；每局返回 `see`（躲好到第一次被看见的秒数）、`los`、`who`，`void` 的局不算。
- `cover_measure.js`：掩体覆盖，见「掩体」一节。
- `review_waves.js`：`__rw.start(n) / run(60) / report()`，连清 n 个区域目标，核对刷人的位置和驻守，见「区域目标和驻守」。
- `jump_test.js`：`__jt(x, y, z, yaw, { sprint, jumpAt, frames, dashAt })` 试一次跳，`__scanRun` 对矮件 16 个方向试跳。
- `rain_measure.js`：雨夜的亮度统计和同页面 A/B，见「雨夜」一节。
- `perf_probe.js`：性能，见「性能测量」一节。

