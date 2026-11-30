// Упрощение плотной сетки Meshy: кластеризация вершин по сетке ячеек с квадриками ошибки (QEM),
// чтобы тонкие детали (поля шляпы, перо, ключ) не «оплывали».
// node decimate.mjs in.glb out.glb [ячеек по высоте]
import { readGLB, writeGLB } from './glb.mjs';

const [, , src, dst, resArg] = process.argv;
const g = readGLB(src), P = g.POSITION, I = g.index || Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
const nv = P.length / 3, nt = I.length / 3;
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]); }
const h = (mx[1] - mn[1]) / (+resArg || 260);
const dim = [0, 1, 2].map(k => Math.floor((mx[k] - mn[k]) / h) + 1);
const cellOf = new Int32Array(nv);
const lut = new Map(); let nc = 0;
for (let v = 0; v < nv; v++) {
  const ix = Math.floor((P[v * 3] - mn[0]) / h), iy = Math.floor((P[v * 3 + 1] - mn[1]) / h), iz = Math.floor((P[v * 3 + 2] - mn[2]) / h);
  const key = ix + dim[0] * (iy + dim[1] * iz);
  let c = lut.get(key); if (c === undefined) { c = nc++; lut.set(key, c); } cellOf[v] = c;
}
// квадрика: a2 ab ac ad b2 bc bd c2 cd d2 (10) + сумма позиций и счётчик
const Q = new Float64Array(nc * 10), S = new Float64Array(nc * 4);
for (let v = 0; v < nv; v++) { const c = cellOf[v]; S[c * 4] += P[v * 3]; S[c * 4 + 1] += P[v * 3 + 1]; S[c * 4 + 2] += P[v * 3 + 2]; S[c * 4 + 3]++; }
for (let t = 0; t < nt; t++) {
  const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
  const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const len = Math.hypot(nx, ny, nz); if (!len) continue;
  const area = len / 2; nx /= len; ny /= len; nz /= len; const d = -(nx * P[a] + ny * P[a + 1] + nz * P[a + 2]);
  const q = [nx * nx, nx * ny, nx * nz, nx * d, ny * ny, ny * nz, ny * d, nz * nz, nz * d, d * d];
  for (const vi of [a, b, c]) { const cc = cellOf[vi / 3] * 10; for (let k = 0; k < 10; k++) Q[cc + k] += q[k] * area; }
}
const out = new Float32Array(nc * 3);
for (let c = 0; c < nc; c++) {
  const m = [S[c * 4] / S[c * 4 + 3], S[c * 4 + 1] / S[c * 4 + 3], S[c * 4 + 2] / S[c * 4 + 3]], q = Q.subarray(c * 10, c * 10 + 10);
  const lam = 1e-2 * (q[0] + q[4] + q[7]) / 3 + 1e-12;
  const A = [[q[0] + lam, q[1], q[2]], [q[1], q[4] + lam, q[5]], [q[2], q[5], q[7] + lam]];
  const r = [lam * m[0] - q[3], lam * m[1] - q[6], lam * m[2] - q[8]];
  const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  let x = m;
  if (Math.abs(det) > 1e-30) {
    const inv = (r0, r1, r2) => [
      (r0 * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (r1 * A[2][2] - A[1][2] * r2) + A[0][2] * (r1 * A[2][1] - A[1][1] * r2)) / det,
      (A[0][0] * (r1 * A[2][2] - A[1][2] * r2) - r0 * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * r2 - r1 * A[2][0])) / det,
      (A[0][0] * (A[1][1] * r2 - r1 * A[2][1]) - A[0][1] * (A[1][0] * r2 - r1 * A[2][0]) + r0 * (A[1][0] * A[2][1] - A[1][1] * A[2][0])) / det];
    const s = inv(...r); if (Math.hypot(s[0] - m[0], s[1] - m[1], s[2] - m[2]) < h * 1.2) x = s;
  }
  out.set(x, c * 3);
}
// перенумерация треугольников, удаление вырожденных и дублей
const tris = [], seen = new Set();
for (let t = 0; t < nt; t++) {
  const a = cellOf[I[t * 3]], b = cellOf[I[t * 3 + 1]], c = cellOf[I[t * 3 + 2]];
  if (a === b || b === c || a === c) continue;
  const k = [a, b, c].sort((x, y) => x - y).join(','); if (seen.has(k)) continue; seen.add(k); tris.push(a, b, c);
}
// компактная нумерация используемых вершин
const used = new Int32Array(nc).fill(-1); let nn = 0; const idx = new Uint32Array(tris.length);
for (let i = 0; i < tris.length; i++) { let u = used[tris[i]]; if (u < 0) u = used[tris[i]] = nn++; idx[i] = u; }
const pos = new Float32Array(nn * 3); for (let c = 0; c < nc; c++) if (used[c] >= 0) pos.set(out.subarray(c * 3, c * 3 + 3), used[c] * 3);
const nor = new Float32Array(nn * 3);
for (let t = 0; t < idx.length; t += 3) {
  const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
  const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  for (const v of [a, b, c]) { nor[v] += nx; nor[v + 1] += ny; nor[v + 2] += nz; }
}
for (let i = 0; i < nor.length; i += 3) { const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l; }
writeGLB(dst, { POSITION: { data: pos, type: 'VEC3' }, NORMAL: { data: nor, type: 'VEC3' } }, idx);
console.log(`cell ${h.toFixed(4)}  verts ${nv} -> ${nn}  tris ${nt} -> ${idx.length / 3}`);
