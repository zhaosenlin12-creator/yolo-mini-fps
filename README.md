<div align="center">

# 零号码头 DOCK ZERO

浏览器里的第一人称射击学习项目：一张码头地图、四个时段、五个区块的肃清循环，外加局域网联机与排行榜。
技术栈只有 three.js 与 Vite，几何体、材质、特效和音效基本都在代码里生成。

**作品：AI 四小只** · 在线试玩 <https://codebn.cn/zero/> · 源码 <https://github.com/zhaosenlin12-creator/yolo-mini-fps>

[![CI](https://github.com/zhaosenlin12-creator/yolo-mini-fps/actions/workflows/ci.yml/badge.svg)](https://github.com/zhaosenlin12-creator/yolo-mini-fps/actions/workflows/ci.yml)
[![Pages](https://github.com/zhaosenlin12-creator/yolo-mini-fps/actions/workflows/pages.yml/badge.svg)](https://zhaosenlin12-creator.github.io/yolo-mini-fps/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![three.js](https://img.shields.io/badge/three.js-r187-000000.svg)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/vite-8-646CFF.svg)](https://vite.dev/)
[![Node](https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933.svg)](https://nodejs.org/)
[![平台](https://img.shields.io/badge/platform-Windows%20%7C%20Web-EAEAEA.svg)](https://github.com/zhaosenlin12-creator/yolo-mini-fps/releases)

<img src="docs/images/hero-night.jpg" width="900" alt="雨后的夜晚，集装箱堆场，仓库屋顶亮着 DOCK 0 的灯牌">

</div>

---

## 最近更新（2026-12-02）

- 修「开始行动」二次加载：行动地图 → 设置/准备页 → 开始实战，不再整页重载，也不会收起界面后黑屏
- 局内换地图统一回战区地图重新部署，跨图卡片只提示、不跳转
- 清理 Web 端的显卡徽标、核显警告和渲染后端提示，界面只保留玩家内容
- 部署脚本按站点属主 `chown`，`codebn.cn` 用 `game` 部署就还给 `game`
- 线上版本：<https://codebn.cn/zero/>（`assets/index-ZeClx9Hk.js`）

---

## 目录

| 章节 | 内容 |
|---|---|
| [最近更新](#最近更新2026-12-02) | 这一轮修了什么 |
| [在线预览](#在线预览) | GitHub Pages 上的可直接访问地址 |
| [线上发布形态（codebn.cn）](#线上发布形态codebncn) | 主发布形态与部署入口 |
| [一、这个仓库是什么](#一这个仓库是什么) | 组成、目录、约定 |
| [二、环境要求](#二环境要求) | Node、浏览器、显卡要求 |
| [三、本地运行](#三本地运行) | 开发、构建、独立显卡设置 |
| [四、局域网联机服务](#四局域网联机服务) | 房间与中继 |
| [五、页面与路由](#五页面与路由) | 各页面路径 |
| [六、部署](#六部署) | 四种部署方案 |
| [七、目录结构](#七目录结构) | 每个目录干什么 |
| [九、常见问题](#九常见问题) | 卡顿、加载、帧率 |
| [十、素材与许可](#十素材与许可) | 第三方素材清单 |
| [十一、交付说明](#十一交付说明) | 验收数据与交付物 |

社区文件：[贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) ·
[安全问题反馈](SECURITY.md) · [更新记录](CHANGELOG.md) · [第三方许可](THIRD_PARTY_NOTICES.md) ·
[素材来源](public/assets/README.md) · [排行榜服务文档](server/README.md) ·
[codebn.cn 部署手册](deploy/DEPLOY-codebn.md)

---

## 在线预览

站点由本仓库的 GitHub Pages 工作流自动构建发布，**以下地址均已实测可访问**：

| 内容 | 地址 |
|---|---|
| 战区地图（总入口） | https://zhaosenlin12-creator.github.io/yolo-mini-fps/ |
| 零号码头（主游戏） | https://zhaosenlin12-creator.github.io/yolo-mini-fps/fps/ |
| 作战人员库（20 个人物档案） | https://zhaosenlin12-creator.github.io/yolo-mini-fps/ops/chars.html |
| 角色皮肤（10 套配色） | https://zhaosenlin12-creator.github.io/yolo-mini-fps/ops/skins.html |
| 港口猎犬（机器狗作战） | https://zhaosenlin12-creator.github.io/yolo-mini-fps/ops/hound.html |

> **务必带上 `/yolo-mini-fps/` 前缀。** 这是 GitHub Pages 的项目站点，省略仓库名会落到域名根目录并返回 404。

从总入口进入即可：选中行动卡后按「部署」按钮（或双击卡片）跳转。

**首次打开需要等待**：主游戏要下载约 3.5 MB 的模型与照片级贴图，作战人员库每个角色 0.4–2.8 MB。浏览器标签页内会显示加载进度，请勿在加载中关闭页面。

> **联机说明**：多人玩法依赖 `server/lan.js` 的 WebSocket 中继。GitHub Pages 只托管静态文件，因此线上站点仅支持单人模式；需联机时按第四节的「局域网服务」在本机或服务器启动。

---

## 线上发布形态（codebn.cn）

零号码头是**浏览器游戏**，所以主发布形态是「点开即玩」的在线子路径，不是「源码 + 安装包」那种下载式交付。
两种形态同时存在，各管各的场景：

| 形态 | 地址 | 场景 | 怎么更新 |
|---|---|---|---|
| **在线试玩（主）** | `https://codebn.cn/zero/` | 家长、学生、课上随手玩；手机扫码就能试 | 传静态文件，秒级生效 |
| PWA 安装（辅） | 浏览器「添加到桌面」 | 想留个桌面图标、断网也能玩 | 跟在线版一起更新 |
| Windows 安装包（辅） | 官网「学生作品」卡片下载 | 学校机房、展台、离线场合 | 重新打包 |

**为什么主形态能成立**：项目本来就是纯静态 WebGL（three.js + Vite），构建产物是一堆静态文件；
所有资源地址都按站点根拼（`import.meta.env.BASE_URL`），换到任意子路径都能跑。
官网课件库 `/leqixiang/` 已经是同一套挂法（静态目录 + nginx 挂子路径），运维成本几乎为零。

**为什么还留安装包**：「要离线、要装在展台电脑上、能看源码学习」这三个需求同样成立，
所以安装包和绿色版都做——和官网上的「动物足球」形态对齐，但主入口是在线试玩。

**排行榜**：独立进程 `server/board.js`（零 npm 依赖），用 Docker 跑在 `127.0.0.1:8823`，
由 nginx 反代成同源的 `/zero-api/`。同源就不用跨域，浏览器不会拦。

完整的部署步骤、nginx 片段、验收命令见 [`deploy/DEPLOY-codebn.md`](deploy/DEPLOY-codebn.md)。

---

## 一、这个仓库是什么

这是一个**完整可交付的 Web 项目**：克隆下来装依赖就能跑，构建出静态产物就能部署。仓库内包含：

| 组成 | 说明 |
|---|---|
| 页面与源码 | `index.html` + `src/`，单一入口，Vite 打包，无框架 |
| 静态资源 | `public/`：人形与武器模型（GLB）、照片级 PBR 贴图、行动地图页、运维页 |
| 构建链 | `package.json` + `vite.nohmr.config.js` + `tools/ops_entry.mjs`（构建收尾：首页换成行动地图，游戏本体移到 `/fps/`） |
| 联机服务 | `server/lan.js`：零 npm 依赖，同一端口提供静态站点与 WebSocket 房间中继 |
| 部署配置 | `.github/workflows/pages.yml`（GitHub Pages 自动构建发布） |
| 文档 | 本文件（运行/部署）、`PROJECT-NOTES.md`（原项目设计笔记）、`AGENTS.md`、`PRODUCT.md`、`public/assets/README.md`（素材来源与许可）、`THIRD_PARTY_NOTICES.md`（第三方代码许可） |

**未纳入版本库的内容**：`node_modules/`（依赖，用 `npm ci` 还原）、`dist/`（构建产物，用 `npm run build` 生成）。这两项都是可再生的，因此不入库，避免仓库里存 57 MB 的重复文件。

---

## 二、环境要求

| 项 | 要求 |
|---|---|
| Node.js | `^20.19.0` 或 `>=22.12.0`（见 `package.json` 的 `engines`） |
| 浏览器 | 桌面版 Chrome 或 Edge（需 WebGL2） |
| 显卡 | 独立显卡体验最佳；集成显卡可以运行，但**首次进图需要 30–60 秒**编译着色器 |
| 网络 | 首次 `npm ci` 需要访问 npm registry |

---

## 三、本地运行

```bash
git clone https://github.com/zhaosenlin12-creator/yolo-mini-fps.git
cd yolo-mini-fps
npm ci          # 或 npm install
npm run dev     # 默认 http://localhost:5173
```

打开终端给出的地址，点击「开始实战」逐个区块肃清，或进入「练习场」打靶。开始时默认全屏，`F11` 切换。

- 低配机器：地址后加 `?lite`，例如 `http://localhost:5173/?lite`，用最省的画质配置启动。
- 画质档位：菜单 → 设置 → 低 / 中 / 高 / 超高（默认高）。

### 首次进图慢？让浏览器走 ANGLE Vulkan

Windows 上 Chrome 默认用 Direct3D11 跑 WebGL。这一场有 77 个着色器程序，D3D11 的驱动内部是**一条一条串行编译**的：同一台机器实测编译阶段 24–30 秒，整局启动 40–46 秒。同一张卡、同一份着色器换成 ANGLE Vulkan，驱动真正并行，编译阶段 0.8–1.5 秒，整局启动 5–8 秒，**快 5 倍以上**。

这不是降画质换速度：着色器、贴图、后处理全部是同一份，只是换驱动路径。两个后端各截一张同机位图逐像素比，平均通道差 4.5/255，和同一后端连跑两次的 3.8/255 是同一个量级——差异来自雨滴和敌人所在的动作阶段，不是后端。

仓库根的 `start-game.cmd` 已经写好开关：先 `npm run build`，再双击它。它会起 `server/lan.js`，然后用
`--force_high_performance_gpu --use-angle=vulkan --enable-features=Vulkan`
打开 <http://127.0.0.1:8300/>（战区地图入口）。

Chrome 已经在运行时，新窗口的参数会被旧进程吞掉，所以脚本这时会自动用一份独立的游戏配置（`%LOCALAPPDATA%\DockZeroChrome`）开新窗口——这份配置的存档是独立的。想沿用原来的存档，先关掉所有 Chrome 窗口再双击脚本，它会用平常的配置打开。

想让**普通方式打开的 Chrome** 也走独显（不经过脚本）：Windows 设置 → 系统 → 显示 → 显卡 → 添加 `chrome.exe` → 高性能；或者 NVIDIA 控制面板 → 管理 3D 设置 → 程序设置 → 选 Google Chrome → 高性能 NVIDIA 处理器。Chrome 不会被系统当成游戏自动挑独显，这一步得手动加一次。

加载页最后会依次显示 95%「收尾…」、98%「准备画面…」、100%「进入行动地图…」。98% 那一段是在拍第一帧的阴影图、倒影和模型贴图（独显上 0.2–0.7 秒，核显更久），不是卡死。

手动启动也等价：

```bat
chrome.exe --force_high_performance_gpu --use-angle=vulkan --enable-features=Vulkan http://localhost:8300/
```

直接用普通方式打开、这局检测到走的是 D3D11 时，游戏内会浮一条提示告诉你可以这样提速。驱动不支持 Vulkan 时 Chrome 会自己退回 D3D11，游戏照常能玩，只是加载慢。

**这张机器上的实测（GTX 1060 + Intel UHD 630，1920×1080）**

| 跑在哪 | 画质 | 帧率 |
|---|---|---|
| Chrome 默认（Intel 核显） | 高 | 约 5 帧 |
| Chrome 默认（Intel 核显） | 低 | 约 13 帧 |
| `start-game.cmd`（GTX 1060 + Vulkan） | 高 | 约 45 帧 |
| `start-game.cmd`（GTX 1060 + Vulkan） | 中 | 约 60 帧 |

Chrome 在双显卡机器上默认挑核显，这一场在核显上无论怎么调画质都跑不动，所以进游戏后顶栏会显示「核显 · D3D11」，行动地图上方还有一条醒目提示。换独显后觉得还想更顺，就在行动地图那一页点「画质 → 中」，帧率能到 60 左右。

### 生产构建与预览

```bash
npm run build     # 产物输出到 dist/
npm run preview   # 在本机预览 dist/
```

`npm run build` 实际执行两步：`vite build` 打包（`build`），完成后自动触发 `postbuild` → `node tools/ops_entry.mjs` 调整产物结构——把行动地图页放到 `dist/index.html`，游戏本体放到 `dist/fps/index.html`。两步分开是为了让 `--base` 参数只作用于 `vite build`。

仓库里有**两份**构建产物，资源地址按 base 拼，用错了就是一片 404：

| 目录 | base | 谁在用 |
|---|---|---|
| `dist/` | `/`（裸 `npm run build`）或 `/zero/`（`npm run release:codebn`） | 官网 `codebn.cn/zero/` 的线上产物 |
| `dist-local/` | `/` | 本地 `start-game.cmd` 起的服务，和 Windows 桌面安装包（`npm run release:desktop` 生成） |

本地玩用 `dist-local/`：`start-game.cmd` 会自动构建它，并用 `LAN_ROOT=dist-local` 起服务。

**部署到子路径时**（例如 `https://example.com/yolo-mini-fps/`）必须显式指定 base，否则 `dist/fps/` 里的模块会请求到域名根目录并 404：

```bash
npm run build -- --base=/yolo-mini-fps/
```

> Windows 用 Git Bash 执行上面这条命令时，Git Bash 会把 `/yolo-mini-fps/` 当成本机路径转换（变成 `D:/.../yolo-mini-fps/`）。加 `MSYS_NO_PATHCONV=1` 前缀即可：`MSYS_NO_PATHCONV=1 npm run build -- --base=/yolo-mini-fps/`。PowerShell 与 CMD 无此问题。

---

## 四、局域网联机服务

`server/lan.js` 是零依赖 Node 服务，在**同一端口**上做两件事：发 `dist/` 静态站点，并接受 WebSocket 连接做房间中继。这是获得多人玩法的唯一方式（纯静态托管只有单人）。

```bash
npm run build          # 先有 dist/，服务默认发 dist 目录
node server/lan.js     # 默认 0.0.0.0:8300
```

Windows 也可以直接双击 `start-lan.bat`（会先检查 `dist/index.html` 是否存在）。

启动后终端会打印本机与局域网地址：

```
零号码头 · 局域网服务已启动
  本机打开   http://localhost:8300
  局域网地址 http://192.168.x.x:8300
  静态目录   .../dist
```

同一局域网内的其他机器用「局域网地址」访问即可加入房间。

**环境变量**

| 变量 | 默认值 | 作用 |
|---|---|---|
| `PORT` | `8300` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `LAN_ROOT` | `dist` | 静态根目录 |
| `LAN_MAX` | `8` | 单房间人数上限 |

**健康检查**：`GET /health` 返回 `{"ok":true}`，可直接用于 Nginx / 负载均衡探活。

> 端口被占用时会报 `EADDRINUSE`，换端口即可：`PORT=8311 node server/lan.js`。

---

## 五、页面与路由

| 路径 | 内容 |
|---|---|
| `/` | **行动地图**：选择行动、军械库、角色、联机、设置。默认入口 |
| `/fps/` | **零号码头本体**：游戏主场景 |
| `/ops/hound.html` | 港口猎犬（另一个行动） |
| `/ops/chars.html` | 作战人员库（角色档案） |
| `/ops/skins.html` | 皮肤预览 |
| `/health` | 服务健康检查（仅 `server/lan.js` 提供） |

前端按地址渲染，`server/lan.js` 对未知路径回落到 `index.html`，因此直接访问子路径不会 404。

---

## 六、部署

### 方案 A：静态托管（Cloudflare Pages / Netlify / Vercel / 对象存储）

| 配置项 | 值 |
|---|---|
| 构建命令 | `npm run build` |
| 输出目录 | `dist` |
| Node 版本 | 20.19+ 或 22.12+ |

站点部署在根路径时无需额外参数；部署在子路径时，构建命令改为 `npm run build -- --base=/<子路径>/`。

> 静态托管**只能单人游玩**。多人联机依赖 `server/lan.js` 的 WebSocket 中继，纯静态平台无法提供。

### 方案 B：GitHub Pages（仓库已内置工作流）

1. 仓库 → Settings → Pages → **Source 选择 GitHub Actions**。
2. 向 `main` 推送提交（或在 Actions 页手动触发 `Pages` 工作流）。
3. 工作流会 `npm ci` → `npm run build -- --base="$BASE_PATH/"` → 发布 `dist`，站点点位为 `https://<用户名>.github.io/<仓库名>/`。

`base` 取自 Pages 提供的路径，仓库改名或被 fork 都不用改配置。

> **访问地址必须带仓库名**。GitHub Pages 的项目站点挂在 `/<仓库名>/` 下，`https://<用户名>.github.io/` 本身不属于本仓库，直接访问 `https://<用户名>.github.io/fps/`、`/ops/chars.html` 等都会得到 GitHub 的 404 页。正确写法是把仓库名作为前缀：
>
> - `https://<用户名>.github.io/<仓库名>/` 战区地图（入口）
> - `https://<用户名>.github.io/<仓库名>/fps/` 零号码头本体
> - `https://<用户名>.github.io/<仓库名>/ops/hound.html` 港口猎犬
> - `https://<用户名>.github.io/<仓库名>/ops/chars.html` 作战人员库
>
> 站内跳转（入口页的行动卡、游戏内「战区地图」、各页「返回战区地图」）已按站点根拼接，无需手动改地址。

### 方案 C：自有服务器 / 宝塔 Nginx

推荐做法：**整站反代到 Node 服务**。`server/lan.js` 同端口发静态站点与 WebSocket，页面与中继天然同源，无需改前端代码。

```bash
# 服务器上：装 Node 20.19+ / 22.12+，拉代码，构建，用进程守护启动
npm ci && npm run build
node server/lan.js            # 监听 0.0.0.0:8300
```

```nginx
server {
    listen 80;
    server_name example.com;

    location / {
        proxy_pass http://127.0.0.1:8300;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;      # WebSocket 升级
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 300s;                     # 长连接不要 60 秒断
    }
}
```

若坚持让 Nginx 直接发 `dist/`（性能更好），联机仍然可用，但必须暴露中继端口，并让页面显式指向它：

```nginx
server {
    listen 80;
    server_name example.com;
    root /www/wwwroot/dock-zero/dist;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
}

# 与主站同域名、不同端口，需在防火墙放行 8300
server {
    listen 8300;
    server_name example.com;
    location / {
        proxy_pass http://127.0.0.1:8300;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 300s;
    }
}
```

此时访问地址需带联机参数：`http://example.com/?lan=ws://example.com:8300`。

**联机地址的推导规则**（`src/net/lan.js`）：地址栏有 `?lan=...` 时直接用；页面端口是 `8300` 时用同源；其余情况连「当前主机名 + 8300 端口」，HTTPS 页面自动用 `wss:`。因此 HTTPS 站点必须为 8300 端口配置 TLS（且最好同域），否则浏览器会拦截混合内容。

### 方案 D：官网子路径（codebn.cn/zero）

这是本项目**实际使用的方案**：

```bash
npm run release:codebn     # 构建 + 四项校验 + 打成 tar.gz
```

产物 `release/dock-zero-<日期>-zero.tar.gz` 解到网站根下的 `zero/` 目录即可，
nginx 加一段 `location ^~ /zero/`，排行榜反代成 `location ^~ /zero-api/`。
细节见 [`deploy/DEPLOY-codebn.md`](deploy/DEPLOY-codebn.md)。

另有两个配套产物：

| 命令 | 产物 | 用途 |
|---|---|---|
| `npm run release:desktop` | `release/desktop/DockZero-Setup-1.0.0.exe`、`DockZero-1.0.0-portable.exe` | Windows 安装包与免安装绿色版 |
| `node tools/inject_students_card.mjs --fetch` | `deploy/codebn-site/students.patched.html` | 官网「学生作品」页的收录卡片 |

---

## 七、目录结构

```
.
├── index.html                 # Vite 入口（开发时直接用 /src/main.js）
├── package.json               # 依赖与脚本：dev / build / preview
├── vite.nohmr.config.js       # 验收用配置：关闭热更新
├── start-lan.bat              # Windows 一键启动局域网服务
├── src/
│   ├── main.js                # 启动流程：贴图 → 几何 → GLB → 着色器编译 → 反射探针
│   ├── engine/                # 渲染管线：后处理、TAA、雾、色调映射、GLSL 片段
│   ├── gfx/                   # 程序化贴图、材质、天空、照片贴图接入
│   ├── world/                 # 关卡几何与分区（zones/：堆场、仓库、办公楼、楼顶、街道）
│   ├── game/                  # 游戏逻辑：回合、目标、计分
│   ├── enemies/               # 敌人 AI 与骨架
│   ├── weapons/               # 步枪、爪刀、烟雾弹
│   ├── fx/                    # 雨、火花、烟雾等特效
│   ├── audio/                 # 程序化音效
│   ├── net/                   # 联机客户端与头像
│   ├── meta/                  # 菜单、设置、军械库界面
│   └── ui/                    # tokens.css / hud.css / page.css / meta.css
├── public/
│   ├── assets/                # 动作 GLB、PBR 贴图（清单见 assets/README.md）
│   ├── models/                # 人形、武器、直升机模型
│   └── ops/                   # 行动地图页、角色页、皮肤页、模型查看器
├── server/lan.js              # 静态站点 + WebSocket 房间中继（零依赖）
├── server/board.js            # 全站排行榜服务（零依赖，可 Docker 化）
├── desktop/                   # Electron 外壳：Windows 安装包 / 免安装绿色版
├── deploy/                    # 官网部署文档、nginx 片段、学生作品卡片
├── tools/                     # 构建收尾（ops_entry.mjs）与验收脚本（截图、启动耗时、联机）
├── dev/                       # 开发期校准页（材质、HUD、音频、特效单页调试）
└── docs/images/               # 文档配图
```

---

## 八、联机信令协议

`server/lan.js` 只做文本帧中继，不解析玩法。客户端上行消息：

| 类型 | 字段 | 说明 |
|---|---|---|
| `create` | `name`, `mode`(coop/pvp), `mission` | 建房，返回 `room`（含 5 位房间码） |
| `join` | `name`, `code` | 加入房间，超员返回 `err` |
| `p` | 位置数据 | 位置同步，原样转发给同房其他人 |
| `ev` | 事件数据 | 玩法事件，原样转发 |
| `kills` | `n` | 击杀数，广播给全房 |
| `ready` | `on` | 准备状态 |
| `mode` | `mode` | 仅房主可改 |
| `start` | `mission` | 仅房主可开 |
| `leave` | — | 离开；房主离开时自动移交给下一位 |

下行消息：`welcome`（连接成功，带 id）、`room`（名册）、`start`、`kills`、`gone`、`host`、`err`。房间码字符集去掉了 `0O1IBZ2S58` 等易混字符。

---

## 九、常见问题

**进图很慢？** 正常。进图前要生成 19 套程序化贴图、建关卡几何、读 GLB、编译一百多个着色器。加载页进度条会写明当前步骤（`生成贴图 · wood`、`编译着色器… 已 12 秒`）。集成显卡常见 30–60 秒，独立显卡明显更快。

**画面卡？** 菜单 → 设置里降到「低」，或用 `?lite` 启动。`?lite` 会跳过照片贴图等高开销项。

**页面空白 / 只有黑屏？** 确认浏览器支持 WebGL2（Chrome / Edge 桌面版），并在设置里开启硬件加速。

**访问 `/fps/` 404？** 没有构建产物。先 `npm run build`，再启动服务；`server/lan.js` 在 `dist` 缺失时会直接提示「还没打包」。

**联机连不上？** 多人玩法需要 `server/lan.js` 在运行；静态托管的环境没有中继服务，只能单人。

**改了代码不生效？** 开发态 `npm run dev` 有热更新；生产态需要重新 `npm run build`。浏览器对该项目的 HTML 走 `no-cache`，静态资源走 1 小时缓存，换端口或硬刷新（`Ctrl+Shift+R`）可立即生效。

---

## 十、素材与许可

- 本项目代码采用 **MIT** 许可，见 [LICENSE](LICENSE)。
- 外部素材仅采用 **CC0**：人形动作来自 Mesh2Motion（CC0），5 套 PBR 贴图来自 Poly Haven（CC0）。完整清单、下载日期与核对记录见 [public/assets/README.md](public/assets/README.md)。
- 少数着色器写法来自公开实现（TAA 的 Catmull-Rom 采样、Minimal AgX、Hash without Sine 等），作者与许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 运行时依赖 three.js（MIT）与 Vite（MIT）通过 npm 安装，不入库。

本项目为个人学习案例，非商业用途，不复刻任何现成游戏的地图、角色与美术。

---

## 十一、交付说明

- 上游项目：`cyancity/yolo-mini-fps`（MIT）。
- 本仓库为**完整镜像打包版本**：页面结构、路由（`/`、`/fps/`、`/ops/*`）、玩法功能、联机服务与构建链均保留，未改动业务代码。
- 已在本机完成全链路验收：`npm ci` → `npm run build` → `node server/lan.js` → 浏览器打开 `/`、`/fps/?lite`、`/ops/index.html`，控制台零错误、无 4xx/5xx 请求，游戏 `__dbg.ready` 为真，WebSocket 建房/加入/名册同步正常。
- 已针对**子路径部署**单独验收：按 `--base=/yolo-mini-fps/` 构建后模拟 `/yolo-mini-fps/` 路径访问，入口页与游戏页均零错误、资源无 404。
- 已针对**线上部署**做过浏览器级点击链路验收：从总入口依次选中「港口猎犬／零号码头／作战人员库」三张卡并点「部署」，分别落到 `/ops/hound.html`、`/fps/`、`/ops/chars.html`，标题正确、控制台零报错、无 4xx/5xx；游戏 `__dbg.ready` 为真，游戏内「战区地图」按钮正确回到 `/ops/index.html`；档案页、皮肤页的「返回战区地图」可点且跳转正确。
- 为使子路径部署真正可用，修复了三类原有缺陷：`npm run build -- --base=...` 的参数此前被追加到脚本链末端（未传给 `vite build`），改为 `postbuild` 钩子分离执行；`src/game/plane_model.js` 的模型地址由硬编码 `/models/plane.glb` 改为 `import.meta.env.BASE_URL` 前缀；入口页行动卡、游戏内「战区地图」「选择其他游戏玩」、各页「返回战区地图」共 8 处根绝对链接改为按站点根拼接。根路径部署行为不变，已两套部署分别验收。
- 原项目的设计笔记与技术细节（画面实现、性能取舍、写作过程）保留在 [PROJECT-NOTES.md](PROJECT-NOTES.md)。

### 面向 codebn.cn 上线的补充验收

- **启动耗时**（GTX 1060 + ANGLE Vulkan，1920×1080）：ready 6.2 秒、首帧 145 毫秒、
  前 12 帧 `[145,14,12,10,9,9,11,8]` 毫秒、着色器程序 88 个、控制台零错误。
  加载页 1%→生成贴图、29%→下载照片贴图、72%→布置关卡、74%→烘分区贴图、80%→直升机、
  90%→反射探针、95%→收尾、98%→准备画面、100%→进入行动地图。
- **照片贴图转 WebP**：12 张 1k 贴图 7.45 MB → 2.33 MB（-69%），整包 44.38 MB → 37.5 MB，
  启动网络下载量 9.06 MB → 3.51 MB。**画质未降**：保留原图 ICC 配置文件，
  逐像素平均差 ≤ 3.13/255，画面级差异不高于同版本两次跑的噪声基线
  （对照脚本 `tools/photo_ab.mjs`）。
- **发布包**：`release/dock-zero-20261129-zero.tar.gz`，98 个文件 / 49.1 MB（未压缩），
  sha256 `d617ac058345d21a4e4ea298f2acd7309285926a2b6744e6d96a5d73cad07a4e`。
- **桌面绿色版冷启动**（全新 profile）：boot 6.0 秒、首帧 144 毫秒、
  GPU `ANGLE (NVIDIA, Vulkan 1.4.312 … GeForce GTX 1060)`、88 个程序、控制台零错误。
- **回归测试**：`node server/smoke.mjs` 157 项全过；
  `node tools/ui_check.mjs http://127.0.0.1:8399/zero` 走通
  门户 → 选行动 → 部署 → 游戏内浮层的全链路。
