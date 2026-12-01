<div align="center">

# 零号码头 DOCK ZERO

浏览器里的 FPS 学习案例：一张码头地图，画面往 3A 的方向做。

只依赖 three.js 和 Vite。几何体、材质、特效和音效都在代码里生成，外部只用了四套照片贴图；代码基本由 Claude 写成。

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![three.js r187](https://img.shields.io/badge/three.js-r187-black)
![Vite 8](https://img.shields.io/badge/Vite-8-646CFF)

[在线试玩](https://cyancity.github.io/yolo-mini-fps/) · [快速开始](#快速开始) · [操作](#操作) · [内容](#内容) · [画面是怎么出来的](#画面是怎么出来的) · [这个项目是怎么写出来的](#这个项目是怎么写出来的) · [素材与许可](#素材与许可)

<img src="docs/images/hero-night.jpg" width="900" alt="雨后的夜晚，集装箱堆场，仓库屋顶亮着 DOCK 0 的灯牌">

</div>

> DOCK ZERO is a browser FPS built as a study case: how close can a web page get to AAA-looking graphics? One dockside map, three times of day, a rifle, a karambit and a smoke grenade, and five zones held by soldiers and drones that you clear one after another. It runs on three.js and Vite with no other dependencies, and geometry, materials, effects and sounds are almost all generated in code. Nearly all of the code was written by Claude. The game UI and the docs are in Chinese.

## 适合谁

想看浏览器里的实时画面能做到什么程度的人，和想看一个基本由 AI 写出来的中等规模项目长什么样的人。

它不是成品游戏：两张地图、三场行动、军械库和局域网联机，没有剧情，只支持键盘鼠标。

## 快速开始

需要一台带独立显卡的电脑，桌面版 Chrome 或 Edge。

不用安装，点开就能玩：<https://cyancity.github.io/yolo-mini-fps/>。卡的话在地址后加 `?lite`，用最省的配置启动：<https://cyancity.github.io/yolo-mini-fps/?lite>。

在本机跑还需要 Node.js 20.19 及以上的 20.x，或 22.12 及以上：

```bash
git clone https://github.com/cyancity/yolo-mini-fps.git
cd yolo-mini-fps
npm install
npm run dev
```

打开终端里给出的地址（默认 `http://localhost:5173`），加载完点「开始实战」一个区域一个区域地肃清，或者进「练习场」打靶。开始时默认进全屏，F11 切换，设置里可以关。

画质在菜单的设置里选：低、中、高、超高，默认高。卡的话先降画质；用 `http://localhost:5173/?lite` 打开会用最省的配置启动。

### 第一次进图为什么慢

进图之前要把整场的着色器和贴图编出来，加载页的进度条下面会写当前在做哪一步（`生成贴图 · wood`、`布置关卡…`、`编译着色器… 已 12 秒`）。核显上这一段常见要半分钟到一分钟，主要花在着色器编译：这场戏有一百多个程序，这台机器（AMD 核显 + D3D11）平均每个约 0.3 秒。

启动流程按顺序是：生成 19 套程序化贴图（照片贴图并行解码）→ 建关卡几何 → 读直升机 GLB → 编译着色器 → 拍反射探针。编译这一步用 `renderer.compileAsync`（`KHR_parallel_shader_compile`），把编好的活交给驱动并行做，主线程只等结果，所以加载页不会僵住、秒数还在走。

两个坑：

- 反射探针是渲进立方体贴图里的，输出色彩空间和渲到屏幕不一样，**着色器是另外一套程序**。不先一起编掉的话，拍探针那一下会串行编三十多个程序——实测多花 39 秒。`main.js` 的 `compileAll()` 里先绑一个临时立方体靶子把这一套也编掉。
- `renderer.debug.checkShaderErrors = import.meta.env.DEV`：生产构建关掉。three 取 `getProgramInfoLog` 会把驱动按在同步链接上等结果。

`npm run build` 打包到 `dist/`，`npm run preview` 在本机预览打包结果。推到 `main` 的提交由 `.github/workflows/pages.yml` 打包并发布到上面的试玩地址。

量启动耗时：`node tools/boottime.mjs http://127.0.0.1:8300/fps/`，每 250 毫秒采样一次加载页，输出百分比变化的时间线和就绪总耗时。

## 入口页：战区地图

打包后的站点分三层，`npm run build` 收尾会自动摆好（`tools/ops_entry.mjs`）：

| 路径 | 是什么 |
|---|---|
| `/` | 行动入口页：一张地形图上钉着两处行动点 |
| `/fps/` | 零号码头本体，三个行动都在这里选 |
| `/ops/hound.html` | 港口猎犬（`saltline-fable-5.2` 的副本，见下） |

入口页在 `public/ops/index.html`，是单文件、无外部依赖：

- **地形是算出来的，不是贴图**：片元着色器里跑值噪声和脊状噪声得到高程，前向差分求法线，再叠单向光、天光、水面反光、等高线和极淡的经纬网。渲染一次就停，不做动画，1280 宽封顶。
- **等高线的抗锯齿**用「等值线密度 × 每像素坡度」现算，不用 `fwidth`——WebGL1 里它要开 `OES_standard_derivatives`，没开就是一团黑。
- **加一个行动**只改文件顶部的 `OPS` 数组：名称、简报、图标（`dog` / `dock`）、`href`、地图上的百分比坐标。左侧目录、地图钉子、简报卡片都从这张表长出来。
- 「零号码头」那行会读 `localStorage` 里的 `dockzero.profile.v1`，有通关记录就显示 `已肃清 n/3`。
- 反方向也有出口：零号码头行动地图顶栏、标题右边的「‹ 选择其他游戏玩」点回本页（`src/meta/meta_ui.js` 里的 `.meta-other`，就是个指向 `/` 的链接，没有额外脚本）。

`/ops/hound.html` 是 `saltline-fable-5.2` 的副本，除结算卡上补了一个「选择其他游戏」的返回链接，游戏代码动了三处，文件里都标了「本地补丁 A/B/C」：

- **A · 画质连着掉两档（行为）**：动态分辨率控制器在「缩到最小还是 >26 ms」时降一档，而降档要把全部着色器重编译一遍，这几秒的停顿又被算成「还是太慢」，于是立刻再降一档，落到 `low`。切档后的观察窗（`S.settle`）从 2 秒改成 6 秒，重编译的停顿不再计入。底子是 iGPU 跑不动高画质，该降还是要降，只是不再因为自己重编译而多降一档。
- **B · 阴影采样改显式 LOD（源头，治 X3595）**：three.js 的 `shadowmap_pars_fragment` 里 `texture2DCompare` / `texture2DDistribution` 用 `texture2D` 取阴影图，写在这两个函数里的隐式导数会被 D3D11 的 ANGLE 报成 `warning X3595: gradient instruction used in a loop`，每个程序刷一条。阴影图没有 mipmap，取哪一级都是 0 级，所以换成 `textureLod(..., 0.0)`：语义等价，导数指令消失。和 `src/gfx/light_loop.js` 里对 `getShadow` 做的是同一件事。
- **C · 兜底过滤（防复发）**：只吞「整条日志每一行都是 `warning X3595`」的 `Program Info Log`，混了 error、别的警告码、或者不是 Program Info Log 就原样透传——和本仓库生产构建关掉 `checkShaderErrors` 是同一个思路。B 生效后它应该一条都拦不到。

验收（2026-11-22，AMD 集显，本机还有别的负载）：

- B 是等价改动：同一台机器、同一机位（`?show=level&shot=1&post=0&vol=0`）连拍两张当噪声基线，下半屏（地面加阴影）267 个像素有差异、最大差 220、平均 0.003；换补丁后的图比，104 个像素、最大差 193、平均 0.001，比基线还小，无着色器编译报错。
- 本机复现不出 X3595：headless、移到屏幕外的窗口模式、`low` 与 `high` 画质全试过，ANGLE 一条都不上报（真实 Chrome 里才有），所以「告警真的没了」这一条只能在自己的浏览器上看；C 的自测（合成纯 X3595 被吞、带 error 的透传）已通过。

量它：

- `node dev/hound_quality.js http://127.0.0.1:8300/ops/hound.html`：告警计数、每次降档的时间点和稳态帧率，顺带自测 C 会不会把真错误一起吞掉。
- `node dev/shadow_ab.js shot <url> <out.png>` 与 `node dev/shadow_ab.js diff <a.png> <b.png> [y0] [y1]`：截图和逐像素比，改内联着色器只能这么验收。

## 角色皮肤（10 套配色 · 同一个方块人）

游戏内「角色」页那 10 个不是模型，是**同一个方块人形换配色**：`src/net/avatar.js` 用 16 个盒子拼出头、躯干、四肢、背包、枪，皮肤只调材质颜色，没有任何外部模型文件，所以也没有「模型原名」，`id` 就是它的原始标识。

`/ops/skins.html` 把这 10 套配色摆出来逐个走一遍（直接复用 `src/net/avatar.js` 与 `src/meta/characters.js`，不另存副本；构建时由 `tools/ops_entry.mjs` 复制到 `dist/ops/`）：

| id | 名称 | 定位 | 金币 |
|---|---|---|---:|
| `ranger` | 游骑兵 | 标准作战服 · 蓝灰 | 0 |
| `nightfall` | 夜巡 | 全黑套装 · 暗红面罩 | 350 |
| `dune` | 沙暴 | 沙漠涂装 · 沙褐 | 550 |
| `medic` | 白鸦 | 战地医疗 · 白绿 | 750 |
| `engineer` | 铁工 | 工程兵 · 工地黄 | 900 |
| `arctic` | 极地 | 雪地伪装 · 灰白 | 1100 |
| `jungle` | 雨林 | 丛林作战 · 深绿 | 1400 |
| `crimson` | 赤蝎 | 突击队 · 暗红黑 | 1700 |
| `gilded` | 金隼 | 指挥官 · 黑金 | 2200 |
| `spectre` | 幽灵 | 特种小队 · 全盔灰 | 2600 |

- 走路不是烘焙动画，是 `Avatar.pose()` 里按 `speed` 摆髋关节的循环（`sin(stride)`，幅度 0.55 rad），蹲下与倒地也是同一套参数。
- **怎么拿到**：开局菜单的「角色」页，和军械库同一套金币（击倒 +8、爆头 +3、肃清区域 +25）。买过就永久拥有，点「装备这套」立刻生效，存在 `Profile` 的 `chars` / `char` 里。
- **换装落在哪**：撤离登机时来接你的两个小队成员就是玩家买的外观——1 号穿装备的那套，2 号自动挑一件已拥有里最贵的，登机演出（`src/game/flight.js` 的 `start(player, names, looks)`）里 `Avatar.setLook` 直接改材质颜色，不重建模型。
- 平民（上节）用同一套 `Avatar`，只是 `gear: false` 不戴头盔面罩背包、也不拿枪，一眼能和士兵分开。
- 要看带骨骼动画的写实角色，用上节的 `/ops/chars.html`（20 个 GLB，walk/run 是真动画片段）。

## 战斗角色库（20 个带骨骼动画的替身）

`/ops/chars.html` 是给「敌人 / 队友换模型」挑素材用的浏览器：左边按类别列 20 个角色，点一个载入到中间转台，右边显示面数、体积、骨骼数与动画，可切 walk / run、调速、线框，并能切到**第一人称**。`←/→` 直接换人。

### 清单

全部来自 Grab3D，许可统一 **CC0 1.0**（可商用、免署名、免登录下载）。原始 rigged GLB 每个 12–15 MB、24 根 Mixamo 命名骨骼、贴图 1K JPEG，按下节流程压到 0.85–3.06 MB。

| 类别 | 角色 | 文件 | 三角形 | 体积 |
|---|---|---|---:|---:|
| 现代军事 / 执法 | 现代步兵 | `g3d-soldier.glb` | 17,260 | 1.51 MB |
| | 科幻士兵 | `g3d-sci-fi-soldier.glb` | 37,582 | 1.54 MB |
| | 警察 | `g3d-police-officer.glb` | 24,332 | 1.37 MB |
| 冷兵器近战 | 武士 | `g3d-samurai.glb` | 9,769 | 2.18 MB |
| | 板甲骑士 | `g3d-armored-knight.glb` | 12,420 | 2.10 MB |
| | 忍者 | `g3d-ninja.glb` | 6,170 | 1.14 MB |
| | 皮甲战士 | `g3d-leather-armor-warrior.glb` | 6,000 | 1.09 MB |
| | 兜帽游侠 | `g3d-hooded-rogue.glb` | 6,000 | 0.89 MB |
| | 海盗船长 | `g3d-pirate.glb` | 6,000 | 1.18 MB |
| 奇幻 · 可当敌人 | 草原兽人 | `g3d-orc.glb` | 6,000 | 1.29 MB |
| | 哥布林技工 | `g3d-goblin.glb` | 7,944 | 1.38 MB |
| | 骷髅战士 | `g3d-skeleton-warrior.glb` | 13,480 | 1.42 MB |
| | 吸血鬼 | `g3d-vampire.glb` | 7,678 | 1.04 MB |
| 机械 / 外星 | 半机械信使 | `g3d-cyborg.glb` | 8,412 | 1.42 MB |
| | 仿生人 | `g3d-android.glb` | 9,372 | 1.21 MB |
| | 灰人 | `g3d-alien-grey.glb` | 6,000 | 0.85 MB |
| 非战斗 NPC | 矮人工匠 | `g3d-dwarf.glb` | 9,100 | 1.34 MB |
| | 精灵制图师 | `g3d-elf.glb` | 5,996 | 1.27 MB |
| | 桥下巨魔 | `g3d-troll.glb` | 66,946 | 3.06 MB |
| | 草药师女巫 | `g3d-witch.glb` | 18,186 | 1.60 MB |

合计 **284,647 三角形 / 28.9 MB**，平均每个 1.4 MB。全部只内置 **walk + run** 两段动画（这是 Grab3D 提供 rigged 版的全部内容，攻击 / 受击 / 死亡要自己做）。最后四个官方设定是工匠、制图师、桥下巨魔、草药师，不是战斗角色，只适合当场景 NPC。

另外 `Soldier.glb` / `Xbot.glb` / `CesiumMan.glb` 三个旧样例仍在同目录（three.js 与 Khronos 官方素材），页面里没列，需要时单独引用。

### 第一人称

页面右上「第一人称」把相机挂到角色的 `Head` 骨骼上，用 `headfront` 骨骼算朝向，前移 0.28 m 出到面部之外（`?eye=` 可调）：

```js
head.getWorldPosition(headPos);
headfront.getWorldPosition(frontPos);          // 面部朝向锚点
fwd.subVectors(frontPos, headPos).normalize(); // 模型自身的前方向
camera.position.copy(headPos).addScaledVector(fwd, 0.28);
```

- 前移量小会看到自己胸甲和手臂的多边形内侧；0.28 m 实测干净。
- 网格是单面材质，从头部内部往外看会被背面剔除，所以不需要额外隐藏头骨。
- 20 个角色都有 `Head` 和 `headfront`，逐个验过都能挂上。
- 第一人称下拖动鼠标改为转人（模拟转身），准星在屏幕中心。

**这是「相机进头部」的第一人称，不是 FPS 视角模型（viewmodel）。** 真正的 viewmodel 要另配手指和武器，见 `public/models/fps/fps_arms_wrad.glb`：CC0、1,196 三角形、50 根骨（含十指与左右 `socket.*` 武器插槽）、512 贴图，**但不带动画**，得自己 K 或程序化摆动。能直接下到「手臂 + 武器 + 射击动画」三件齐全的免费源，我没找到免登录的：OpenGameArt 那个 `rifle.zip` 只有 .blend，itch 上的 PSX 手臂要过下载页。

### 压缩流程

原始 rigged GLB 是 30 万面级别（站点标称 80 万是 High Detail 档，不是 rigged 档），贴图已是 1K JPEG，所以只需减面：

```bash
gltf-transform weld in.glb w.glb
gltf-transform simplify w.glb s.glb --ratio 0.02 --error 0.05
gltf-transform meshopt s.glb out.glb      # 几何再压 50%，需 MeshoptDecoder
```

- `simplify` 的 `--ratio` 是**顶点**保留比例，实际面数受拓扑限制，落到 6 千到 6.7 万不等，脚本见 `.dl/build_chars.py`。
- `meshopt` 后体积约减半（如 3.12 MB → 1.54 MB），蒙皮与动画完整保留；页面里 `GLTFLoader.setMeshoptDecoder(MeshoptDecoder)` 解码，解码器在 `public/ops/viewer/vendor/addons/libs/`。
- 逐像素没有验，是逐个人眼看：6 千面的忍者、海盗、兽人轮廓完好，脸会变糊但远处当敌人够用。

### 下载与校验

`.dl/fetch_g3d.py` 是批量下载器（16 路 Range 并行、单文件 4 次重试、读 GLB 头校验长度）。这台机器到境外源单连接被限到 7–10 KB/s，16 连接能到 300–600 KB/s，20 个文件共 260 MB 用了 10 分钟。

## 操作

| 按键 | 动作 | 按键 | 动作 |
|---|---|---|---|
| W A S D | 移动 | 左键 | 开火，持刀时挥砍 |
| 左 Shift | 冲刺（默认按一下切换） | 右键 | 瞄准，持刀时重击 |
| C | 切换下蹲，冲刺中按是滑铲 | R | 换弹 |
| Ctrl | 按住下蹲，冲刺中按是滑铲 | B | 全自动和单发切换 |
| 空格 | 跳 | 1 | 步枪 |
| Q E | 左右探头 | 3 | 爪刀 |
| V 或鼠标前进侧键 | 喷气冲刺 | 滚轮 | 切换武器 |
| F | 登机坪按 F 登机撤离；警报箱旁按 F 切断 | G | 烟雾弹 |
| F11 | 全屏 | ~ | 检视武器 |
| F3 | 帧率 | Esc | 暂停 |

鼠标灵敏度、开镜灵敏度、视野、冲刺方式、全屏、画质、画面亮度、时段、动态效果、音量和爪刀涂装都在设置里，存在本机。

## 新增内容：行动、军械库、局域网联机

这三块是在原版基础上加的，入口都在开局菜单的顶部标签里。

### 行动地图与解锁

三场行动串成一条线，通关一场解锁下一场：

| 行动 | 地图 | 时段与难度 | 目标 |
|---|---|---|---|
| 01 夜袭零号码头 | 码头 | 夜间 · 常规 | 肃清五个区域 |
| 02 暴雨强攻 | 码头 | 白昼暴雨 · 强袭 | 肃清五个区域，每个区域多一名守卫、回血变慢、补给七成 |
| 03 迷阵搜剿 | 集装箱迷阵 | 下午 · 高风险 | 单区三波，无人机压场 |

清够行动要求的区域数后不再直接播登机演出，而是先进入**撤离阶段**：登机坪上点起一柱绿烟（贴地一层绿雾 + 加色光柱 + 信标闪点），HUD 顶部换成绿点、到坪心的米数和「顺着绿烟」的提示，罗盘同时指向坪心；玩家自己走过去，走进 6 米就能按 **F** 登机。坪这一片有 **45%** 的概率被埋了雷（`src/game/exfil.js` 里一次撤离只掷一次）：埋着的雷只有一小圈压平的土色，走到 3.5 米内才闪一下引信微光，踩上去当场炸死——单机直接进「行动失败 · 小队未能撤离」，联机由小队把尸体拉回出生点。

按 F 后才是登机演出：玩家和队友绕到左舷机门、进舱，旋翼加速到满转，机体垂直爬升后压低机头飞离，这一段镜头由 `src/game/flight.js` 接管（起手镜头会从玩家眼睛往固定机位退一截，不会扎进机身）。撤离用的是 UH-60 扫描模型（`public/models/plane.glb`，18 万面 / 5.6 MB / 2048 贴图，由原 77 MB、150 万面的模型经 gltf-transform 压过），`src/game/plane_model.js` 在加载页里读完它，并把主旋翼按连通块从机身里切出来单独转。演出结束进结算面板，按击倒、爆头、区域和行动奖励发金币，并提示解锁了哪一场。

迷阵是程序化生成的第二张几何（`src/world/maze.js`），箱墙、车道、掩体、灯塔和地面喷绘都在代码里排布，敌人寻路沿用同一套物理。换图会带着 `?mission=` 重载页面重建几何。

撤离点和直升机都是开局就建好的（`game.js` 构造里），加载页的 `compileAsync` 会把它们一起编掉。原因：登机坪那盏 `PointLight` 只有在父节点可见时才算进灯光数量，灯光一变，three 的程序缓存键就变了，全场受光材质都要重编。早先这盏灯是撤离那一刻才进场景的，本机实测那一帧卡 **100 秒**（画面不动、音乐照响，看着像死机）。所以 `ExfilPoint` 的 root 常驻场景，显隐只切网格（`setVisible`），灯保持强度 0；直升机和小队靠 `game.warmExtraction(true/false)` 在加载页里亮一下再藏回去。改这块时别再把 root 整棵隐藏，也别在运行中往场景里加灯。

### 军械库

四把主武器（KR-7、SR-9、DM-5、MG-3）共用一套枪械骨架和动作，只有数值不同；每条枪四条升级线（枪管、弹匣、握把、弹药），各三级。金币来自击倒、爆头和肃清区域，数据存在 localStorage 里，选中即装备，下一场行动生效。

| 武器 | 类型 | 价格 | 特点 |
|---|---|---|---|
| KR-7 | 突击步枪 | 配发 | 720 RPM，射速与后坐力平衡 |
| SR-9 | 冲锋枪 | 600 | 940 RPM，近战强，二十米外吃力 |
| DM-5 | 战斗步枪 | 900 | 单发大威力，两发躯干放倒 |
| MG-3 | 轻机枪 | 1400 | 75 发弹链，火力压制 |

### 局域网联机

服务端是零依赖的 Node 脚本，同一个端口既发静态站点又做房间中继：

```bash
npm run build          # 打包到 dist/
node server/lan.js     # 默认 0.0.0.0:8300
```

然后在同一局域网的机器上打开 `http://<开服那台机器的内网IP>:8300`。一个人点「创建房间」拿到六位房间码，其他人填码「加入房间」，房主点「以房主身份开始行动」所有人一起进。也可以直接把 `?room=房间码` 的链接发给队友。

- 合作：房主的机器跑敌人 AI 和伤害判定，其他人 10 Hz 收敌人快照、15 Hz 上报自己的位置，本地预测所以手感不受延迟影响。
- 对战：房间里切到「相互对战」，谁都不刷人机，子弹由房主判定打到谁，阵亡五秒后原地复活。
- 敌人优先打离自己最近的真人；自己阵亡时队友还在打，几秒后原地复活，不会一整局结束。

端口和上限可以用环境变量改：`PORT=9000 LAN_MAX=4 node server/lan.js`。

### 平民、油桶和警报箱

这三样是给「打不打、先打谁」加取舍的，和区域目标同一套流程里跑：

- **平民 / 人质**（`src/enemies/civilians.js`）：场上 5 个，穿便装、头顶写着「平民 / 码头工人 / 人质」，不会还手也不算敌人。玩家靠近 7.5 米内会举手站着不动，贴脸或者听见枪声（半径 20 米）就抱头跑开。**打中扣 20 金币**（`Profile.takeCoins`，扣不到负数）并且扣 50 分，不算击倒、不给击杀标记；一个平民一局只扣一次，补枪不重复扣。平民不参与敌人 AI，不会替你挡枪也不会被 AI 当目标。
- **可引爆油桶**（`src/world/sabotage.js`）：每个区 1–2 个，红桶黄环，一枪就炸。半径 6.2 米内按距离给伤害（中心 250，边缘 0）：附近的人形敌人、无人机、平民和玩家都吃，5.2 米内的桶会连着炸。武器射线走的是 `raycast/hit` 那一套（`kind: 'barrel'`），子弹、爪刀都能点着。
- **警报箱 + 警报增援**：每个区一个红箱子（顶上警示灯，站着的一根杆子，不靠墙，任何方向都看得见）。有人**第一次看见玩家**（`soldier_ai.js` 的 `spotted`，只在从「没发现」转进交火那一下触发）就会拉响警报：HUD 顶部出现红色的「30 · 援兵抵达」倒计时，30 秒后从**这一区的两处门**各刷一半人（2–5 人，跟着波次涨），落地就直接朝玩家压过来。走到箱子 2.4 米内按 **F** 切断：灯灭、冒一下火花；警报已经响了也能切断，倒计时当场作废（HUD 转绿显示「已切断」）。开局前切掉那个区的箱子，被看见时也不会响。每个区一局只叫一次援兵，撤离阶段自动作废。

四个新东西的位置都按各区出生点错开摆，落地时会用物理世界 `resolve` 推开墙、用 `groundHeight` 吸到地面，所以不会出现悬空或埋进集装箱的情况。

验收脚本：`node tools/sabotage_test.mjs http://127.0.0.1:8300`（平民扣钱、油桶射线与连锁、警报箱切断、30 秒援兵、倒计时里切断取消、角色换装，一次跑完）。

## 内容

### 一张连通的码头图

集装箱堆场、仓库内部、两层办公楼、楼顶、街道和卸货场连成一张图，约 72 × 69 米，每个区域至少两条进出路线。时段有下午、白天、暴雨、夜晚四档，在设置里切换；暴雨档是给「行动 02」做的阴雨光照，云盖压顶、能见度靠雾里的散射。

<table>
<tr>
<td width="33%" valign="top"><img src="docs/images/tod-afternoon.jpg" alt="下午的堆场，斜阳照在集装箱和仓库立面上"></td>
<td width="33%" valign="top"><img src="docs/images/tod-day.jpg" alt="白天的堆场，同一个机位"></td>
<td width="33%" valign="top"><img src="docs/images/tod-night.jpg" alt="夜晚的堆场，同一个机位，钠灯和灯牌照亮湿地面"></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/warehouse.jpg" alt="仓库内部：货架、叉车、托盘和顶灯的光柱"></td>
<td width="50%" valign="top"><img src="docs/images/smoke.jpg" alt="夜晚的街道，烟雾弹在货车旁边炸开"></td>
</tr>
</table>

### 一个彩蛋

东门（堆场通往街道那个缺口）南侧那列集装箱，最底下是一只红箱；它朝北的端板正对门洞，上面贴着一张 B 站海报：粉色小电视、UP 主名字、UID，底下一条粉条写着「B站搜这个名字」。从街道穿过东门、或者从堆场往门口看都能撞见，走近了字是清楚可读的。

<img src="docs/images/egg-bili.jpg" alt="东门南侧红箱端面上的 B 站海报" width="640">

海报画在箱子共用的标签图集里（`src/world/containers.js` 的 `biliPoster`），不额外多一次绘制调用、也不多一套着色器程序。换账号只改文件顶部的两行：

```js
const BILI = { name: '坐着鼠鼠环游世界', uid: '3632311960603229' };
```

贴的时候垫了一块深色底板（`box` + 平面贴花）：波纹板上一根根波谷会把字切成竖条，远看像栅栏，垫平了就整块可读。

### 武器和移动

步枪带增高架和红点瞄具，有全自动和单发、后坐力、曳光、弹孔和火花。爪刀左键快划、右键重击，按 ~ 检视。突破烟雾弹第二次碰撞时起烟，挡住敌人视线。

移动有冲刺、滑铲、左右探头和八个方向的喷气冲刺。原地能跳上 1.1 米的月台，助跑能上 1.35 米。4 秒没挨打后自动回血。

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/range.jpg" alt="练习场里开镜打靶，准星处有命中反馈，右上角是命中率和爆头率"></td>
<td width="50%" valign="top"><img src="docs/images/knife.jpg" alt="第一人称检视绿宝石涂装的爪刀"></td>
</tr>
</table>

### 敌人和练习场

实战是一串区域目标：堆场、仓库、办公楼、楼顶、街道，再回堆场，一圈圈打下去，直到阵亡，结算肃清的区域数、击倒数和得分。走完一圈算一轮，这一轮的用时、命中率和掉血报到排行榜，在设置里填个名字就能上榜；下一轮敌人更多，第 2 轮起步枪打空一发罚 0.3 秒。武装人员守在目标区域里，不上门找人，要玩家自己打过去；他们会站岗、听枪声、找掩体、探头射击和包抄，步枪打躯干 3 发倒、爆头 1 发。无人机会搜索、开火，被击落时爆炸。

练习场没有敌人，只有固定、移动、弹出三种靶子，弹药不限，显示命中率和爆头率。

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/soldier.jpg" alt="集装箱之间的武装人员，身上有橙色识别色"></td>
<td width="50%" valign="top"><img src="docs/images/drone.jpg" alt="夜晚的堆场上空，无人机打着探照灯"></td>
</tr>
</table>

## 画面是怎么出来的

渲染用 three.js 的 WebGLRenderer，后处理管线是自己写的（`src/engine/pipeline.js`），一帧这样走：

```mermaid
flowchart LR
  A[阴影] --> B[地面倒影] --> C["主场景<br/>HDR 加深度"] --> D["环境光遮蔽和体积雾<br/>半分辨率"] --> E[合成] --> F[TAA] --> G[特效层] --> H[泛光] --> I[输出]
```

墙、集装箱、车、武器、手臂、敌人都是代码拼出来的几何体，材质是程序化的 PBR，再叠四套 Poly Haven 的照片贴图补细节。音效全部用 Web Audio 合成，仓库里没有音频文件。配乐也一样：七层（菜单、室外探索、室内潜行、跑动、交火、压场、撤离）在开局后离线渲染成无缝循环，按交火热度和血量交叉淡入，见 `src/audio/music.js`。

几条贯穿全项目的做法：灯的数量固定，闲置的灯把亮度设成 0，不增删也不切显隐，避免着色器重新编译；第一人称武器的深度压在最前面一小段，后处理靠它认出武器像素；物理里没有斜面，上下楼靠台阶。

性能（2026-11-12，RTX 3070，2560 × 1440，夜晚，第 5 波，当时机器上还有别的负载）：中画质 106 到 114 帧，高画质 80 到 99 帧。针对 2K 144 Hz 的优化还没做。

## 目录

| 目录 | 内容 |
|---|---|
| `src/engine` | 渲染管线、输入和物理 |
| `src/gfx` | 程序化贴图和材质 |
| `src/world` | 关卡：`plan.js` 是总平面，堆场在 `yard.js`，`zones/` 是堆场以外的各分区 |
| `src/weapons` | 武器和手臂 |
| `src/enemies` | 无人机、武装人员和练习场的靶子 |
| `src/fx`、`src/audio`、`src/ui` | 粒子和贴花、音效、HUD |
| `src/game` | 玩法、设置、撤离点绿烟与地雷（`exfil.js`）、登机演出（`flight.js`）、直升机模型与旋翼切分（`plane_model.js`） |
| `src/meta` | 行动定义、玩家档案（金币/解锁/升级）、开局菜单 |
| `src/net` | 局域网客户端、会话同步、队友替身 |
| `server/lan.js` | 局域网服务：静态站点 + WebSocket 房间中继 |
| `public/ops/index.html` | 行动入口页：GPU 程序化地形 + 行动目录 + 简报 |
| `public/ops/chars.html` | 战斗角色库：20 个带骨骼动画的 GLB、walk/run 切换、第一人称 |
| `public/ops/skins.html` | 角色皮肤：10 套配色的方块人行走对照（复用 `src/net/avatar.js`） |
| `public/models/characters/` | 角色模型：`g3d-*.glb` 20 个战斗/奇幻角色 + 三个旧样例 |
| `public/models/fps/` | 第一人称手臂（CC0，无动画，带武器插槽） |
| `public/ops/hound.html` | 港口猎犬（`saltline-fable-5.2` 副本，3 处本地补丁 A/B/C，见「入口页」一节） |
| `tools/ops_entry.mjs` | 构建收尾：把入口页放到 `/`，游戏挪到 `/fps/` |
| `dev/` | 模型、特效、音效的单独预览页，和量性能、比画面的工具，用法见 [dev/README.md](dev/README.md) |
| `public/assets` | 外部素材，来源和许可见 [public/assets/README.md](public/assets/README.md) |

## 这个项目是怎么写出来的

人只做产品负责人的事：提需求、试玩、提意见、验收。Claude Fable 5.2 在主会话里对齐需求、拆任务、划分文件归属、派子 agent、读改动并亲自验收；Opus 5.5 和 Sonnet 5.5 的子 agent 并行实现和审查。

开工约 14 小时的时候（2026-11-12 15:47）统计过一次：人发了 16 条消息，前后拉起 111 个子 agent，写了约 3.8 万行 JavaScript，用掉 20.2 亿 token。

留在仓库里的过程文件：[AGENTS.md](AGENTS.md) 是给 agent 的项目约定，[PRODUCT.md](PRODUCT.md) 是产品简述和完成标准，[dev/README.md](dev/README.md) 是调试接口和验收命令。

## 现状

- 只在 Windows 的 Chromium 系浏览器上跑过，Firefox、Safari、核显和手机没有验证。
- 没有单元测试，验收靠真实运行和 `tools/` 里的无头浏览器脚本：`shot.mjs` 截图、`nettest.mjs` 合作联机、`pvptest.mjs` 对战、`exfiltest.mjs` 撤离、`sabotage_test.mjs` 平民 / 油桶 / 警报增援 / 角色换装。
- 还在改，敌人的难度和性能都没有定型。

## 素材与许可

代码用 [MIT](LICENSE) 许可。

外部素材只有两组，都是 CC0：Poly Haven 的 5 套 PBR 贴图（用上了 4 套），Mesh2Motion 的 19 个人形动作（已下载，还没接进游戏）。逐条的来源和许可在 [public/assets/README.md](public/assets/README.md)。

几段着色器函数的写法来自公开的第三方实现，作者和许可列在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

设定是原创的，不复刻任何现成游戏的名字、地图、角色和美术。非商业的学习项目。
