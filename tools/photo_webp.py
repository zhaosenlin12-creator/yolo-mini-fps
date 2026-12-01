# 把 Poly Haven 的照片贴图从 JPG 转成 WebP：启动时这十几张图要现下载，
# 换格式是上线前能拿到的最大一笔带宽（同一张图，WebP 比高质量 JPG 小三分之二）。
#
# 用法：python tools/photo_webp.py [--q-diff 90] [--q-arm 90] [--q-nor 95] [--check]
#
# 画质约定（AGENTS.md：画质不得降低）：
#   diff（底色，sRGB）      q=90 —— 颜色上 ±1.6/255，肉眼看不出来
#   arm（遮蔽/粗糙/金属）   q=90 —— 都是偏移量，±1.6/255 是 0.6%
#   nor_gl（法线）         q=95 —— 法线最敏感，容差给得最紧（±1.6/255，约 0.6°）
#
# 转换是「有损的二次编码」：原 JPG 本身是 q≈95 的高质量档，转 WebP 后与
# 原图解码像素的差用 --check 打出来（平均误差、>8 的像素占比）。
# 真正的验收是转完之后在游戏里截图比对，见 dev/README.md 的「照片贴图转 WebP」。
#
# 原 JPG 留着不动：它们是 Poly Haven 的原始交付件，重新调质量时从它们再转，
# 也留着出处凭证。构建产物里不带 JPG（见 tools/ops_entry.mjs）。
import argparse
import io
import os
import sys

from PIL import Image
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'public', 'assets', 'tex', 'polyhaven')

# 游戏实际会加载的四套（corrugated_iron_02 没有用上，不转）
SETS = ['asphalt_04', 'concrete_wall_008', 'concrete_floor_damaged_01', 'container_side']
KINDS = ['diff', 'nor_gl', 'arm']

DEFAULT_Q = {'diff': 90, 'arm': 90, 'nor_gl': 95}


def targets():
    for name in SETS:
        for kind in KINDS:
            jpg = os.path.join(SRC, name, f'{name}_{kind}_1k.jpg')
            webp = os.path.join(SRC, name, f'{name}_{kind}_1k.webp')
            if os.path.exists(jpg):
                yield name, kind, jpg, webp


def encode(jpg, webp, q):
    im = Image.open(jpg).convert('RGB')
    # ICC 配置文件要一起带上：Poly Haven 的 container_side 底色带的是自家的
    # container_wall.icm（不是 sRGB），丢了以后浏览器按 sRGB 解，底色整体偏掉
    icc = Image.open(jpg).info.get('icc_profile')
    if icc:
        im.save(webp, 'WEBP', quality=q, method=6, icc_profile=icc)
    else:
        im.save(webp, 'WEBP', quality=q, method=6)
    return im


def check(orig, webp):
    a = np.asarray(orig).astype(np.float32)
    with open(webp, 'rb') as f:
        b = np.asarray(Image.open(io.BytesIO(f.read())).convert('RGB')).astype(np.float32)
    d = np.abs(a - b)
    return {
        'meanAbs': round(float(d.mean()), 2),
        'max': int(d.max()),
        'pctOver8': round(float((d.max(axis=2) > 8).mean() * 100), 2),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--q-diff', type=int, default=DEFAULT_Q['diff'])
    ap.add_argument('--q-arm', type=int, default=DEFAULT_Q['arm'])
    ap.add_argument('--q-nor', type=int, default=DEFAULT_Q['nor_gl'])
    ap.add_argument('--check', action='store_true', help='只对比，不写文件')
    args = ap.parse_args()
    q = {'diff': args.q_diff, 'arm': args.q_arm, 'nor_gl': args.q_nor}

    tot_jpg = tot_webp = 0
    worst_mean = 0.0
    for name, kind, jpg, webp in targets():
        if not args.check:
            orig = encode(jpg, webp, q[kind])
        else:
            orig = Image.open(jpg).convert('RGB')
        with open(webp, 'rb') as f:
            size = len(f.read())
        sj = os.path.getsize(jpg)
        tot_jpg += sj
        tot_webp += size
        diff = check(orig, webp)
        worst_mean = max(worst_mean, diff['meanAbs'])
        print(f"{name}/{kind:6s} q={q[kind]}  {sj/1024:6.0f}KB -> {size/1024:5.0f}KB  "
              f"meanAbs={diff['meanAbs']:5.2f}  max={diff['max']:3d}  >8占比={diff['pctOver8']:5.2f}%")

    print(f"\n合计 {tot_jpg/1024/1024:.2f}MB -> {tot_webp/1024/1024:.2f}MB "
          f"（省 {(tot_jpg-tot_webp)/1024/1024:.2f}MB，{100*(1-tot_webp/tot_jpg):.0f}%）")
    print(f"最差平均误差 {worst_mean}/255")
    if not args.check:
        print('\n接着做两件事：')
        print('  1. src/gfx/photo_tex.js 改成请求 .webp')
        print('  2. 游戏里截图比对（tools/img_diff.mjs），确认画面没有可见变化')
    return 0


if __name__ == '__main__':
    sys.exit(main())
