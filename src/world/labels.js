import * as THREE from 'three';
import { corrugated } from '../gfx/geo.js';

// 所有喷字、标牌都画进同一张图集，贴花合并成一个网格
//
// 排布用天际线（skyline）：一条从左到右的轮廓线，记着每一段的「已经用到多深」。
// 放一个标签时找一段顶边最低、且放得下的位置放进去，再把轮廓线抬起来。
// 原来是一排一排地排（每排的高度取排里最高的那个），排到一半的地方全空着：
// 4096×4096 的图集只用了 49.8% 的面积，街区的招牌、涂鸦、路牌有 19 个没画出来。
export class LabelAtlas {
  constructor(width = 4096, height = 2048) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    // 轮廓线：segs 是一串 { x, w, y }，y 是这一段已经用到多深（画布坐标，y 往下）
    this.segs = [{ x: 2, w: width - 2, y: 2 }];
    this.cache = new Map();
    this.dropped = []; // 放不下的标签（记下来：招牌画不出来就是画面少了一样东西）
    this.area = 0; // 已经用掉的像素面积
    this.material = new THREE.MeshStandardMaterial({
      transparent: true, depthWrite: false, roughness: 0.55, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
  }

  // 区间 [x, x+w) 上的最深位置（这一段已经用到多深）
  depthAt(x, w) {
    const end = x + w;
    let y = 0;
    for (const s of this.segs) {
      if (s.x >= end) break;
      if (s.x + s.w <= x) continue;
      if (s.y > y) y = s.y;
    }
    return y;
  }

  // 找位置：先要浅（y 小），一样浅就要靠左
  findSpot(w, h) {
    let best = null;
    for (const s of this.segs) {
      const x = s.x;
      if (x + w + 2 > this.width) break;
      const y = this.depthAt(x, w);
      if (y + h + 2 > this.height) continue;
      if (!best || y < best.y) best = { x, y };
    }
    return best;
  }

  // 把 [x0, x1) 这段的轮廓抬到 top
  place(x0, x1, top) {
    const next = [];
    for (const s of this.segs) {
      const sEnd = s.x + s.w;
      if (sEnd <= x0 || s.x >= x1) { next.push(s); continue; }
      if (s.x < x0) next.push({ x: s.x, y: s.y, w: x0 - s.x });
      if (sEnd > x1) next.push({ x: x1, y: s.y, w: sEnd - x1 });
    }
    next.push({ x: x0, y: top, w: x1 - x0 });
    next.sort((a, b) => a.x - b.x);
    this.segs = next;
  }

  // draw(ctx, w, h) 在区域内作画；返回 UV 矩形 [u0, v0, u1, v1]
  // tag 只用来报错时说明是哪个标签放不下
  add(w, h, draw, tag = '') {
    const spot = this.findSpot(w, h);
    if (!spot) {
      this.dropped.push({ tag, w, h });
      console.warn(`[labels] 图集放不下了：${tag || '(无名)'} ${w}×${h}`);
      return [0, 0, 0.01, 0.01];
    }
    const { x, y } = spot;
    this.area += w * h;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    draw(ctx, w, h);
    ctx.restore();
    const sw = this.width, sh = this.height;
    const rect = [x / sw, 1 - (y + h) / sh, (x + w) / sw, 1 - y / sh];
    // 往右留 8 像素：图集开 mipmap，挨太近的标签在远处会互相渗
    const x1 = Math.min(this.width, x + w + 8);
    this.place(x, x1, Math.max(y + h, this.depthAt(x, x1 - x)));
    return rect;
  }

  // 同一个 key 只画一次（公司名、铭牌这类重复用的标签）
  cached(key, w, h, draw) {
    if (!this.cache.has(key)) this.cache.set(key, this.add(w, h, draw, key));
    return this.cache.get(key);
  }

  finish() {
    const t = new THREE.CanvasTexture(this.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    this.material.map = t;
    this.material.needsUpdate = true;
  }
}

function remapUV(geo, rect, w, h, tile) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = (uv.getX(i) * tile) / w, v = (uv.getY(i) * tile) / h;
    uv.setXY(i, rect[0] + u * (rect[2] - rect[0]), rect[1] + v * (rect[3] - rect[1]));
  }
  return geo;
}

// 平面贴花，原点在左下角，朝 +Z
export function decalQuad(w, h, rect) {
  const g = new THREE.PlaneGeometry(w, h);
  g.translate(w / 2, h / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, rect[0] + uv.getX(i) * (rect[2] - rect[0]), rect[1] + uv.getY(i) * (rect[3] - rect[1]));
  }
  return g;
}

// 贴在波纹板上的贴花：用同一套波纹轮廓，宽度取整到波距
export function decalCorrugated(w, h, rect, pitch, depth) {
  const n = Math.max(1, Math.round(w / pitch));
  const g = corrugated(n * pitch, h, { pitch, depth, tile: 1 });
  return remapUV(g, rect, n * pitch, h, 1);
}

// 作旧：随机擦掉一些小块，像掉漆
export function distress(ctx, w, h, rand, amount = 0.5) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const n = Math.floor((w * h) / 900 * amount);
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = 0.25 + rand() * 0.6;
    const r = 1 + rand() * rand() * 7;
    ctx.beginPath();
    ctx.ellipse(rand() * w, rand() * h, r, r * (0.4 + rand()), rand() * 3.14, 0, 6.283);
    ctx.fill();
  }
  ctx.restore();
}

// mulberry32，Tommy Ettinger，公有领域
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const STENCIL_FONT = '"Bahnschrift", "DIN Alternate", "Arial Narrow", "Segoe UI", sans-serif';
