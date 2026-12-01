# 官网「学生作品」页收录零号码头

归属：**AI 四小只**（badge 写「AI 四小只」，署名写「作者：AI四小只」）。

这三处在官网服务器上（`/www/wwwroot/codebn.cn`），正常部署时
`deploy/deploy-codebn.sh` 会一次做完；下面写的是手工做法，方便单独改卡片时参考。

| 要做的 | 文件 |
|---|---|
| 1. 传截图 | `students-assets/beautified/dock-zero/shot-01.webp` `shot-02.webp` `shot-03.webp` → 网站根下同名目录 |
| 2. 传安装包 | `DockZero-Setup-1.0.0.exe` → `/downloads/` |
| 3. 加卡片 | `students.html` 里插入 `students-card.html` 的内容 |

## 第 3 步怎么做

卡片要插在 `st-grid` 里、作者「张旭」的「星图航线」那张**后面**（同一套作品挨在一起）。
脚本的默认锚点就是「星图航线」；找不到时退路是插到学生作品组的末尾。

不想手改的话，用仓库里的脚本自动插（它会拉线上最新的 students.html，插好后写成本地文件，
你确认无误再传上去）：

```bash
node tools/inject_students_card.mjs --fetch --card deploy/codebn-site/students-card.html --out deploy/codebn-site/students.patched.html
```

脚本是幂等的：同一个文件跑两次不会插出两张卡片（会先去掉上一次插的那张）。
插入位置、锚点都能改：

```bash
node tools/inject_students_card.mjs --fetch --anchor "星图航线" --out deploy/codebn-site/students.patched.html
```

改完不用眼睛看，验收脚本会拿线上真实的 CSS 渲染一遍并截图：

```bash
node tools/check_students_card.mjs     # 产出 shots/students-card.png
```

本地 nginx 复刻站点上也能验（截图和安装包都在本地，能连图片一起看）：

```bash
node tools/check_students_card.mjs --url=http://127.0.0.1:8080/students.html
# 产出 shots/students-card-local.png
```

改完检查三处：

1. 卡片出现在「学生作品」列表里，位置和「星图航线」挨着，署名是「作者：AI四小只」
2. 截图三张都能翻（第一张默认显示，箭头和圆点可切）
3. 「打开作品」跳到 `https://codebn.cn/zero/`，「下载安装包」能下到 exe

想快速核对页面里所有卡片的署名和徽章，用：

```bash
node tools/list_students_cards.mjs deploy/codebn-site/students.patched.html
```

## 传完之后的验收

```bash
curl -I https://codebn.cn/students-assets/beautified/dock-zero/shot-01.webp
curl -I https://codebn.cn/downloads/DockZero-Setup-1.0.0.exe
curl -s https://codebn.cn/students.html | grep -c "零号码头"
```

最后一条应该输出 1（作品名在标题里出现一次）。
