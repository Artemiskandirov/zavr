// Воксельный Завр: модель (assets/models/zavr-meshy.glb — форма, участки, веса скелета) → сетка кубиков.
// node voxelize.mjs ../../assets/models/zavr-meshy.glb ../../assets/voxel/zavr [кубиков в высоту]
// На выходе zavr.json (размеры, палитра, части и их шарниры) и zavr.bin (сжатые строки кубиков).
import { readFileSync, writeFileSync } from 'node:fs';

const [, , src, outBase, hArg] = process.argv;
const b = readFileSync(src), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8')), bin = 20 + jl + 8;
const CT = { 5126: Float32Array, 5125: Uint32Array, 5121: Uint8Array, 5120: Int8Array }, NC = { SCALAR: 1, VEC3: 3, VEC4: 4 };
const acc = i => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], C = CT[a.componentType], o = bin + (v.byteOffset || 0); return new C(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + a.count * NC[a.type] * C.BYTES_PER_ELEMENT)); };
const at = j.meshes[0].primitives[0].attributes, P = acc(at.POSITION), PT = acc(at._PART), JN = acc(at.JOINTS_0), WT = acc(at.WEIGHTS_0), I = acc(j.meshes[0].primitives[0].indices);
const nv = P.length / 3, LABELS = j.extras.labels, BONES = j.extras.bones;

/* части воксельного Завра (жёсткие блоки на шарнирах) и их шарниры в единицах модели */
const PARTS = [
  { name: 'body', parent: null, pivot: [0, -.42, 0] },
  { name: 'head', parent: 'body', pivot: [0, -.04, .05] },
  { name: 'jaw', parent: 'head', pivot: [0, .03, .12] },
  { name: 'eyeL', parent: 'head', pivot: [-.125, .325, .45] },
  { name: 'eyeR', parent: 'head', pivot: [.17, .327, .40] },
  { name: 'hat', parent: 'head', pivot: [0, .42, .03] },
  { name: 'armL', parent: 'body', pivot: [-.3, -.02, .18] },
  { name: 'armR', parent: 'body', pivot: [.3, -.02, .18] },
  { name: 'chest', parent: 'armR', pivot: [.43, -.3, .38] },
  { name: 'lid', parent: 'chest', pivot: [.43, -.12, .2] },
  { name: 'legL', parent: 'body', pivot: [-.2, -.62, .05] },
  { name: 'legR', parent: 'body', pivot: [.2, -.62, .05] },
  { name: 'tail0', parent: 'body', pivot: [0, -.55, -.38] },
  { name: 'tail1', parent: 'tail0', pivot: [0, -.52, -.46] },
  { name: 'tail2', parent: 'tail1', pivot: [0, -.49, -.52] },
  { name: 'tail3', parent: 'tail2', pivot: [0, -.46, -.57] }
];
const PI = Object.fromEntries(PARTS.map((p, i) => [p.name, i]));
const BONE2PART = { hips: 'body', body: 'body', neck: 'body', head: 'head', browL: 'head', browR: 'head', hatP: 'head', jaw: 'jaw', eyeL: 'eyeL', eyeR: 'eyeR', hat: 'hat', armL: 'armL', armR: 'armR', chest: 'chest', lid: 'lid', legL: 'legL', legR: 'legR', tail0: 'tail0', tail1: 'tail1', tail2: 'tail2', tail3: 'tail3', key: null };
const L = Object.fromEntries(LABELS.map((l, i) => [l, i]));
const vPart = new Int8Array(nv), vLab = new Uint8Array(nv);
for (let i = 0; i < nv; i++) {
  let best = 0, bw = -1; for (let k = 0; k < 4; k++) if (WT[i * 4 + k] > bw) { bw = WT[i * 4 + k]; best = JN[i * 4 + k]; }
  const prt = PT[i * 4], lab = PT[i * 4 + 1]; vLab[i] = lab;
  let name = prt === 1 ? 'hat' : prt === 2 ? null : prt === 3 ? 'chest' : prt === 4 ? 'lid' : BONE2PART[BONES[best]];
  if ((name === 'eyeL' || name === 'eyeR') && lab !== L.white && lab !== L.black) name = 'head'; // глаз — только белок и зрачок
  { // ключ целиком (ушко, стержень, бородка), кулак остаётся
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], fist = y < -.115 && y > -.43 && Math.hypot(x + .48, (z - .44) * .8) < .17;
    if (x < -.37 && x > -.72 && z > .3 && y > -.46 && y < .16 && !fist) name = null;
  }
  vPart[i] = name === null ? -1 : PI[name];
}

/* сетка */
let mn = [9, 9, 9], mx = [-9, -9, -9]; for (let i = 0; i < nv; i++) if (vPart[i] >= 0) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i * 3 + k]); mx[k] = Math.max(mx[k], P[i * 3 + k]); }
const H = +hArg || 160, vs = (mx[1] - mn[1]) / (H - 1), o = mn.map(v => v - vs * 1.5);
const D = [0, 1, 2].map(k => Math.ceil((mx[k] - o[k]) / vs) + 3), [DX, DY, DZ] = D, cell = (x, y, z) => x + DX * (y + DY * z);
const occ = new Uint8Array(DX * DY * DZ); // 0 пусто, 1 поверхность, 2 снаружи, 3 внутри, 4 ключ (затыкает дыры в кулаке на время заливки)
const votes = new Map(); // клетка → {метка: голоса}, часть
for (let t = 0; t < I.length; t += 3) {
  const a = I[t], c1 = I[t + 1], c2 = I[t + 2], isKey = vPart[a] < 0 && vPart[c1] < 0 && vPart[c2] < 0;
  const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[c1 * 3], P[c1 * 3 + 1], P[c1 * 3 + 2]], pc = [P[c2 * 3], P[c2 * 3 + 1], P[c2 * 3 + 2]];
  const len = Math.max(Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]), Math.hypot(pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]), Math.hypot(pc[0] - pb[0], pc[1] - pb[1], pc[2] - pb[2]));
  const n = Math.max(1, Math.ceil(len / (vs * .3)));
  for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
    const l1 = u / n, l2 = w / n, l0 = 1 - l1 - l2, vi = l0 >= l1 && l0 >= l2 ? a : l1 >= l2 ? c1 : c2;
    const x = Math.floor((pa[0] * l0 + pb[0] * l1 + pc[0] * l2 - o[0]) / vs), y = Math.floor((pa[1] * l0 + pb[1] * l1 + pc[1] * l2 - o[1]) / vs), z = Math.floor((pa[2] * l0 + pb[2] * l1 + pc[2] * l2 - o[2]) / vs);
    const k = cell(x, y, z); if (isKey || vPart[vi] < 0) { if (!occ[k]) occ[k] = 4; continue; } occ[k] = 1; let e = votes.get(k); if (!e) votes.set(k, e = { lab: new Float32Array(LABELS.length), part: new Float32Array(PARTS.length) });
    e.lab[vLab[vi]]++; e.part[vPart[vi]]++;
  }
}
// снаружи — заливка от краёв; всё, куда она не дошла, — внутри
{ const q = []; const push = k => { if (!occ[k]) { occ[k] = 2; q.push(k); } };
  for (let z = 0; z < DZ; z++) for (let y = 0; y < DY; y++) { push(cell(0, y, z)); push(cell(DX - 1, y, z)); }
  for (let z = 0; z < DZ; z++) for (let x = 0; x < DX; x++) { push(cell(x, 0, z)); push(cell(x, DY - 1, z)); }
  for (let y = 0; y < DY; y++) for (let x = 0; x < DX; x++) { push(cell(x, y, 0)); push(cell(x, y, DZ - 1)); }
  for (let h = 0; h < q.length; h++) { const k = q[h], x = k % DX, y = ((k / DX) | 0) % DY, z = (k / (DX * DY)) | 0;
    if (x > 0) push(k - 1); if (x < DX - 1) push(k + 1); if (y > 0) push(k - DX); if (y < DY - 1) push(k + DX); if (z > 0) push(k - DX * DY); if (z < DZ - 1) push(k + DX * DY); } }
const lab = new Uint8Array(occ.length), part = new Uint8Array(occ.length).fill(255);
for (const [k, e] of votes) { let bl = 0, bp = 0; for (let i = 1; i < e.lab.length; i++) if (e.lab[i] > e.lab[bl]) bl = i; for (let i = 1; i < e.part.length; i++) if (e.part[i] > e.part[bp]) bp = i; lab[k] = bl + 1; part[k] = bp; }
// чистка цвета: голосование соседей по поверхности (одиночные «пиксели» уходят, мелкие детали остаются)
const N26 = []; for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy || dz) N26.push(dx + DX * (dy + DY * dz));
for (let pass = 0; pass < 2; pass++) {
  const nl = lab.slice();
  for (const k of votes.keys()) { const cnt = new Float32Array(LABELS.length + 1); cnt[lab[k]] += 4; for (const d of N26) { const q = k + d; if (occ[q] === 1) cnt[lab[q]]++; } let best = lab[k]; for (let i = 1; i < cnt.length; i++) if (cnt[i] > cnt[best]) best = i; nl[k] = best; }
  lab.set(nl);
}
// внутренности: часть и цвет — от ближайшей поверхности (видно, когда блок поворачивается)
{ const q = []; for (const k of votes.keys()) q.push(k);
  for (let h = 0; h < q.length; h++) { const k = q[h]; for (const d of [1, -1, DX, -DX, DX * DY, -DX * DY]) { const n = k + d; if (occ[n] === 0 && part[n] === 255) { part[n] = part[k]; lab[n] = lab[k]; occ[n] = 3; q.push(n); } } } }
for (let k = 0; k < occ.length; k++) if (occ[k] === 0 || occ[k] === 4) occ[k] = 2; // ключ убран, недостижимые пустоты
// внутренность ключа (заливка затекает в неё через кулак) — тоже убрать
for (let z = 0; z < DZ; z++) for (let y = 0; y < DY; y++) for (let x = 0; x < DX; x++) {
  const k = cell(x, y, z); if (occ[k] === 2) continue; const wx = o[0] + (x + .5) * vs, wy = o[1] + (y + .5) * vs, wz = o[2] + (z + .5) * vs;
  const fist = wy < -.115 && wy > -.43 && Math.hypot(wx + .48, (wz - .44) * .8) < .17;
  if (wx < -.37 && wx > -.72 && wz > .3 && wy > -.46 && wy < .2 && !fist) occ[k] = 2;
  else if (fist && lab[k] === L.gold + 1) lab[k] = L.skin + 1; // золотые крупинки стержня в кулаке → кожа
}
// упаковка: по строкам x — отрезки одинаковых (метка, часть)
const runs = []; let solid = 0;
for (let z = 0; z < DZ; z++) for (let y = 0; y < DY; y++) {
  let x = 0; while (x < DX) { const k = cell(x, y, z); if (occ[k] === 2) { x++; continue; } const l = lab[k], p = part[k]; let n = 1; while (x + n < DX && n < 255) { const k2 = k + n; if (occ[k2] === 2 || lab[k2] !== l || part[k2] !== p) break; n++; } runs.push(x, y, z, n, l, p); solid += n; x += n; }
}
const out = Uint16Array.from(runs); // по отрезку: x, y, z, длина, метка (+1), часть
writeFileSync(outBase + '.bin', Buffer.from(out.buffer));
const COL = [[10, 59, 208], [140, 180, 245], [26, 29, 42], [244, 244, 246], [255, 184, 28], [224, 36, 52], [158, 26, 48], [255, 127, 149], [154, 90, 44], [74, 42, 20], [20, 48, 122]];
writeFileSync(outBase + '.json', JSON.stringify({ dims: D, origin: o, voxel: vs, labels: LABELS, palette: COL, parts: PARTS, runs: runs.length / 6, solid }));
console.log('grid', D.join('×'), 'voxel', vs.toFixed(4), 'solid', solid, 'surface', votes.size, 'runs', runs.length / 6);
