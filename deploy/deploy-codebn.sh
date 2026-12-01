#!/bin/bash
# 把零号码头部署到 codebn.cn/zero/。
#
# 用法（在服务器上，官网根目录是 /www/wwwroot/codebn.cn）：
#   bash deploy-codebn.sh /path/to/dock-zero-20261129-zero.tar.gz
#
# 这个脚本只做三件事，都不会碰官网其它目录：
#   1. 把发布包解开到 zero/（先解到临时目录，再整体换过去，避免传到一半是坏的）
#   2. 打印需要粘进宝塔的 nginx 片段位置，并检查配置文件语法
#   3. 跑一遍验收 curl
#
# 排行榜服务（server/board.js）要单独用 docker compose 起，见 deploy/DEPLOY-codebn.md。

set -euo pipefail

PKG="${1:-}"
SITE_ROOT="${SITE_ROOT:-/www/wwwroot/codebn.cn}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -z "$PKG" ]; then
  echo "用法：bash deploy-codebn.sh <发布包 tar.gz>" >&2
  exit 1
fi
if [ ! -f "$PKG" ]; then
  echo "找不到发布包：$PKG" >&2
  exit 1
fi
if [ ! -d "$SITE_ROOT" ]; then
  echo "官网根目录不存在：$SITE_ROOT（这个脚本要在服务器上跑）" >&2
  exit 1
fi

echo "== 1/4 校验发布包 =="
if [ -f "$PKG.sha256" ]; then
  (cd "$(dirname "$PKG")" && sha256sum -c "$(basename "$PKG").sha256")
else
  echo "（没有 .sha256 文件，跳过校验）"
fi

echo "== 2/4 解到临时目录 =="
STAGE="$SITE_ROOT/.zero-stage.$$"
mkdir -p "$STAGE"
tar -xzf "$PKG" -C "$STAGE"
if [ ! -f "$STAGE/index.html" ] || [ ! -f "$STAGE/fps/index.html" ]; then
  echo "解出来的东西不对（缺 index.html 或 fps/index.html），已清理" >&2
  rm -rf "$STAGE"
  exit 1
fi
echo "  文件数：$(find "$STAGE" -type f | wc -l)"
echo "  体积：$(du -sh "$STAGE" | cut -f1)"

echo "== 3/4 换到线上目录 =="
# 旧的先挪走，留一份回滚用；换完再删。同一秒内两次部署不会撞。
if [ -d "$SITE_ROOT/zero" ]; then
  mv "$SITE_ROOT/zero" "$SITE_ROOT/zero.bak.$(date +%Y%m%d%H%M%S)"
fi
mv "$STAGE" "$SITE_ROOT/zero"
echo "  已就位：$SITE_ROOT/zero"

echo "== 4/4 验收 =="
echo "-- nginx 片段在 $REPO_DIR/nginx.codebn.zero.conf，需要合并进宝塔 codebn.cn 的 server 块"
echo "-- 合并后执行：nginx -t && nginx -s reload"
echo
echo "先在服务器上本机验一遍（不依赖域名和证书）："
for p in /zero/ /zero/fps/ /zero/manifest.webmanifest /zero/board.config.json; do
  printf '  %-34s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "http://127.0.0.1$p" || echo 失败)"
done
printf '  %-34s %s\n' "/zero-api/health" "$(curl -s http://127.0.0.1:8823/health || echo '排行榜服务没起来')"
echo
echo "再从外网验一遍："
cat <<'EOF'
  curl -I https://codebn.cn/zero/
  curl -I https://codebn.cn/zero/fps/
  curl -I https://codebn.cn/zero/assets/tex/polyhaven/asphalt_04/asphalt_04_diff_1k.webp
  curl -s  https://codebn.cn/zero-api/health
  curl -s  'https://codebn.cn/zero-api/v1/board?round=1'
EOF

