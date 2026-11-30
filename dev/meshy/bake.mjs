// Раскраска модели проекцией референсов: каждая вершина берёт цвет с того вида (спереди/сзади/слева/справа),
// откуда её лучше видно, с проверкой перекрытия по z-буферу. Невидимые места заполняются от соседей.
// node bake.mjs mesh.glb out.glb front.bmp back.bmp left.bmp right.bmp
import { readFileSync } from 'node:fs';
import { readGLB, writeGLB } from './glb.mjs';

const [, , meshPath, outPath, ...bmps] = process.argv;
const g = readGLB(meshPath), P = g.POSITION, Nn = g.NORMAL, I = g.index, nv = P.length / 3;

function readBMP(path) { // 24-бит, без сжатия
  const b = readFileSync(path), off = b.readUInt32LE(10), w = b.readInt32LE(18), h0 = b.readInt32LE(22), h = Math.abs(h0), row = Math.ceil(w * 3 / 4) * 4;
  const px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) { const sy = h0 < 0 ? y : h - 1 - y; for (let x = 0; x < w; x++) { const s = off + sy * row + x * 3, d = (y * w + x) * 3; px[d] = b[s + 2]; px[d + 1] = b[s + 1]; px[d + 2] = b[s]; } }
  return { w, h, px };
}
// силуэт персонажа на белом фоне (тень под ногами светлая — не считается)
function silhouetteBox(img) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 3, r = img.px[i], gg = img.px[i + 1], bb = img.px[i + 2];
    const mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb);
    if (mn < 175 || mx - mn > 60) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return { x0, y0, x1, y1 };
}
// виды: d — направление к камере, r — «вправо» на картинке
const VIEWS = [
  // боковые референсы нарисованы в другой позе (сундук и ключ перед грудью), поэтому
  // передняя половина модели красится только видом спереди, задняя — сзади и сбоку
  { name: 'front', d: [0, 0, 1], r: [1, 0, 0], use: z => z > ZC },
  { name: 'back', d: [0, 0, -1], r: [-1, 0, 0], use: z => z <= ZC },
  { name: 'left', d: [-1, 0, 0], r: [0, 0, 1], use: z => z <= ZC },   // камера со стороны ключа (−x), морда смотрит вправо
  { name: 'right', d: [1, 0, 0], r: [0, 0, -1], use: z => z <= ZC }   // камера со стороны сундука (+x), морда смотрит влево
];
const dot = (a, i) => a[0] * P[i * 3] + a[1] * P[i * 3 + 1] + a[2] * P[i * 3 + 2];
const RES = 1024, EPS = .012, ZC = .02;
const acc = new Float64Array(nv * 3), wsum = new Float64Array(nv);
VIEWS.forEach((v, vi) => {
  const img = readBMP(bmps[vi]), box = silhouetteBox(img);
  const bg = new Uint8Array(img.w * img.h), light = k => { const r = img.px[k * 3], gg = img.px[k * 3 + 1], bb = img.px[k * 3 + 2], mn = Math.min(r, gg, bb); return mn > 200 && Math.max(r, gg, bb) - mn < 30; };
  { const st = []; for (let x = 0; x < img.w; x++) st.push(x, (img.h - 1) * img.w + x); for (let y = 0; y < img.h; y++) st.push(y * img.w, y * img.w + img.w - 1);
    while (st.length) { const k = st.pop(); if (bg[k] || !light(k)) continue; bg[k] = 1; const x = k % img.w, y = (k / img.w) | 0;
      if (x > 0) st.push(k - 1); if (x < img.w - 1) st.push(k + 1); if (y > 0) st.push(k - img.w); if (y < img.h - 1) st.push(k + img.w); } }
  const U = new Float32Array(nv), W = new Float32Array(nv), D = new Float32Array(nv);
  let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (let i = 0; i < nv; i++) { U[i] = dot(v.r, i); W[i] = P[i * 3 + 1]; D[i] = dot(v.d, i); u0 = Math.min(u0, U[i]); u1 = Math.max(u1, U[i]); w0 = Math.min(w0, W[i]); w1 = Math.max(w1, W[i]); }
  // z-буфер в координатах вида
  const zb = new Float32Array(RES * RES).fill(-Infinity), sc = (RES - 1) / Math.max(u1 - u0, w1 - w0);
  const X = i => (U[i] - u0) * sc, Y = i => (w1 - W[i]) * sc;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c);
    const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxx = Math.min(RES - 1, Math.ceil(Math.max(ax, bx, cx)));
    const miny = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxy = Math.min(RES - 1, Math.ceil(Math.max(ay, by, cy)));
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (!den) continue;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
      const z = l1 * D[a] + l2 * D[b] + l3 * D[c]; const k = y * RES + x; if (z > zb[k]) zb[k] = z;
    }
  }
  // привязка картинки: старт — по рамке силуэта, затем подбор масштаба и сдвига по совпадению силуэтов (IoU)
  const cxMesh = (u0 + u1) / 2;
  const fg = (x, y) => { const i = (y * img.w + x) * 3, r = img.px[i], gg = img.px[i + 1], bb = img.px[i + 2], mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb); return mn < 175 || mx - mn > 60; };
  const STEP = 4, imgMask = [];
  for (let y = 0; y < img.h; y += STEP) for (let x = 0; x < img.w; x += STEP) imgMask.push([x, y, fg(x, y)]);
  const meshAt = (u, w) => { const x = Math.round((u - u0) * sc), y = Math.round((w1 - w) * sc); return x >= 0 && y >= 0 && x < RES && y < RES && zb[y * RES + x] > -Infinity; };
  const iou = (s, cx, top) => { let inter = 0, uni = 0; for (const [x, y, f] of imgMask) { const m = meshAt(cxMesh + (x - cx) / s, w1 - (y - top) / s); if (m && f) inter++; if (m || f) uni++; } return inter / uni; };
  let s = (box.y1 - box.y0) / (w1 - w0), cxImg = (box.x0 + box.x1) / 2, top = box.y0, best = iou(s, cxImg, top);
  for (const st of [24, 12, 6, 3, 1.5]) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [ds, dx, dy] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const ns = s * (1 + ds * st / 1000), nx = cxImg + dx * st, ny = top + dy * st, v2 = iou(ns, nx, ny);
        if (v2 > best) { best = v2; s = ns; cxImg = nx; top = ny; improved = true; }
      }
    }
  }
  console.log(v.name, 'IoU', best.toFixed(3));
  let seen = 0;
  for (let i = 0; i < nv; i++) {
    if (!v.use(P[i * 3 + 2])) continue;
    const nd = v.d[0] * Nn[i * 3] + v.d[1] * Nn[i * 3 + 1] + v.d[2] * Nn[i * 3 + 2]; if (nd <= .02) continue;
    const zx = Math.round(X(i)), zy = Math.round(Y(i)); let zmax = -Infinity;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (zy + dy) * RES + zx + dx; if (k >= 0 && k < zb.length) zmax = Math.max(zmax, zb[k]); }
    if (D[i] < zmax - EPS) continue;
    const px = cxImg + (U[i] - cxMesh) * s, py = top + (w1 - W[i]) * s;
    const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0; if (x0 < 1 || y0 < 1 || x0 >= img.w - 2 || y0 >= img.h - 2) continue;
    // пиксели фона и кромка силуэта (смешана с фоном) не используются
    let nearBg = false; for (let dy = -1; dy <= 2 && !nearBg; dy++) for (let dx = -1; dx <= 2; dx++) if (bg[(y0 + dy) * img.w + x0 + dx]) { nearBg = true; break; }
    if (nearBg) continue;
    const w = Math.pow(nd, 4);
    for (let ch = 0; ch < 3; ch++) {
      const p = (yy, xx) => img.px[(yy * img.w + xx) * 3 + ch];
      const col = (p(y0, x0) * (1 - fx) + p(y0, x0 + 1) * fx) * (1 - fy) + (p(y0 + 1, x0) * (1 - fx) + p(y0 + 1, x0 + 1) * fx) * fy;
      acc[i * 3 + ch] += col * w;
    }
    wsum[i] += w; seen++;
  }
  console.log(v.name, 'silhouette', box, 'vertices seen', seen);
});
// заполнение невидимых вершин от соседей
const adj = Array.from({ length: nv }, () => []);
for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = I[t + k], b = I[t + (k + 1) % 3]; adj[a].push(b); adj[b].push(a); }
const col = new Float32Array(nv * 3), known = new Uint8Array(nv);
for (let i = 0; i < nv; i++) if (wsum[i] > 1e-6) { for (let c = 0; c < 3; c++) col[i * 3 + c] = acc[i * 3 + c] / wsum[i]; known[i] = 1; }
let missing = nv - known.reduce((s, x) => s + x, 0); console.log('unseen vertices', missing);
for (let iter = 0; iter < 200 && missing; iter++) {
  const add = [];
  for (let i = 0; i < nv; i++) if (!known[i]) { let n = 0; const s = [0, 0, 0]; for (const j of adj[i]) if (known[j]) { n++; for (let c = 0; c < 3; c++) s[c] += col[j * 3 + c]; } if (n) add.push([i, s.map(x => x / n)]); }
  for (const [i, s] of add) { col.set(s, i * 3); known[i] = 1; } missing -= add.length; if (!add.length) break;
}
const C = new Uint8Array(nv * 4); for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) C[i * 4 + c] = Math.max(0, Math.min(255, Math.round(col[i * 3 + c]))); C[i * 4 + 3] = 255; }
// сглаживание нормалей по соседям: после упрощения они шумные, и контур «сыпется» точками
for (let it = 0; it < 3; it++) {
  const nn = new Float32Array(Nn.length);
  for (let i = 0; i < nv; i++) { let x = Nn[i * 3] * 2, y = Nn[i * 3 + 1] * 2, z = Nn[i * 3 + 2] * 2; for (const j of adj[i]) { x += Nn[j * 3]; y += Nn[j * 3 + 1]; z += Nn[j * 3 + 2]; } const l = Math.hypot(x, y, z) || 1; nn[i * 3] = x / l; nn[i * 3 + 1] = y / l; nn[i * 3 + 2] = z / l; }
  Nn.set(nn);
}
const N8 = new Int8Array(nv * 4); for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) N8[i * 4 + k] = Math.round(Nn[i * 3 + k] * 127); // нормали в байтах (с выравниванием до 4)
writeGLB(outPath, { POSITION: { data: P, type: 'VEC3' }, NORMAL: { data: N8, type: 'VEC4', normalized: true }, COLOR_0: { data: C, type: 'VEC4', normalized: true } }, I);
console.log('written', outPath);
