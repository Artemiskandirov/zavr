// Завр из сетки Meshy: материалы по участкам, отделение шляпы/ключа/сундука, веса скелета растеканием.
// node build.mjs dec.glb out.glb front.bmp back.bmp left.bmp right.bmp
// dec.glb — результат decimate.mjs (облегчённая сетка). Картинки — референсы (BMP 24 бит).
import { readFileSync } from 'node:fs';
import { readGLB, writeGLB } from './glb.mjs';

const [, , meshPath, outPath, ...bmps] = process.argv;
const g = readGLB(meshPath), P0 = g.POSITION, I0 = g.index, n0 = P0.length / 3;
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);

/* ---------- соседи и сглаженные нормали ---------- */
function adjacency(I, n) {
  const deg = new Uint32Array(n + 1); for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { deg[I[t + k]] += 2; }
  const off = new Uint32Array(n + 1); for (let i = 0; i < n; i++) off[i + 1] = off[i] + deg[i];
  const fill = off.slice(), nb = new Uint32Array(off[n]);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = I[t + k], b = I[t + (k + 1) % 3], c = I[t + (k + 2) % 3]; nb[fill[a]++] = b; nb[fill[a]++] = c; }
  return { off, nb };
}
function normals(P, I, n) {
  const N = new Float32Array(n * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const v of [a, b, c]) { N[v] += x; N[v + 1] += y; N[v + 2] += z; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}
const A0 = adjacency(I0, n0), N0 = normals(P0, I0, n0);

/* ---------- цвет участка с референсов (как в bake.mjs: z-буфер, подгонка силуэтов) ---------- */
function readBMP(path) {
  const b = readFileSync(path), off = b.readUInt32LE(10), w = b.readInt32LE(18), h0 = b.readInt32LE(22), h = Math.abs(h0), row = Math.ceil(w * 3 / 4) * 4, px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) { const sy = h0 < 0 ? y : h - 1 - y; for (let x = 0; x < w; x++) { const s = off + sy * row + x * 3, d = (y * w + x) * 3; px[d] = b[s + 2]; px[d + 1] = b[s + 1]; px[d + 2] = b[s]; } }
  return { w, h, px };
}
const ZC = .02, RES = 1024;
const VIEWS = [
  { d: [0, 0, 1], r: [1, 0, 0], use: z => z > ZC }, { d: [0, 0, -1], r: [-1, 0, 0], use: z => z <= ZC },
  { d: [-1, 0, 0], r: [0, 0, 1], use: z => z <= ZC }, { d: [1, 0, 0], r: [0, 0, -1], use: z => z <= ZC }];
const acc = new Float64Array(n0 * 3), wsum = new Float64Array(n0), FRONT = {};
VIEWS.forEach((v, vi) => {
  const img = readBMP(bmps[vi]), U = new Float32Array(n0), W = new Float32Array(n0), D = new Float32Array(n0);
  let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9;
  for (let i = 0; i < n0; i++) { U[i] = v.r[0] * P0[i * 3] + v.r[2] * P0[i * 3 + 2]; W[i] = P0[i * 3 + 1]; D[i] = v.d[0] * P0[i * 3] + v.d[2] * P0[i * 3 + 2]; u0 = Math.min(u0, U[i]); u1 = Math.max(u1, U[i]); w0 = Math.min(w0, W[i]); w1 = Math.max(w1, W[i]); }
  const zb = new Float32Array(RES * RES).fill(-Infinity), sc = (RES - 1) / Math.max(u1 - u0, w1 - w0), X = i => (U[i] - u0) * sc, Y = i => (w1 - W[i]) * sc;
  for (let t = 0; t < I0.length; t += 3) {
    const a = I0[t], b = I0[t + 1], c = I0[t + 2], ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c), den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (!den) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(RES - 1, Math.ceil(Math.max(ay, by, cy))); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(RES - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue; const z = l1 * D[a] + l2 * D[b] + l3 * D[c], k = y * RES + x; if (z > zb[k]) zb[k] = z;
    }
  }
  const fg = (x, y) => { const i = (y * img.w + x) * 3, r = img.px[i], gg = img.px[i + 1], bb = img.px[i + 2], mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb); return mn < 175 || mx - mn > 60; };
  let box = { x0: 1e9, y0: 1e9, x1: -1, y1: -1 }; for (let y = 0; y < img.h; y += 2) for (let x = 0; x < img.w; x += 2) if (fg(x, y)) { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y); }
  const mask = []; for (let y = 0; y < img.h; y += 4) for (let x = 0; x < img.w; x += 4) mask.push([x, y, fg(x, y)]);
  const cxM = (u0 + u1) / 2, meshAt = (u, w) => { const x = Math.round((u - u0) * sc), y = Math.round((w1 - w) * sc); return x >= 0 && y >= 0 && x < RES && y < RES && zb[y * RES + x] > -Infinity; };
  const iou = (s, cx, top) => { let a = 0, u = 0; for (const [x, y, f] of mask) { const m = meshAt(cxM + (x - cx) / s, w1 - (y - top) / s); if (m && f) a++; if (m || f) u++; } return a / u; };
  let s = (box.y1 - box.y0) / (w1 - w0), cx = (box.x0 + box.x1) / 2, top = box.y0, best = iou(s, cx, top);
  for (const st of [24, 12, 6, 3, 1.5]) { let imp = true; while (imp) { imp = false; for (const [ds, dx, dy] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const ns = s * (1 + ds * st / 1000), nx = cx + dx * st, ny = top + dy * st, q = iou(ns, nx, ny); if (q > best) { best = q; s = ns; cx = nx; top = ny; imp = true; } } } }
  const bg = new Uint8Array(img.w * img.h), light = k => { const r = img.px[k * 3], gg = img.px[k * 3 + 1], bb = img.px[k * 3 + 2], mn = Math.min(r, gg, bb); return mn > 200 && Math.max(r, gg, bb) - mn < 30; };
  { const st = []; for (let x = 0; x < img.w; x++) st.push(x, (img.h - 1) * img.w + x); for (let y = 0; y < img.h; y++) st.push(y * img.w, y * img.w + img.w - 1);
    while (st.length) { const k = st.pop(); if (bg[k] || !light(k)) continue; bg[k] = 1; const x = k % img.w, y = (k / img.w) | 0; if (x > 0) st.push(k - 1); if (x < img.w - 1) st.push(k + 1); if (y > 0) st.push(k - img.w); if (y < img.h - 1) st.push(k + img.w); } }
  for (let i = 0; i < n0; i++) {
    if (!v.use(P0[i * 3 + 2])) continue; const nd = v.d[0] * N0[i * 3] + v.d[2] * N0[i * 3 + 2]; if (nd <= .02) continue;
    const zx = Math.round(X(i)), zy = Math.round(Y(i)); let zm = -Infinity; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (zy + dy) * RES + zx + dx; if (k >= 0 && k < zb.length) zm = Math.max(zm, zb[k]); }
    if (D[i] < zm - .012) continue;
    const px = Math.round(cx + (U[i] - cxM) * s), py = Math.round(top + (w1 - W[i]) * s); if (px < 2 || py < 2 || px >= img.w - 2 || py >= img.h - 2) continue;
    let nearBg = false; for (let dy = -2; dy <= 2 && !nearBg; dy++) for (let dx = -2; dx <= 2; dx++) if (bg[(py + dy) * img.w + px + dx]) { nearBg = true; break; } if (nearBg) continue;
    const w = Math.pow(nd, 4), k = (py * img.w + px) * 3; acc[i * 3] += img.px[k] * w; acc[i * 3 + 1] += img.px[k + 1] * w; acc[i * 3 + 2] += img.px[k + 2] * w; wsum[i] += w;
  }
  if (vi === 0) Object.assign(FRONT, { img, s, cx, top, cxM, w1 });
  log('view', vi, 'IoU', best.toFixed(3));
});

/* ---------- материал участка: кожа, брюшко, чёрный, белый, золото, красный, пасть, розовый, дерево, тёмное дерево, тёмно-синий ---------- */
const L = { skin: 0, belly: 1, black: 2, white: 3, gold: 4, red: 5, mouth: 6, pink: 7, wood: 8, dwood: 9, navy: 10 };
const lab = new Int8Array(n0).fill(-1);
for (let i = 0; i < n0; i++) {
  if (!wsum[i]) continue;
  const r = acc[i * 3] / wsum[i], gg = acc[i * 3 + 1] / wsum[i], b = acc[i * 3 + 2] / wsum[i], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), v = mx / 255, s = mx ? (mx - mn) / mx : 0;
  let h = 0; if (mx !== mn) { if (mx === r) h = 60 * (((gg - b) / (mx - mn)) % 6); else if (mx === gg) h = 60 * ((b - r) / (mx - mn) + 2); else h = 60 * ((r - gg) / (mx - mn) + 4); } if (h < 0) h += 360;
  const x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2];
  let l;
  if (v < .2 || (v < .32 && s < .5)) l = L.black;
  else if (s < .16 && v > .76) l = L.white;
  else if (h >= 190 && h <= 262) l = s < .42 && v > .68 ? L.belly : (v < .5 && y > .36 && z > .28 && Math.abs(x) < .32 ? L.navy : L.skin);
  else if (h >= 328 || h <= 14) l = v < .58 ? L.mouth : s < .52 ? L.pink : L.red;
  else if (h > 262 && h < 328) l = v > .6 ? L.pink : L.mouth;
  else if (h > 14 && h <= 70) l = (h >= 34 && s > .42 && v > .52) ? L.gold : v < .42 ? L.dwood : L.wood;
  else l = L.skin;
  lab[i] = l;
}
// где какой материал может быть: блики референса не должны становиться «белым», брюшко — только на животе и т.д.
const near0 = (x, y, z, c, r) => Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]);
const EYES = [[-.125, .325, .45], [.17, .327, .40]], inEye = (x, y, z) => EYES.some(c => near0(x, y, z, c, [.13, .13, .14]) < 1);
const inMouth = (x, y, z) => y > -.1 && y < .2 && z > .25 && Math.abs(x) < .3, inChest = (x, y, z) => x > .18 && x < .69 && y > -.48 && y < .13 && z > .17 && z < .6;
const inKey = (x, y, z) => x < -.36 && x > -.7 && y > -.45 && y < .14 && z > .28, inSash = (x, y, z) => y > -.78 && y < -.3;
const GATE = {
  [L.white]: (x, y, z) => inEye(x, y, z) || inMouth(x, y, z) || (y < -.8 && z > .15) || (y > .55 && z > .25 && Math.abs(x) < .22),
  [L.belly]: (x, y, z) => (z > .12 && Math.abs(x) < .32 && y < .02 && y > -.62) || (z < -.3 && y < -.45),
  [L.pink]: (x, y, z) => y > -.1 && y < .32 && z > .18,
  [L.mouth]: (x, y, z) => inMouth(x, y, z),
  [L.black]: (x, y, z) => y > .28 || inEye(x, y, z) || (y > .15 && y < .3 && z > .45) || inChest(x, y, z) || inMouth(x, y, z),
  [L.gold]: (x, y, z) => y > .28 || (x > .33 && y > .05 && y < .32) || inKey(x, y, z) || inChest(x, y, z) || (inSash(x, y, z) && z > .2) || z < -.05 || inMouth(x, y, z) || (x > .22 && y < -.5),
  [L.red]: (x, y, z) => inSash(x, y, z) || y > .45 || (x > .22 && y < -.5),
  [L.wood]: inChest, [L.dwood]: inChest, [L.navy]: (x, y, z) => y > .33 && y < .47 && z > .28
};
for (let i = 0; i < n0; i++) { const g2 = GATE[lab[i]]; if (g2 && !g2(P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2])) lab[i] = -1; }
// невидимые и «запрещённые» места — от соседей; затем сглаживание границ голосованием соседей
for (let it = 0; it < 300; it++) { let ch = 0; for (let i = 0; i < n0; i++) if (lab[i] < 0) { const cnt = new Map(); for (let k = A0.off[i]; k < A0.off[i + 1]; k++) { const l = lab[A0.nb[k]]; if (l >= 0) cnt.set(l, (cnt.get(l) || 0) + 1); } if (cnt.size) { lab[i] = [...cnt].sort((a, b) => b[1] - a[1])[0][0]; ch++; } } if (!ch) break; }
for (let pass = 0; pass < 5; pass++) {
  const nl = lab.slice();
  for (let i = 0; i < n0; i++) { const cnt = new Map([[lab[i], 1.5]]); for (let k = A0.off[i]; k < A0.off[i + 1]; k++) { const l = lab[A0.nb[k]]; cnt.set(l, (cnt.get(l) || 0) + 1); } nl[i] = [...cnt].sort((a, b) => b[1] - a[1])[0][0]; }
  lab.set(nl);
}
// глаза рисуются точно: белки и зрачки находятся на виде спереди и переносятся ровными эллипсами
{
  const { img, s, cx, top, cxM, w1 } = FRONT, W2 = img.w, px = img.px, x0 = 400, x1 = 660, y0 = 270, y1 = 430;
  const isW = k => { const r = px[k * 3], g2 = px[k * 3 + 1], b = px[k * 3 + 2], mx = Math.max(r, g2, b), mn = Math.min(r, g2, b); return mx > 205 && (mx - mn) < 45; };
  const seen = new Uint8Array(W2 * img.h), blobs = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k0 = y * W2 + x; if (seen[k0] || !isW(k0)) continue; const st = [k0], b = { n: 0, sx: 0, sy: 0, xa: 1e9, xb: -1, ya: 1e9, yb: -1 }; seen[k0] = 1;
    while (st.length) { const k = st.pop(), xx = k % W2, yy = (k / W2) | 0; b.n++; b.sx += xx; b.sy += yy; b.xa = Math.min(b.xa, xx); b.xb = Math.max(b.xb, xx); b.ya = Math.min(b.ya, yy); b.yb = Math.max(b.yb, yy);
      for (const d of [1, -1, W2, -W2]) { const q = k + d, qx = q % W2, qy = (q / W2) | 0; if (qx >= x0 && qx < x1 && qy >= y0 && qy < y1 && !seen[q] && isW(q)) { seen[q] = 1; st.push(q); } } }
    blobs.push(b); }
  const eyes = blobs.sort((a, b) => b.n - a.n).slice(0, 2).map(b => {
    // зрачок: тёмные пиксели внутри рамки белка
    let n = 0, sx = 0, sy = 0; for (let y = b.ya; y <= b.yb; y++) for (let x = b.xa; x <= b.xb; x++) { const k = y * W2 + x; if (Math.max(px[k * 3], px[k * 3 + 1], px[k * 3 + 2]) < 70) { n++; sx += x; sy += y; } }
    const pr = Math.sqrt(n / Math.PI);
    return { cx: (b.xa + b.xb) / 2, cy: (b.ya + b.yb) / 2, rx: (b.xb - b.xa) / 2 + 2, ry: (b.yb - b.ya) / 2 + 2, px: sx / n, py: sy / n, pr };
  });
  log('eyes', JSON.stringify(eyes.map(e => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, Math.round(v)])))));
  for (let i = 0; i < n0; i++) {
    const x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2]; if (z < .25 || y < .15 || y > .5 || N0[i * 3 + 2] < .05) continue;
    const ix = cx + (x - cxM) * s, iy = top + (w1 - y) * s; let l = -1;
    for (const e of eyes) { if (Math.hypot((ix - e.px) / e.pr, (iy - e.py) / e.pr) < 1) l = L.black; else if (Math.hypot((ix - e.cx) / e.rx, (iy - e.cy) / e.ry) < 1) l = L.white; if (l >= 0) break; }
    if (l >= 0) lab[i] = l; else if (lab[i] === L.white || (lab[i] === L.black && y < .3)) lab[i] = L.skin;
  }
}
// здравый смысл: внутри шляпы и над головой нет кожи
for (let i = 0; i < n0; i++) { const y = P0[i * 3 + 1], z = P0[i * 3 + 2], ax = Math.abs(P0[i * 3]); if (y > .5 && (lab[i] === L.skin || lab[i] === L.belly || lab[i] === L.navy)) lab[i] = L.black; if (lab[i] === L.navy && !(y > .3 && z > .25)) lab[i] = L.skin; if (lab[i] === L.pink && y < -.1) lab[i] = L.red; }
log('labels done');

/* ---------- жёсткие части: шляпа, ключ, сундук, крышка ---------- */
const PART = { body: 0, hat: 1, key: 2, chest: 3, lid: 4 }, part = new Uint8Array(n0);
for (let i = 0; i < n0; i++) {
  const x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2], l = lab[i], ax = Math.abs(x), face = z > .3 && y < .46 && ax < .32;
  if (x < -.36 && x > -.7 && y > -.45 && y < .14 && z > .28 && l === L.gold) part[i] = PART.key;
  else if (x > .18 && x < .69 && y > -.48 && y < .13 && z > .17 && z < .6 && (l === L.wood || l === L.dwood || l === L.gold || l === L.black)) part[i] = y > -.12 ? PART.lid : PART.chest;
  else if (!face && (y > .47 || (y > .29 && (l === L.black || l === L.gold || l === L.red || (l === L.white && y > .55))))) part[i] = PART.hat;
}
{ // только крупные связные куски
  const par = new Int32Array(n0).map((_, i) => i), f = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let t = 0; t < I0.length; t += 3) for (let k = 0; k < 3; k++) { const a = I0[t + k], b = I0[t + (k + 1) % 3]; if (part[a] && (part[a] === part[b] || (part[a] >= 3 && part[b] >= 3))) par[f(a)] = f(b); }
  const sz = new Map(); for (let i = 0; i < n0; i++) if (part[i]) { const r = f(i); sz.set(r, (sz.get(r) || 0) + 1); }
  for (let i = 0; i < n0; i++) if (part[i] && sz.get(f(i)) < 300) part[i] = 0;
}
// разрез: треугольник принадлежит одной части, вершины на границе дублируются
const remap = new Int32Array(n0 * 5).fill(-1), src = [], vpart = [], idx = new Uint32Array(I0.length), tlab = new Uint8Array(I0.length / 3);
for (let t = 0; t < I0.length / 3; t++) {
  const a = part[I0[t * 3]], b = part[I0[t * 3 + 1]], c = part[I0[t * 3 + 2]], Lp = a && (a === b || a === c) ? a : b && b === c ? b : 0;
  for (let k = 0; k < 3; k++) { const v = I0[t * 3 + k], key = v * 5 + Lp; let u = remap[key]; if (u < 0) { u = remap[key] = src.length; src.push(v); vpart.push(Lp); } idx[t * 3 + k] = u; }
  const la = lab[I0[t * 3]], lb = lab[I0[t * 3 + 1]], lc = lab[I0[t * 3 + 2]]; tlab[t] = la === lb || la === lc ? la : lb === lc ? lb : la;
}
const n = src.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), VP = Uint8Array.from(vpart);
for (let u = 0; u < n; u++) for (let k = 0; k < 3; k++) { P[u * 3 + k] = P0[src[u] * 3 + k]; N[u * 3 + k] = N0[src[u] * 3 + k]; }
log('split', n0, '->', n, 'verts');

/* ---------- скелет: порядок костей совпадает с zavr-model-meshy.js ---------- */
const BONES = ['hips', 'body', 'legL', 'legR', 'tail0', 'tail1', 'tail2', 'tail3', 'neck', 'head', 'jaw', 'eyeL', 'eyeR', 'browL', 'browR', 'hatP', 'hat', 'armL', 'armR', 'key', 'chest', 'lid'];
const B = Object.fromEntries(BONES.map((b, i) => [b, i])), NB = BONES.length;
const A = adjacency(idx, n), Wt = new Float32Array(n * NB), seeded = new Uint8Array(n);
const near = (x, y, z, c, r) => Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]);
for (let i = 0; i < n; i++) {
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], ax = Math.abs(x), pt = VP[i], l = lab[src[i]];
  let b = -1;
  if (pt === PART.hat) b = B.hat; else if (pt === PART.key) b = B.key; else if (pt === PART.chest) b = B.chest; else if (pt === PART.lid) b = B.lid;
  else if ((l === L.white || l === L.black) && near(x, y, z, [-.125, .325, .45], [.11, .11, .12]) < 1) b = B.eyeL;
  else if ((l === L.white || l === L.black) && near(x, y, z, [.17, .327, .40], [.11, .11, .12]) < 1) b = B.eyeR;
  else if (y < -.01 && y > -.13 && z > .3 && ax < .27) b = B.jaw;
  else if (y > .09 && !(ax > .3 && y < .14)) b = B.head;
  else if (y < -.7) b = x < 0 ? B.legL : B.legR;
  else if (z < -.4 && y < -.25) b = z > -.47 ? B.tail0 : z > -.53 ? B.tail1 : z > -.58 ? B.tail2 : B.tail3;
  else if (ax > .31 && y > -.5 && y < .05 && z > -.15 && l !== L.red) b = x < 0 ? B.armL : B.armR;
  else if (ax < .22 && y > -.6 && y < -.14) b = B.body;
  else if (l === L.red && y > -.78 && y < -.3) b = B.body; // пояс и узел держатся за тело, не тянутся за рукой
  if (b >= 0) { Wt[i * NB + b] = 1; seeded[i] = 1; }
}
// растекание: в несидированных вершинах вес = среднее соседей (Гаусс — Зейдель)
{ // старт: кость ближайшей по поверхности опорной вершины (поиск в ширину), дальше — сглаживание
  const q = [], from = new Int32Array(n).fill(-1); for (let i = 0; i < n; i++) if (seeded[i]) { from[i] = i; q.push(i); }
  for (let h = 0; h < q.length; h++) { const i = q[h]; for (let k = A.off[i]; k < A.off[i + 1]; k++) { const j = A.nb[k]; if (from[j] < 0) { from[j] = from[i]; q.push(j); } } }
  for (let i = 0; i < n; i++) if (!seeded[i]) { if (from[i] >= 0) for (let b2 = 0; b2 < NB; b2++) Wt[i * NB + b2] = Wt[from[i] * NB + b2]; else Wt[i * NB + B.body] = 1; }
}
const tmp = new Float32Array(NB);
for (let it = 0; it < 120; it++) {
  for (let i = 0; i < n; i++) {
    if (seeded[i]) continue; tmp.fill(0); const o = A.off[i], e = A.off[i + 1];
    for (let k = o; k < e; k++) { const j = A.nb[k] * NB; for (let q = 0; q < NB; q++) tmp[q] += Wt[j + q]; }
    const inv = 1 / (e - o || 1); for (let q = 0; q < NB; q++) Wt[i * NB + q] = tmp[q] * inv;
  }
}
const J = new Uint8Array(n * 4), WW = new Uint8Array(n * 4);
for (let i = 0; i < n; i++) {
  const top = []; for (let q = 0; q < NB; q++) { const w = Wt[i * NB + q]; if (w > .01) top.push([q, w]); } top.sort((a, b) => b[1] - a[1]); top.length = Math.min(4, top.length);
  const sum = top.reduce((s2, t) => s2 + t[1], 0) || 1; let left = 255;
  top.forEach(([q, w], k) => { J[i * 4 + k] = q; const v = k === top.length - 1 ? left : Math.round(w / sum * 255); WW[i * 4 + k] = v; left -= v; });
  if (!top.length) { J[i * 4] = B.body; WW[i * 4] = 255; }
}
log('weights done');

/* ---------- треугольники по материалам (группы) ---------- */
const order = [...Array(I0.length / 3).keys()].sort((a, b) => tlab[a] - tlab[b]), sorted = new Uint32Array(idx.length), groups = [];
order.forEach((t, k) => { sorted.set(idx.subarray(t * 3, t * 3 + 3), k * 3); const l = tlab[t]; const g2 = groups[groups.length - 1]; if (!g2 || g2.label !== l) groups.push({ label: l, start: k * 3, count: 3 }); else g2.count += 3; });
// нормали заново по разрезанной сетке (на шве у шляпы и сундука свои), затем сглаживание по соседям
const N2 = normals(P, sorted, n);
for (let it = 0; it < 2; it++) { const nn = new Float32Array(N2.length); for (let i = 0; i < n; i++) { let x = N2[i * 3] * 2, y = N2[i * 3 + 1] * 2, z = N2[i * 3 + 2] * 2; for (let k = A.off[i]; k < A.off[i + 1]; k++) { const j = A.nb[k]; x += N2[j * 3]; y += N2[j * 3 + 1]; z += N2[j * 3 + 2]; } const l = Math.hypot(x, y, z) || 1; nn[i * 3] = x / l; nn[i * 3 + 1] = y / l; nn[i * 3 + 2] = z / l; } N2.set(nn); }
const N8 = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) N8[i * 4 + k] = Math.round(N2[i * 3 + k] * 127);
// цвет вершины по участку (плавные границы) и класс материала в альфе: 0 обычный, 1 металл, 2 дерево, 3 глянец (глаза, зубы)
const COL = [[10, 59, 208], [140, 180, 245], [26, 29, 42], [244, 244, 246], [255, 184, 28], [224, 36, 52], [158, 26, 48], [255, 127, 149], [154, 90, 44], [74, 42, 20], [20, 48, 122]];
const CLS = [0, 0, 3, 3, 1, 0, 0, 0, 2, 2, 0];
const VC = new Uint8Array(n * 4), PT = new Uint8Array(n * 4);
for (let i = 0; i < n; i++) { const l = lab[src[i]]; VC.set(COL[l], i * 4); VC[i * 4 + 3] = CLS[l]; PT[i * 4] = VP[i]; PT[i * 4 + 1] = l; }
writeGLB(outPath, {
  POSITION: { data: P, type: 'VEC3' }, NORMAL: { data: N8, type: 'VEC4', normalized: true }, COLOR_0: { data: VC, type: 'VEC4' },
  JOINTS_0: { data: J, type: 'VEC4' }, WEIGHTS_0: { data: WW, type: 'VEC4', normalized: true }, _PART: { data: PT, type: 'VEC4' }
}, sorted, { extras: { bones: BONES, labels: Object.keys(L), groups } });
log('written', outPath, n, 'verts', sorted.length / 3, 'tris', groups.length, 'groups');
