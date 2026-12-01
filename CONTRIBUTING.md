# 参与零号码头 DOCK ZERO

这是乐启享的公开学生作品项目，欢迎提 issue、提 PR。下面几条约定能让你少走弯路。

## 快速上手

```bash
npm ci
npm run dev          # 开发服务器（带热更新）
npm run build        # 生产构建，产物在 dist/
```

浏览器要能跑 WebGL2。独立显卡体验最好；集成显卡也能跑，只是首次进图编译着色器要 30–60 秒。

## 提交前必须跑过的

```bash
npm run build                      # 构建
node server/smoke.mjs              # 排行榜接口冒烟（157 项）
node tools/verify_dist.mjs         # 产物按子路径挂起来逐条自检
node tools/check_conventions.mjs   # 项目约定（.cmd 的 ASCII/CRLF、路径不写死站点根）
```

CI 跑的就是这四条，改完本地跑一遍能省一轮来回。

## 项目硬约束

这几条写在 `AGENTS.md` 里，是这个项目的技术底线，改动时不要绕过：

- **画质不降**。改动影响画面时，附上前后对比截图；能等价论证（数学等价、像素差 ≤ 噪声基线）也要写清楚。
- **灯固定数量**。灯在启动时一次性建好，闲置时把 `intensity` 设 0，不要增删灯或切 `visible`，否则全部着色器重编译，帧率直接崩。
- **片元着色器最多 16 个纹理单元**（Windows ANGLE 的上限）。带阴影的聚光灯固定 5 盏，分区灯不投影。
- **运行时路径用 `import.meta.env.BASE_URL` 拼**，不要写 `/assets/...` 这种站点根绝对路径。站点要挂在 `codebn.cn/zero/` 这种子路径下，写死了就会 404。
- **`.cmd` / `.bat` 必须是纯 ASCII + CRLF**。cmd.exe 遇到 LF 会跳行，非 ASCII 在部分代码页下会乱码。
- **外部素材只用 CC0 / CC-BY**，来源和许可逐条记进 `public/assets/README.md`；下载文件前先跟负责人确认。

## 代码风格

- 原生 ES 模块，不上 TypeScript、不上 UI 框架（HUD 只是画布上的几个 DOM 节点）。
- 缩进 2 空格，单引号，分号结尾（跟现有文件一致，`.editorconfig` 已经配好）。
- 注释写「为什么」，不写「做了什么」；调试用的接口和验收命令记进 `dev/README.md`。

## 提 PR

1. 从 `main` 切分支：`git checkout -b feat/xxx`。
2. 改动 + 自测，PR 描述里写清楚改了什么、怎么验的（模板在 `.github/pull_request_template.md`）。
3. 等 CI 绿了再合并。

## 报告安全问题

不要开公开 issue。看 [`SECURITY.md`](SECURITY.md)。

