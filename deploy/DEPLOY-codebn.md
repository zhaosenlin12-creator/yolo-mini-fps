# 零号码头发布到 codebn.cn

这一份写的是「怎么把游戏挂到官网上去」。先说清楚发布形态，再给步骤。

## 本次发布清单（2026-12-01）

| 交付物 | 位置 | 说明 |
|---|---|---|
| 网页版发布包 | `release/dock-zero-20261201-zero.tar.gz` | 37.5 MB，98 个文件，部署到 `codebn.cn/zero/` |
| 校验文件 | `release/dock-zero-20261201-zero.tar.gz.sha256` | sha256 `8e7f6d97143c29d67e07c2c9b849e3f8862fc19009d574efa876c27e703c86ba` |
| 桌面版 base=/ 包 | `release/dock-zero-20261201-root.tar.gz` | 同一个包的 root 版，给桌面安装包用 |
| Windows 安装包 | `release/desktop/DockZero-Setup-1.0.0.exe` | 132.82 MB |
| Windows 绿色版 | `release/desktop/DockZero-1.0.0-portable.exe` | 124.63 MB，免安装 |
| nginx 片段 | `deploy/nginx.codebn.zero.conf` | 手工合并进宝塔 codebn.cn 的 server 块 |
| 完整 nginx 配置 | `deploy/nginx.codebn.full.conf` | 线上现有配置 + 零号码头，整份粘贴即可 |
| 一键部署脚本 | `deploy/deploy-codebn.sh` | 校验 → 换目录 → 截图 → 安装包 → 插卡片 → 打印验收 |
| 官网卡片 | `deploy/codebn-site/students-card.html` | 署名 AI 四小只，脚本自动插在「星图航线」之后 |
| 卡片截图 | `deploy/codebn-site/students-assets/beautified/dock-zero/shot-0{1,2,3}.webp` | 脚本自动拷到网站根下同名目录 |

本轮实测（GTX 1060 + ANGLE Vulkan，nginx 复刻环境）：

- 启动到可玩 5.0–6.0 秒，首帧 138 ms，88 个着色器程序
- 桌面版冷启动 6.0 秒，GPU `ANGLE (NVIDIA, Vulkan 1.4.312 … GTX 1060)`，0 报错
- 排行榜接口冒烟 157/157
- nginx 复刻 13 条路由状态码全对，浏览器控制台 `errors: []`

## 一、发布形态：在线为主，安装包为辅

| 形态 | 地址 | 给谁用 | 怎么更新 |
|---|---|---|---|
| 在线试玩（主） | `https://codebn.cn/zero/` | 家长、学生、课上随手玩 | 传文件即可，秒级生效 |
| PWA 安装（辅） | 浏览器「添加到桌面」 | 想在电脑上留一个图标、断网也能玩 | 跟在线版一起更新 |
| Windows 安装包（辅） | 官网「学生作品」卡片下载 | 学校机房、展台、要离线的场合 | 重新打包 |

**为什么主形态是在线子路径，不是「源码 + 安装包」：**

这是浏览器游戏，不是桌面游戏。浏览器游戏最大的优势就是「点开就能玩」——不用装、不用配环境、
家长在手机上扫码就能试。官网课件库 `/leqixiang/` 已经是这个挂法（静态目录 + nginx 挂子路径），
零号码头沿用同一套挂载方式，运维成本几乎为零。

「源码 + 安装包」是桌面游戏的常规形态（官网上的「动物足球」就是这种），它解决的是
「要离线、要装在展台电脑上、能看源码学习」的问题。这三个需求对零号码头同样成立，所以
两样都做：**在线是主入口，安装包是补充**，不是二选一。

技术上为什么主形态能成立：这个项目本来就是纯静态 WebGL 游戏（three.js + Vite），
构建产物是一堆静态文件；所有资源地址都按站点根拼（`import.meta.env.BASE_URL`），
换到任意子路径都能跑。GitHub Pages 的项目站点（`/yolo-mini-fps/`）已经验证过这套路径规则，
官网 `/zero/` 是同一套。

### 游戏本体为什么不放 OSS

课件库放 OSS 是对的：课件多、体积大、更新频繁，而且本来就有「下载」属性。
游戏是另一种形态：**一次部署、整包版本、首屏只要 3.7 MB**。

实测（Chrome，禁用缓存，`/zero/fps/` 首屏）：

| 指标 | 数值 |
|---|---|
| 首屏传输量 | 3.7 MB |
| 请求数 | 31 |
| 全包体积 | 49.1 MB / 98 文件（其中 25 个角色模型 40.1 MB，只在人物库按需加载） |

也就是说，真正挡住首屏的只有 3.7 MB。放服务器磁盘：一次 `mv` 原子切换、秒级回滚；
放 OSS：要逐个对象上传、处理强制下载头、补齐 `.webmanifest`/`.glb` 的 MIME、
还得保证 98 个文件同时是同一版本，否则就是线上半新半旧。为了 50 MB 磁盘省这点事，不划算。

以后真遇到服务器带宽瓶颈，再切 OSS/CDN 也不迟：把 `location ^~ /zero/` 里的
`try_files` 换成一条 `proxy_pass` 即可，缓存头和安全头都不用改。切的时候用
`zero/v<日期>/` 版本前缀，上传完再改 `proxy_pass`，还是一条命令原子切换。

## 二、准备

```bash
git clone https://github.com/zhaosenlin12-creator/yolo-mini-fps.git
cd yolo-mini-fps
npm ci
```

打发布包（构建 + 校验 + 打包，一步到位）：

```bash
node tools/release_codebn.mjs --base=/zero/ --board=/zero-api
```

`--board` 用**同源相对地址** `/zero-api`：官网把排行榜反代到同一个域名下，
这样换域名、换端口都不用重新打包，浏览器也不会因为跨域拦请求。
（桌面版不在官网域名下，要指线上服务时传绝对地址 `https://codebn.cn/zero-api`。）

产出：

| 文件 | 用途 |
|---|---|
| `dist/` | 要上传到服务器的那一层文件 |
| `release/dock-zero-<日期>-zero.tar.gz` | 给服务器上传用的包（tar.gz，路径是正斜杠） |
| `release/dock-zero-<日期>-zero.tar.gz.sha256` | 校验用 |

脚本会先做四项校验，任意一项不过就不出包：

1. 入口页和游戏本体都在
2. 产物里没有残留的 `/src/` 源码引用（真构建过，不是把源码传上去了）
3. 资源前缀已经按 `base` 改好
4. HTML 里引用的本地文件都真实存在

### 资源体积（决定了上线后的加载速度）

发布包里**没有 JPG**，照片级贴图全部是 WebP。Poly Haven 的原始交付件是 JPG，
仓库里保留着（`public/assets/tex/polyhaven/**/*.jpg`），转码工具是 `tools/photo_webp.py`。

| | 转码前（JPG） | 转码后（WebP，上线用的） |
|---|---|---|
| 12 张 1k 照片贴图 | 7.45 MB | 2.33 MB（-69%） |
| 整包 `tar.gz` | 44.38 MB | 37.5 MB |
| 启动时网络下载量 | 9.06 MB | 3.51 MB |

转换保留原图的 ICC 配置文件——集装箱那张图的底色偏暖，丢了 ICC 整片画面会偏色
（实测平均差 19/255）。画质没有降低：`tools/photo_ab.mjs` 会做 JPG / WebP 两版对照，
逐像素平均差 ≤ 3.13/255，画面级差异不高于同一版本跑两遍的噪声基线。

`tools/photo_webp.py` 用法：

```bash
python tools/photo_webp.py            # 重新转码（目录写死在脚本里）
python tools/photo_webp.py --check    # 只对比不写文件
```

## 三、服务器上放静态文件

官网根目录是 `/www/wwwroot/codebn.cn`。游戏放在它下面的 `zero/` 里。

> **不要把 tar.gz 直接解压到 `/www/wwwroot/codebn.cn`。**
> 包里第一层就是 `index.html`，直接解压会**覆盖官网首页**。
> 把压缩包放在 `/www/wwwroot/dockzero/` 这种和站点平级的目录（不是站点根），用下面的脚本（它会解到
> `.zero-stage.<pid>` 再整体换到 `zero/`），或者手工解压到一个临时目录再 `mv` 过去。

手工也行，但要先解压到临时目录再换，避免传到一半线上是坏的：

```bash
cd /www/wwwroot/codebn.cn
mkdir -p .zero-stage
tar -xzf /path/to/dock-zero-<日期>-zero.tar.gz -C .zero-stage
mv zero zero.bak.$(date +%Y%m%d%H%M%S) 2>/dev/null || true
mv .zero-stage zero
```

解开后应该直接是 `zero/index.html`、`zero/fps/index.html`、`zero/assets/`、`zero/models/`。

推荐用一键脚本。它会把游戏、官网卡片、三张截图、安装包一次做完：

```bash
bash deploy/deploy-codebn.sh /path/to/dock-zero-<日期>-zero.tar.gz
```

脚本做的事：

1. 校验 `.sha256`
2. 解到临时目录，确认 `index.html` 和 `fps/index.html` 都在
3. 整体换掉 `zero/`，旧的改名成 `zero.bak.<时间戳>`
4. 把三张截图放到 `students-assets/beautified/dock-zero/`
5. 把同目录（或 `release/desktop/`）里的 `DockZero-*.exe` 放到 `downloads/`
6. 给 `students.html` 插卡片，先备份成 `students.html.bak.<时间戳>`，重复执行不会插两张

只换游戏、不动官网页面：加 `--skip-cards`。先看计划不落盘：加 `--dry-run`。
安装包不在默认位置时用 `--installer=/path/to/DockZero-Setup-1.0.0.exe`。

它不会碰官网其它目录。回滚就把 `zero.bak.<时间戳>` 改回 `zero/`。

## 四、排行榜服务

排行榜是独立进程（`server/`，零 npm 依赖，只用 Node 内置模块），和静态站点分开跑。

```bash
cd /path/to/yolo-mini-fps/server
docker compose up -d --build
docker compose ps
```

容器只绑 `127.0.0.1:8823`，数据在命名卷 `dockzero-board-data` 里，密钥首次启动生成在卷里。
`TRUST_PROXY=1` 让限流按真实玩家 IP 算（反代会写 `X-Forwarded-For`）。

本机不想装 Docker 也能直接跑：

```bash
cd server && HOST=127.0.0.1 PORT=8823 node board.js
```

（这样没有容器隔离，但功能一样。正式上线建议用 Docker。）

## 五、Nginx

两种做法，二选一：

| 做法 | 用哪个文件 | 适合 |
|---|---|---|
| 整份替换 | `deploy/nginx.codebn.full.conf` | 一次搞定：这就是 codebn.cn 当前完整配置 + 零号码头，宝塔里全选粘贴即可 |
| 只加片段 | `deploy/nginx.codebn.zero.conf` | 以后还要自己改 nginx：只把那一段贴到 `location /` 前面 |

`nginx.codebn.full.conf` 是从线上当前配置原样复制、只在 `location /` 前插入零号码头那一段生成的，
课件库、SSL、证书校验、error_page 都没有动。用整份替换时，先确认线上的 `server` 块和这份一致
（配置被人改过就先看 diff），改完先 `nginx -t`，通过了再 `nginx -s reload`。

不管用哪种，合并后都要确认：

- `well-known` 证书校验的 include 还在
- `error_page 497` 还在
- 课件库那三段 `/leqixiang/` 还在
- 零号码头这一段在 `location /` **之前**

零号码头这一段自带的安全头（HSTS / X-Frame-Options / Referrer-Policy / Permissions-Policy）
和 server 段保持一致。因为 nginx 的 `add_header` 只要在 location 里写了一条，server 段的就
不再继承，所以这一段把五条全写了一遍；下面按目录分的缓存子 location 没有再写 `add_header`，
安全头会照常继承。

缓存策略：

| 路径 | Cache-Control | 原因 |
|---|---|---|
| `/zero/assets/` `/zero/models/` `/zero/icons/` | `max-age=2592000` | 文件名带内容哈希或固定不变 |
| `/zero/`、`/zero/fps/`、`/zero/ops/` 的 HTML、`sw.js` | `no-cache` | 更新要立刻生效 |
| `/zero/board.config.json` | `no-cache` | 排行榜地址运行时可改 |
| `/zero/manifest.webmanifest` | `no-cache` + `application/manifest+json` | 浏览器对 manifest MIME 有要求 |

### 为什么片段里到处是 `^~`

官网现有的静态规则是**正则** location（`location ~* \.html$`、
`location ~* \.(css|js|webp…)$`）。nginx 里正则的优先级高于普通前缀 location：
不加 `^~`，`/zero/assets/index-xxx.js` 会被那条正则接走，而它找的是**站点根**下的同名路径
—— 全部 404。`^~` 的意思是「这一整棵子树按前缀匹配，不再看正则」。

### 上服务器之前，先在本地按同一套规则演一遍

这台机器上有 `C:\kaifa\nginx-test`，里面是一份 nginx 1.26 和宝塔配置的复刻
（`stub/` 下是证书校验、rewrite、PHP 的空壳 include）。
把官网仓库 `nginx.bt-full.conf` 的规则照抄进去，再 `include` 本仓库那份
`deploy/nginx.codebn.zero.conf`（原样，一个字不改），然后：

```bash
# 1. 把产物摆成官网根目录下的样子
mkdir -p C:/kaifa/nginx-test/site/zero
tar -xzf release/dock-zero-<日期>-zero.tar.gz -C C:/kaifa/nginx-test/site/zero

# 2. 起 nginx（端口 8080，站点根指向上面那个 site）
C:/kaifa/nginx-test/nginx-1.26.3/nginx.exe -p C:/kaifa/nginx-test/nginx-1.26.3 \
  -c conf/nginx-zero-test.conf

# 3. 起排行榜服务（容器只绑 127.0.0.1:8823，nginx 反代成同源的 /zero-api/）
cd server && HOST=127.0.0.1 PORT=8823 node board.js

# 4. 用浏览器走一遍全链路
node tools/ui_check.mjs http://127.0.0.1:8080/zero

# 5. 产物自检（状态码、MIME、404 行为、引用完整性）
node tools/verify_dist.mjs --dir=dist --prefix=zero
```

这一套跑通的实测结果（宝塔真实规则 + 本仓库片段，零改动）：

| 检查 | 结果 |
|---|---|
| `/zero/`、`/zero/fps/`、`/zero/ops/` | 200，HTML |
| `/zero/manifest.webmanifest` | 200，`application/manifest+json` |
| `/zero/assets/*.js` | 200，`application/javascript`，gzip 后 700 KB → 290 KB |
| `/zero/assets/tex/polyhaven/*.webp` | 200，`image/webp` |
| `/zero/assets/nope.js`（故意写错） | **404**（不是 200 的 HTML） |
| `/zero`（不带斜杠） | 301 → `/zero/` |
| `/zero-api/health` | 200 `{"ok":true}` |
| `/zero-api/v1/board?round=1` | 200 |
| 门户 → 选行动 → 部署 → 游戏内浮层 | 全通，**控制台零报错** |
| 游戏内 GPU | `ANGLE (NVIDIA, Vulkan 1.4.312 … GTX 1060)`，角标「独显 · VULKAN」 |

## 六、验收

```bash
curl -I https://codebn.cn/zero/
curl -I https://codebn.cn/zero/fps/
curl -I https://codebn.cn/zero/manifest.webmanifest
curl -I https://codebn.cn/zero/assets/tex/polyhaven/asphalt_04/asphalt_04_diff_1k.webp
curl -s https://codebn.cn/zero-api/health
curl -X POST https://codebn.cn/zero-api/v1/runs -H 'content-type: application/json' -d '{}'
curl -s 'https://codebn.cn/zero-api/v1/board?round=1'
```

预期：`/zero/` 200、照片贴图 200 且 `content-type: image/webp`、
`/zero-api/health` 返回 `{"ok":true}`、榜单接口返回榜单结构。

再确认缓存头对不对（资源要能长期缓存，入口页不能）：

```bash
curl -sI https://codebn.cn/zero/assets/index-xxxx.js | grep -i cache-control   # immutable
curl -sI https://codebn.cn/zero/fps/index.html | grep -i cache-control        # no-cache
```

再从别的机器用手机流量打开一次 `https://codebn.cn/zero/`，看加载条是不是几秒就走完
（本机回环跑不出来真实的带宽差别，这一项只能这样看）。

本地也能先演练一遍（复现线上同样的子路径挂法）：

```bash
node tools/serve_dist.mjs --port=8399        # 打开 http://127.0.0.1:8399/zero/
node tools/ui_check.mjs http://127.0.0.1:8399/zero   # 门户 → 选行动 → 部署 → 进游戏，全链路
node tools/perf_boot.mjs http://127.0.0.1:8399/zero/fps/   # 启动耗时和前 12 帧
```

## 七、官网「学生作品」卡片

官网的「学生作品」页是 `/students.html`，卡片长这样（照现有卡片的结构写，别另起一套样式）：

- 「打开作品」指向 `https://codebn.cn/zero/`
- 截图放 `/students-assets/beautified/dock-zero/shot-01.webp` 等
- 「下载安装包」指向 `/downloads/DockZero-Setup-1.0.0.exe`
- **归属写 AI 四小只**：徽章 `AI 四小只`，署名 `作者：AI四小只`

这三处已经并进 `deploy-codebn.sh` 的第 4、5、6 步，正常部署不用单独做了。
只有想手工改页面时，才需要下面这套离线流程：

`students.patched.html` 是脚本从线上最新的 `students.html` 插好卡片生成的，
卡片插在作者「张旭」的「星图航线」之后。重新生成：

```bash
node tools/inject_students_card.mjs --fetch --card deploy/codebn-site/students-card.html \
  --out deploy/codebn-site/students.patched.html
node tools/check_students_card.mjs     # 用线上 CSS 渲染一遍并截图验收
```

脚本是幂等的（跑两次不会插出两张），改动卡片模板后重跑即可。


## 八、Windows 安装包（桌面版）

```bash
npm --prefix desktop install        # 第一次才需要
npm run release:desktop             # 构建前端产物 + 校验 + 打包安装包
```

产物在 `release/desktop/`：

| 文件 | 说明 |
|---|---|
| `DockZero-Setup-1.0.0.exe` | 安装包（可改安装目录、建桌面快捷方式） |
| `DockZero-1.0.0-portable.exe` | 免安装绿色版，双击即用 |

桌面版默认走 ANGLE Vulkan 并强制高性能显卡（`--force_high_performance_gpu`），
所以在双显卡的机器上不会像普通 Chrome 那样落到核显上；菜单「设置」里可以切回 Direct3D11。
桌面版用 `base=/` 构建，并在本机起一个静态服务（`127.0.0.1` + 随机端口）来加载，
路径规则和线上完全一致，不会有 `file://` 下资源全 404 的问题。

打完包可以自动验一遍（起一个临时端口，开全新 profile 量启动耗时和 GPU 后端）：

```bash
node tools/desktop_check.mjs --exe="release/desktop/DockZero-1.0.0-portable.exe" --port=9401 --fresh
```

## 九、回滚

静态站点：把 `zero/` 换回上一份发布包即可（发布包带日期，服务器上留一份上一版）。

排行榜：数据在 Docker 卷里，回滚代码不影响成绩。

```bash
docker compose down      # 不加 -v，数据卷保留
```
