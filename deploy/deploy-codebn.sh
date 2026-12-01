#!/usr/bin/env bash
# 零号码头一键部署：游戏本体 + 官网卡片 + 三张截图 + 安装包。
#
# 用法（在服务器上，官网根目录默认 /www/wwwroot/codebn.cn）：
#   bash deploy-codebn.sh /path/to/dock-zero-<日期>-zero.tar.gz
#
# 常用参数：
#   --site-root=DIR      官网根目录（也可以用环境变量 SITE_ROOT）
#   --installer=FILE     指定安装包，可写多次；不写就自动找同目录/上级的 DockZero-*.exe
#   --skip-cards         只换游戏，不动 students.html / 截图 / 安装包
#   --dry-run            只打印计划，不落盘
#
# 脚本只动这几个位置，不会碰官网其它目录：
#   <站点>/zero/                                整个换掉（旧的改名成 zero.bak.<时间> 留着回滚）
#   <站点>/students-assets/beautified/dock-zero/  三张截图
#   <站点>/downloads/DockZero-*.exe               安装包
#   <站点>/students.html                          插一张卡（先备份再改，重复执行不会插两张）
#
# 还有两件只能你在宝塔做一次的事（脚本最后会打印具体位置）：
#   1. 把 nginx.codebn.zero.conf 里的 location 合并进 codebn.cn 的 server 块
#   2. 排行榜服务 server/ 用 docker compose 起来（见 DEPLOY-codebn.md）

set -euo pipefail

SITE_ROOT="${SITE_ROOT:-/www/wwwroot/codebn.cn}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG=""
SKIP_CARDS=0
DRY_RUN=0
INSTALLERS=()

usage() {
  cat <<'EOF'
用法：bash deploy-codebn.sh <发布包 tar.gz> [选项]

  --site-root=DIR    官网根目录，默认 /www/wwwroot/codebn.cn
  --installer=FILE   安装包路径，可以写多次；默认自动找同目录和 release/desktop
  --skip-cards       只部署游戏本体
  --dry-run          只检查、不落盘
  -h, --help         显示这段帮助
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --site-root=*) SITE_ROOT="${1#*=}" ;;
    --installer=*) INSTALLERS+=("${1#*=}") ;;
    --skip-cards) SKIP_CARDS=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) usage; exit 0 ;;
    -*)
      echo "未知参数：$1" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [ -z "$PKG" ]; then
        PKG="$1"
      else
        echo "多余的参数：$1" >&2
        exit 2
      fi
      ;;
  esac
  shift
done

if [ -z "$PKG" ]; then
  usage >&2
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

STAMP="$(date +%Y%m%d%H%M%S)"
run() {
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '  [dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

# 截图和卡片模板：仓库里在 deploy/codebn-site/，发布包里在 site/。
PLUGIN_DIR=""
for d in "$REPO_DIR/codebn-site" "$REPO_DIR/../site"; do
  if [ -d "$d" ]; then
    PLUGIN_DIR="$(cd "$d" && pwd)"
    break
  fi
done
SHOTS_DIR=""
if [ -n "$PLUGIN_DIR" ] && [ -d "$PLUGIN_DIR/students-assets/beautified/dock-zero" ]; then
  SHOTS_DIR="$PLUGIN_DIR/students-assets/beautified/dock-zero"
fi
CARD_FILE=""
if [ -n "$PLUGIN_DIR" ] && [ -f "$PLUGIN_DIR/students-card.html" ]; then
  CARD_FILE="$PLUGIN_DIR/students-card.html"
fi

echo "== 1/6 校验发布包 =="
if [ -f "$PKG.sha256" ]; then
  (cd "$(dirname "$PKG")" && sha256sum -c "$(basename "$PKG").sha256")
else
  echo "（没有 .sha256 文件，跳过校验）"
fi

echo "== 2/6 解到临时目录 =="
STAGE="$SITE_ROOT/.zero-stage.$$"
echo "  $PKG → $STAGE"
if [ "$DRY_RUN" -eq 1 ]; then
  echo "  [dry-run] 解包并检查 index.html / fps/index.html"
else
  rm -rf "$STAGE"
  mkdir -p "$STAGE"
  tar -xzf "$PKG" -C "$STAGE"
  if [ ! -f "$STAGE/index.html" ] || [ ! -f "$STAGE/fps/index.html" ]; then
    echo "解出来的东西不对（缺 index.html 或 fps/index.html），已清理" >&2
    rm -rf "$STAGE"
    exit 1
  fi
  echo "  文件数：$(find "$STAGE" -type f | wc -l)"
  echo "  体积：$(du -sh "$STAGE" | cut -f1)"
  # 发布包是在 Windows 上打的，解出来常带 666；收成 644/755，
  # 由 root 部署时顺手把归属给 www，宝塔文件管理器和 nginx 都不用再折腾。
  find "$STAGE" -type d -exec chmod 755 {} +
  find "$STAGE" -type f -exec chmod 644 {} +
  # 归属跟着站点根目录走：codebn.cn 用 game 部署就还给 game，
  # 不要写死 www，否则宝塔里会用 game 身份改不动文件。
  if [ "$(id -u)" -eq 0 ]; then
    SITE_OWNER="$(stat -c '%U:%G' "$SITE_ROOT" 2>/dev/null || true)"
    if [ -n "$SITE_OWNER" ] && [ "$SITE_OWNER" != "root:root" ]; then
      chown -R "$SITE_OWNER" "$STAGE"
    elif id www >/dev/null 2>&1; then
      chown -R www:www "$STAGE"
    fi
  fi
fi

echo "== 3/6 换到线上目录 =="
if [ "$DRY_RUN" -eq 1 ]; then
  echo "  [dry-run] $SITE_ROOT/zero → $SITE_ROOT/zero.bak.$STAMP"
  echo "  [dry-run] $STAGE → $SITE_ROOT/zero"
else
  if [ -d "$SITE_ROOT/zero" ]; then
    mv "$SITE_ROOT/zero" "$SITE_ROOT/zero.bak.$STAMP"
    echo "  旧版本已备份：zero.bak.$STAMP"
  fi
  mv "$STAGE" "$SITE_ROOT/zero"
  echo "  已就位：$SITE_ROOT/zero"
fi

if [ "$SKIP_CARDS" -eq 1 ]; then
  echo "== 4-6/6 跳过官网卡片（--skip-cards） =="
else
  echo "== 4/6 截图 =="
  if [ -z "$SHOTS_DIR" ]; then
    echo "  没找到三张截图，跳过（游戏本体已部署）" >&2
  else
    DEST="$SITE_ROOT/students-assets/beautified/dock-zero"
    run mkdir -p "$DEST"
    for f in "$SHOTS_DIR"/*.webp; do
      run cp -f "$f" "$DEST/"
    done
    echo "  → students-assets/beautified/dock-zero/（$(ls "$SHOTS_DIR"/*.webp | wc -l) 张）"
  fi

  echo "== 5/6 安装包 =="
  PKG_LIST=()
  if [ "${#INSTALLERS[@]}" -gt 0 ]; then
    PKG_LIST+=("${INSTALLERS[@]}")
  fi
  if [ "${#PKG_LIST[@]}" -eq 0 ]; then
    for f in "$REPO_DIR"/../DockZero-Setup-*.exe "$REPO_DIR"/../DockZero-*-portable.exe "$REPO_DIR"/../release/desktop/DockZero-*.exe; do
      if [ -f "$f" ]; then
        PKG_LIST+=("$f")
      fi
    done
  fi
  if [ "${#PKG_LIST[@]}" -eq 0 ]; then
    echo "  没找到 DockZero-*.exe，跳过（网页版不受影响）" >&2
  else
    DEST="$SITE_ROOT/downloads"
    run mkdir -p "$DEST"
    for f in "${PKG_LIST[@]}"; do
      if [ ! -f "$f" ]; then
        echo "  安装包不存在：$f" >&2
        continue
      fi
      run cp -f "$f" "$DEST/"
      echo "  → downloads/$(basename "$f")（$(du -h "$f" | cut -f1)）"
    done
  fi

  echo "== 6/6 官网学生作品页 =="
  PAGE="$SITE_ROOT/students.html"
  if [ ! -f "$PAGE" ]; then
    echo "  没有 $PAGE，跳过卡片" >&2
  elif [ -z "$CARD_FILE" ]; then
    echo "  没找到 students-card.html，跳过卡片" >&2
  elif ! command -v perl >/dev/null 2>&1; then
    echo "  这台机器没有 perl，没法安全改 students.html；可以用 site/students.patched.html 手工对比" >&2
  else
    SCRIPT_FILE="$(mktemp)"
    cat > "$SCRIPT_FILE" <<'PERL'
use strict;
use warnings;
use utf8;
binmode STDIN, ':encoding(UTF-8)';
binmode STDOUT, ':encoding(UTF-8)';

my $card_file = shift @ARGV or die "missing card file\n";
open my $cf, '<:encoding(UTF-8)', $card_file or die "cannot open $card_file: $!\n";
my $card = do { local $/; <$cf> };
close $cf;
$card =~ s/^<!--.*?-->\s*//s;
$card =~ s/^\s+|\s+$//g;
die "card template is wrong\n" unless $card =~ /aria-label="零号码头 DOCK ZERO"/;

my $title = '零号码头 DOCK ZERO';
local $/;
my $html = <STDIN>;
my $removed = 0;
$removed++ while $html =~ s/[ \t]*<article class="st-card[^"]*"[^>]*aria-label="\Q$title\E".*?<\/article>\r?\n?//s;

my $at = -1;
my $anchor = index($html, 'aria-label="星图航线"');
if ($anchor >= 0) {
  my $end = index($html, '</article>', $anchor);
  $at = $end + length('</article>') if $end >= 0;
}
if ($at < 0) {
  my $sec = index($html, 'id="students"');
  if ($sec >= 0) {
    my $secend = index($html, '</section>', $sec);
    my $scope = $secend < 0 ? substr($html, $sec) : substr($html, $sec, $secend - $sec);
    my $last = rindex($scope, '</article>');
    $at = $sec + $last + length('</article>') if $last >= 0;
  }
}
die "no insertion point in students.html\n" if $at < 0;

$html = substr($html, 0, $at) . "\n" . $card . substr($html, $at);
my $count = () = $html =~ /aria-label="\Q$title\E"/g;
die "expected 1 card, got $count\n" if $count != 1;
print $html;
PERL
    TMP_PAGE="$(mktemp)"
    if perl "$SCRIPT_FILE" "$CARD_FILE" < "$PAGE" > "$TMP_PAGE"; then
      if [ "$DRY_RUN" -eq 1 ]; then
        echo "  [dry-run] students.html 可正常注入，未写入"
        rm -f "$TMP_PAGE"
      else
        cp -p "$PAGE" "$PAGE.bak.$STAMP"
        mv "$TMP_PAGE" "$PAGE"
        # mktemp 是 600；nginx 子进程读不到，统一改回 644
        chmod 644 "$PAGE"
        echo "  已插入卡片；原文件备份为 students.html.bak.$STAMP"
      fi
    else
      echo "  注入失败，students.html 保持原样" >&2
      rm -f "$TMP_PAGE"
    fi
    rm -f "$SCRIPT_FILE"
  fi
fi

echo
echo "== 部署完成 =="
echo "还有两件只能你在宝塔做（各一次）："
echo "  1) 把 $REPO_DIR/nginx.codebn.zero.conf 里的 location 合并进 codebn.cn 的 server 块，"
echo "     然后 nginx -t && nginx -s reload"
echo "  2) 排行榜：cd server && docker compose up -d --build"
echo
echo "本机验收（不依赖域名和证书）："
for p in /zero/ /zero/fps/ /zero/manifest.webmanifest /zero/board.config.json; do
  printf '  %-34s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "http://127.0.0.1$p" || echo 失败)"
done
printf '  %-34s %s\n' "/zero-api/health" "$(curl -s http://127.0.0.1:8823/health || echo '排行榜没起来（先做上面第 2 件）')"
printf '  %-34s %s\n' "/students.html" "$(curl -s http://127.0.0.1/students.html | grep -c '零号码头' || true) 处提到零号码头"
echo
echo "外网验收："
cat <<'EOF'
  curl -I https://codebn.cn/zero/
  curl -I https://codebn.cn/zero/fps/
  curl -I https://codebn.cn/students-assets/beautified/dock-zero/shot-01.webp
  curl -I https://codebn.cn/downloads/DockZero-Setup-1.0.0.exe
  curl -s  https://codebn.cn/zero-api/health
EOF

