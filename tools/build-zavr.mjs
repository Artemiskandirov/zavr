// Завр со скелетом: модель из Blender (Zavrik_Pirate_V2: сетка, скелет, веса, отдельные челюсть и язык) → GLB для веба и Cocos:
// кости повёрнуты по мировым осям и названы как в прежнем Завре, добавлены шея, брови и шляпа, сундук на правой руке,
// стойка, готовые анимации и данные для живых глаз (zavr-eyes.jpg — текстура без нарисованных зрачков).
// node tools/build-zavr.mjs "Zavrik_Pirate_V2.glb" assets/models/zavr.glb
import { readFileSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';

const [, , srcPath, outPath] = process.argv;
const EYES_FILE = basename(outPath, '.glb') + '-eyes.jpg'; // текстура для живых глаз — рядом с GLB
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);

/* ---------- чтение исходного GLB ---------- */
const CT = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const src = readFileSync(srcPath), jl = src.readUInt32LE(12), sj = JSON.parse(src.subarray(20, 20 + jl).toString('utf8')), sbin = 20 + jl + 8;
const view = i => { const v = sj.bufferViews[i]; return src.subarray(sbin + (v.byteOffset || 0), sbin + (v.byteOffset || 0) + v.byteLength); };
const acc = i => { const a = sj.accessors[i], C = CT[a.componentType], b = view(a.bufferView), o = a.byteOffset || 0; return new C(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + a.count * NC[a.type] * C.BYTES_PER_ELEMENT)); };
// все сетки со скелетом (тело, нижняя челюсть с зубами, язык) — один материал, сливаем в одну
const skinned = sj.nodes.filter(nd => nd.mesh != null && nd.skin === 0).map(nd => sj.meshes[nd.mesh].primitives[0]);
const parts = skinned.map(p => ({ P: acc(p.attributes.POSITION), N: acc(p.attributes.NORMAL), UV: acc(p.attributes.TEXCOORD_0), J: acc(p.attributes.JOINTS_0), W: Float32Array.from(acc(p.attributes.WEIGHTS_0)), I: Uint32Array.from(acc(p.indices)) }));
const cat = (k, C) => { const out = new C(parts.reduce((s, p) => s + p[k].length, 0)); let o = 0; for (const p of parts) { out.set(p[k], o); o += p[k].length; } return out; };
const P0 = cat('P', Float32Array), N0 = cat('N', Float32Array), UV = cat('UV', Float32Array), J0 = cat('J', Uint8Array), W0 = cat('W', Float32Array), n = P0.length / 3;
const I0 = new Uint32Array(parts.reduce((s, p) => s + p.I.length, 0)); { let o = 0, vb = 0; for (const p of parts) { for (let k = 0; k < p.I.length; k++) I0[o + k] = p.I[k] + vb; o += p.I.length; vb += p.P.length / 3; } }
const BODY_V = parts[0].P.length / 3, BODY_I = parts[0].I.length; // тело — первая сетка
const png = Buffer.from(view(sj.images[0].bufferView));
log('source', n, 'verts', I0.length / 3, 'tris,', parts.length, 'meshes');

/* ---------- PNG → пиксели (для цвета участков) ---------- */
function decodePNG(b) {
  let p = 8, w, h, ct, idat = [];
  while (p < b.length) { const len = b.readUInt32BE(p), type = b.toString('ascii', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (type === 'IDAT') idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(idat)), out = new Uint8Array(w * h * bpp), stride = w * bpp;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], r = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, up = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      let v = raw[r + x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, px: out };
}
const tex = decodePNG(png);
// участок по цвету текстуры: B синий, N тёмно-синий (брови), L голубой, R красный, P розовый, W белый, K тёмный, G золото
const cls = i => {
  const u = Math.min(tex.w - 1, Math.max(0, Math.floor(UV[i * 2] * tex.w))), v = Math.min(tex.h - 1, Math.max(0, Math.floor(UV[i * 2 + 1] * tex.h))), o = (v * tex.w + u) * tex.bpp;
  const r = tex.px[o], g = tex.px[o + 1], b = tex.px[o + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mn > 190) return 'W'; if (mx < 60) return 'K'; if (b > r + 40 && b > g) return b < 175 && g < 110 ? 'N' : r > 120 ? 'L' : 'B';
  if (r > 150 && g < 120 && b < 140) return g > 70 || b > 90 ? 'P' : 'R'; if (r > 150 && g > 110 && b < 90) return 'G'; return '?';
};


/* ---------- сварка по положению (швы развёртки) и соседи ---------- */
const weld = new Int32Array(n), keys = new Map(); let nw = 0;
for (let i = 0; i < n; i++) { const k = Math.round(P0[i * 3] * 1e4) + ',' + Math.round(P0[i * 3 + 1] * 1e4) + ',' + Math.round(P0[i * 3 + 2] * 1e4) + (i < BODY_V ? '' : 'x'); if (!keys.has(k)) keys.set(k, nw++); weld[i] = keys.get(k); }
const nbs = Array.from({ length: nw }, () => new Set());
for (let t = 0; t < I0.length; t += 3) for (let k = 0; k < 3; k++) { const a = weld[I0[t + k]], b = weld[I0[t + (k + 1) % 3]]; if (a !== b) { nbs[a].add(b); nbs[b].add(a); } }
const NB_ = nbs.map(s => [...s]);

/* ---------- шляпа и брови: участки по цвету (только тело) ---------- */
const wcls = new Array(nw), wpos = new Array(nw), wbody = new Uint8Array(nw);
for (let i = 0; i < n; i++) { const w = weld[i], c = cls(i); if (wcls[w] === undefined || wcls[w] === 'B') wcls[w] = c; wpos[w] = [P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2]]; if (i < BODY_V) wbody[w] = 1; }
// шляпа — заливка от макушки по чёрному, золоту, перу и черепу; кожа и брови её останавливают, белки глаз ниже порога
const hatOk = w => { const c = wcls[w], y = wpos[w][1]; return wbody[w] && y > .6 && (c === 'W' ? y > .78 : 'KGRP?'.includes(c)); };
const HAT = new Uint8Array(nw); { const q = []; for (let w = 0; w < nw; w++) if (wpos[w][1] > .9 && hatOk(w)) { HAT[w] = 1; q.push(w); } for (let h = 0; h < q.length; h++) for (const j of NB_[q[h]]) if (!HAT[j] && hatOk(j)) { HAT[j] = 1; q.push(j); } }
// брови — тёмно-синие валики над глазами
const BROW = new Int8Array(nw), browC = [[0, 0, 0, 0], [0, 0, 0, 0]];
for (let w = 0; w < nw; w++) { const [x, y, z] = wpos[w]; if (wbody[w] && wcls[w] === 'N' && !HAT[w] && y > .665 && z > .04 && Math.abs(x) > .01 && Math.abs(x) < .15) { const k = x < 0 ? 0 : 1; BROW[w] = k ? 2 : 1; browC[k][0] += x; browC[k][1] += y; browC[k][2] += z; browC[k][3]++; } }
const browHead = k => browC[k].slice(0, 3).map(v => v / browC[k][3]);

/* ---------- математика: эйлер XYZ (градусы) → кватернион, повороты ---------- */
const R = Math.PI / 180;
const quat = ([x, y, z]) => { const c1 = Math.cos(x * R / 2), c2 = Math.cos(y * R / 2), c3 = Math.cos(z * R / 2), s1 = Math.sin(x * R / 2), s2 = Math.sin(y * R / 2), s3 = Math.sin(z * R / 2); return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3]; };
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qinv = q => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q, v) => { const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q)); return [p[0], p[1], p[2]]; };
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b) => a.map((v, i) => v + b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], nrm3 = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const fromTo = (a, b) => { const c = cross(a, b), q = [c[0], c[1], c[2], 1 + dot(a, b)], l = Math.hypot(...q); return q.map(v => v / l); }; // кратчайший поворот a → b

/* ---------- скелет: мировые положения суставов исходника, кости по мировым осям, привычные имена ---------- */
// исходные имена Blender (.L — левая сторона персонажа, это +x) → имена прежнего Завра (L — сторона −x)
const RENAME = { Root: 'Root', Pelvis: 'Hips', Spine: 'Spine', Chest: 'Torso', Head: 'Head', Jaw: 'Jaw', Tongue: 'Tongue',
  'Clavicle.L': 'ClavR', 'UpperArm.L': 'ArmR', 'Forearm.L': 'HandR', 'Hand.L': 'PalmR', 'Clavicle.R': 'ClavL', 'UpperArm.R': 'ArmL', 'Forearm.R': 'HandL', 'Hand.R': 'PalmL',
  'Thigh.L': 'LegR', 'Shin.L': 'ShinR', 'Foot.L': 'FootR', 'Thigh.R': 'LegL', 'Shin.R': 'ShinL', 'Foot.R': 'FootL', 'Tail.01': 'Tail1', 'Tail.02': 'Tail2', 'Tail.03': 'Tail3' };
const parentOf = {}; sj.nodes.forEach((nd, i) => (nd.children || []).forEach(c => { parentOf[c] = i; }));
const worldPos = i => { // положение узла в мире (повороты родителей учитываются)
  let p = sj.nodes[i].translation || [0, 0, 0];
  for (let j = parentOf[i]; j != null; j = parentOf[j]) { const nd = sj.nodes[j], s = nd.scale || [1, 1, 1]; p = add(qrot(nd.rotation || [0, 0, 0, 1], [p[0] * s[0], p[1] * s[1], p[2] * s[2]]), nd.translation || [0, 0, 0]); }
  return p;
};
const SJ = sj.skins[0].joints, BONES = SJ.map(j => { const nm = RENAME[sj.nodes[j].name], par = parentOf[j]; return [nm, SJ.includes(par) ? RENAME[sj.nodes[par].name] : null, worldPos(j)]; });
if (BONES.some(b => !b[0])) throw new Error('неизвестная кость: ' + SJ.filter((j, k) => !BONES[k][0]).map(j => sj.nodes[j].name));
const headPos = BONES.find(b => b[0] === 'Head')[2];
BONES.find(b => b[0] === 'Head')[1] = 'Neck';
BONES.push(['Neck', 'Torso', [headPos[0], headPos[1] - .02, headPos[2]]], ['BrowL', 'Head', browHead(0)], ['BrowR', 'Head', browHead(1)], ['Hat', 'Head', [0, .76, -.03]]);
const B = Object.fromEntries(BONES.map((b, i) => [b[0], i])), NB = BONES.length;
const head = name => BONES[B[name]][2];
const local = name => { const b = BONES[B[name]]; return b[1] ? sub(head(name), head(b[1])) : head(name); };

/* ---------- веса: из Blender, суставы перенумерованы; брови и шляпа — на свои кости ---------- */
const JOINTS = new Uint8Array(n * 4), WEIGHTS = new Float32Array(n * 4);
for (let i = 0; i < n; i++) {
  const w = weld[i]; let s = 0;
  if (i < BODY_V && (BROW[w] || HAT[w])) { JOINTS[i * 4] = BROW[w] === 1 ? B.BrowL : BROW[w] === 2 ? B.BrowR : B.Hat; WEIGHTS[i * 4] = 1; continue; }
  for (let k = 0; k < 4; k++) { JOINTS[i * 4 + k] = B[BONES[J0[i * 4 + k]][0]]; WEIGHTS[i * 4 + k] = W0[i * 4 + k]; s += W0[i * 4 + k]; }
  for (let k = 0; k < 4; k++) WEIGHTS[i * 4 + k] /= s || 1;
}
log('bones', NB, '; hat', HAT.reduce((a, v) => a + v, 0), ', brow', browC[0][3] + browC[1][3], 'welded verts');

/* ---------- стойка: левая рука опущена, правая держит сундук перед собой ---------- */
const dirOf = (a, b) => nrm3(sub(head(b), head(a)));
const BASEQ = {};
{ const qA = fromTo(dirOf('ArmL', 'HandL'), nrm3([-.47, -.88, .06])), qF = fromTo(qrot(qA, dirOf('HandL', 'PalmL')), nrm3([-.36, -.92, .16]));
  BASEQ.ArmL = qA; BASEQ.HandL = qmul(qmul(qinv(qA), qF), qA); }
const qAR = fromTo(dirOf('ArmR', 'HandR'), nrm3([.55, -.72, .42])), qFR = fromTo(qrot(qAR, dirOf('HandR', 'PalmR')), nrm3([.5, -.12, .86]));
BASEQ.ArmR = qAR; BASEQ.HandR = qmul(qmul(qinv(qAR), qFR), qAR);
const palmQ = qmul(qFR, qAR), palmW = add(add(head('ArmR'), qrot(qAR, local('HandR'))), qrot(palmQ, local('PalmR')));

const K = 524.86; // единицы Spline → метры модели
const geos = []; // { mat, p:[], n:[], i:[] }
function put(mat, P, N, I, off, q = [0, 0, 0, 1]) { const g = { mat, p: [], n: [], i: I.slice() }; for (let k = 0; k < P.length; k += 3) { const v = qrot(q, [P[k], P[k + 1], P[k + 2]]), nn = qrot(q, [N[k], N[k + 1], N[k + 2]]); g.p.push(v[0] + off[0], v[1] + off[1], v[2] + off[2]); g.n.push(...nn); } return g; }
function rbox(w, h, d, r, seg = 5) { // коробка со скруглёнными рёбрами
  const P = [], N = [], I = [], hx = w / 2, hy = h / 2, hz = d / 2, ix = hx - r, iy = hy - r, iz = hz - r;
  const faces = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]];
  for (const [a, b, c, s] of faces) {
    const base = P.length / 3, ext = [hx, hy, hz];
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
      const p = [0, 0, 0]; p[a] = s * ext[a]; p[b] = (i / seg * 2 - 1) * ext[b] * s; p[c] = (j / seg * 2 - 1) * ext[c];
      // точки ближе к рёбрам — плотнее, чтобы скругление было гладким
      const sh = t => Math.sign(t) * (1 - Math.pow(1 - Math.abs(t), 2));
      p[b] = sh(p[b] / ext[b]) * ext[b]; p[c] = sh(p[c] / ext[c]) * ext[c];
      const inn = [Math.max(-ix, Math.min(ix, p[0])), Math.max(-iy, Math.min(iy, p[1])), Math.max(-iz, Math.min(iz, p[2]))];
      const dv = sub(p, inn), l = Math.hypot(...dv) || 1, nn = dv.map(v => v / l);
      P.push(...add(inn, nn.map(v => v * r))); N.push(...nn);
    }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const q0 = base + j * (seg + 1) + i, q1 = q0 + 1, q2 = q0 + seg + 1, q3 = q2 + 1; I.push(q0, q1, q3, q0, q3, q2); }
  }
  // согласуем обход с нормалью
  for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map(k => P.slice(k * 3, k * 3 + 3)), cr = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])]; if (cr[0] * N[I[t] * 3] + cr[1] * N[I[t] * 3 + 1] + cr[2] * N[I[t] * 3 + 2] < 0) { const tt = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tt; } }
  return [P, N, I];
}
function ellipsoid(rx, ry, rz, seg = 14) { const P = [], N = [], I = []; for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg * 2; i++) { const th = j / seg * Math.PI, ph = i / (seg * 2) * Math.PI * 2, nx = Math.sin(th) * Math.cos(ph), ny = Math.cos(th), nz = Math.sin(th) * Math.sin(ph); P.push(nx * rx, ny * ry, nz * rz); const l = Math.hypot(nx / rx, ny / ry, nz / rz); N.push(nx / rx / l, ny / ry / l, nz / rz / l); } for (let j = 0; j < seg; j++) for (let i = 0; i < seg * 2; i++) { const a = j * (seg * 2 + 1) + i, b = a + seg * 2 + 1; I.push(a, a + 1, b, a + 1, b + 1, b); } return [P, N, I]; }
function cyl(r, h, seg = 18) { const P = [], N = [], I = []; for (const s of [1, -1]) { const c = P.length / 3; P.push(0, s * h / 2, 0); N.push(0, s, 0); for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; P.push(Math.cos(a) * r, s * h / 2, Math.sin(a) * r); N.push(0, s, 0); } for (let i = 0; i < seg; i++) s > 0 ? I.push(c, c + i + 2, c + i + 1) : I.push(c, c + i + 1, c + i + 2); } const b0 = P.length / 3; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; for (const s of [1, -1]) { P.push(Math.cos(a) * r, s * h / 2, Math.sin(a) * r); N.push(Math.cos(a), 0, Math.sin(a)); } } for (let i = 0; i < seg; i++) { const a = b0 + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } return [P, N, I]; }
const u = v => v / K, U = a => a.map(u);
const chestParts = [], lidParts = [];
chestParts.push(put('wood', ...rbox(u(96), u(52), u(62), u(4)), [0, 0, 0]));
for (const x of [-31, 31]) chestParts.push(put('gold', ...rbox(u(9), u(54), u(64), u(2)), U([x, 0, 0])));
chestParts.push(put('gold', ...rbox(u(98), u(6), u(65.5), u(2)), U([0, -24, 0])));
chestParts.push(put('gold', ...rbox(u(20), u(24), u(5), u(2.5)), U([0, 8, 32.5])));
chestParts.push(put('dark', ...cyl(u(3.4), u(4.6)), U([0, 11, 34.6]), quat([90, 0, 0])));
chestParts.push(put('dark', ...rbox(u(3), u(8), u(4.2), u(.8)), U([0, 6, 34.6])));
[[-22, 12, -5, 'egg'], [0, 16, 0, 'egg2'], [22, 12, 5, 'egg']].forEach(([x, y, z, m]) => chestParts.push(put(m, ...ellipsoid(u(13), u(17), u(13)), U([x, y, z]))));
[[-34, 25, -16, -12, 0], [-12, 25, 6, 12, 10], [10, 25, -16, -12, 20], [32, 25, 6, 12, 30]].forEach(([x, y, z, rx, rz]) => chestParts.push(put('gold', ...cyl(u(7), u(3)), U([x, y, z]), quat([rx, 0, rz]))));
// крышка — относительно шарнира (задняя верхняя кромка)
lidParts.push(put('woodLid', ...rbox(u(98), u(18), u(64), u(8)), U([0, 9, 31])));
for (const x of [-31, 31]) lidParts.push(put('gold', ...rbox(u(10), u(19.5), u(66), u(3)), U([x, 9, 31])));
lidParts.push(put('gold', ...rbox(u(100), u(4), u(65), u(1.5)), U([0, 1, 31])));
const LID_PIVOT = U([0, 26, -31]);

// сундук лежит на ладони правой руки: центр — над кистью
const CHEST_W = add(add(palmW, qrot(palmQ, [.035, 0, 0])), [.02, .08, 0]);
const CHEST_T = qrot(qinv(palmQ), sub(CHEST_W, palmW)), CHEST_Q = qinv(palmQ);

/* ---------- анимации: позы как функции времени (градусы от стойки) ---------- */
const TAU = Math.PI * 2, sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const env = (t, a, b, c, d) => sm(a, b, t) * (1 - sm(c, d, t)); // плавный вход и выход
const tailWag = (o, ph, amp) => { o.Tail1 = [0, amp * Math.sin(ph), 0]; o.Tail2 = [0, amp * 1.4 * Math.sin(ph - .7), 0]; o.Tail3 = [0, amp * 1.8 * Math.sin(ph - 1.4), 0]; };
// брови: подъём (1 ≈ 1,3 см модели) и наклон (tilt > 0 — внутренние концы вверх, мягче; < 0 — злее)
const brows = (o, rl, rr, tilt) => { o.$bL = rl; o.$bR = rr; o.BrowL = [0, 0, 12 * tilt]; o.BrowR = [0, 0, -12 * tilt]; };
const CLIPS = {
  idle: { dur: 4, loop: true, f: t => { const p = TAU * t / 4, o = {}; tailWag(o, 2 * p, 7); o.Spine = [1.3 * Math.sin(2 * p), 0, 0]; o.Neck = [0, 5 * Math.sin(p), 0]; o.Head = [-2 * Math.sin(2 * p + 1), 0, 2 * Math.sin(p + .5)]; o.ArmL = [0, 0, 3 * Math.sin(2 * p + .5)]; o.ArmR = [0, 0, -1.5 * Math.sin(2 * p + 1.2)]; o.Jaw = [1.5 + 1.5 * Math.sin(2 * p), 0, 0]; const b = Math.pow(Math.max(0, Math.sin(p - 1)), 6); brows(o, .3 * b, .25 * b, .12 * b); o.Hat = [1.2 * Math.sin(2 * p + .8), 0, 1.5 * Math.sin(p + 1)]; return o; } },
  talk: { dur: 2, loop: true, f: t => { const p = TAU * t / 2, o = {}; tailWag(o, 2 * p, 5); const syl = Math.pow(Math.max(0, Math.sin(6 * p)), .7) * (.65 + .35 * Math.sin(2 * p + 1)); o.Jaw = [-6 + 19 * syl, 0, 0]; o.Head = [3 * Math.sin(3 * p), 0, 2.5 * Math.sin(p)]; o.Neck = [0, 7 * Math.sin(p), 0]; o.Spine = [1.2 * Math.sin(2 * p), 0, 0]; o.ArmL = [0, -10 * (.5 + .5 * Math.sin(p)), -18 * (.5 + .5 * Math.sin(p))]; o.HandL = [0, 0, -12 * Math.sin(2 * p)]; const em = .5 + .5 * Math.sin(3 * p + .5); brows(o, .55 * em, .45 * em + .12 * Math.sin(p), .25 * Math.sin(p)); o.Hat = [2 * Math.sin(3 * p), 0, 1.5 * Math.sin(p)]; return o; } },
  wave: { dur: 2.2, f: t => { const e = env(t, 0, .35, 1.75, 2.2), o = {}; o.ArmL = [0, -15 * e, -110 * e]; o.HandL = [0, 0, 28 * Math.sin(TAU * 2.6 * t) * sm(.3, .5, t) * e]; o.Neck = [0, -8 * e, 0]; o.Head = [0, 0, -7 * e]; o.Jaw = [10 * e, 0, 0]; o.Spine = [0, 0, -3 * e]; tailWag(o, TAU * 2 * t, 8 * e); brows(o, .9 * e, .9 * e, .45 * e); o.Hat = [0, 0, -4 * e]; return o; } },
  jump: { dur: 1.2, f: t => { const o = {}, crouch = env(t, 0, .15, .15, .3) + env(t, .78, .88, .9, 1.1) * .8, air = env(t, .2, .3, .7, .85), h = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (t - .22) / .58)))); o.$y = .13 * h - .02 * crouch; o.Spine = [6 * crouch - 4 * air, 0, 0]; o.ArmL = [0, 0, -50 * air]; o.ArmR = [0, 0, 8 * air]; o.LegL = [-22 * air, 0, 0]; o.LegR = [-22 * air, 0, 0]; o.FootL = [15 * air, 0, 0]; o.FootR = [15 * air, 0, 0]; o.Jaw = [14 * air, 0, 0]; o.Head = [-6 * air + 5 * crouch, 0, 0]; o.Tail1 = [-14 * air, 0, 0]; o.Tail2 = [-10 * air, 0, 0]; brows(o, 1.1 * air - .2 * crouch, 1.1 * air - .2 * crouch, .3 * air); o.Hat = [-9 * air + 6 * crouch, 0, 0]; return o; } },
  laugh: { dur: 1.8, f: t => { const e = env(t, 0, .25, 1.4, 1.8), o = {}, sh = Math.sin(TAU * 7 * t); o.Head = [-13 * e, 0, 4 * sh * e]; o.Jaw = [(8 + 9 * Math.abs(sh)) * e, 0, 0]; o.Spine = [-4 * e, 0, 3 * Math.sin(TAU * 3.5 * t) * e]; o.$y = .012 * Math.abs(Math.sin(TAU * 3.5 * t)) * e; o.ArmL = [0, -20 * e, -30 * e + 6 * sh * e]; tailWag(o, TAU * 3 * t, 12 * e); const r = (.7 + .25 * Math.abs(sh)) * e; brows(o, r, r, .6 * e); o.Hat = [-5 * e, 0, 5 * sh * e]; return o; } },
  chest: { dur: 3, f: t => { const e = env(t, 0, .35, 2.5, 3), o = {}; o.$lid = -100 * env(t, .32, .62, 2.25, 2.6); o.$cy = -55 * env(t, 0, .3, 2.68, 2.98); o.ArmR = [0, 18 * e, 5 * e]; o.Neck = [0, 2 * e, 0]; o.Head = [12 * e, 0, 0]; o.Jaw = [8 * e, 0, 0]; o.ArmL = [0, -10 * e, -40 * e]; tailWag(o, TAU * 2.5 * t, 10 * e); brows(o, 1.2 * e, 1.2 * e, .6 * e); o.Hat = [6 * e, 0, 0]; return o; } },
  tail: { dur: 1.3, f: t => { const e = env(t, 0, .15, 1, 1.3), o = {}; tailWag(o, TAU * 3.5 * t, 18 * e); o.$y = .05 * Math.max(0, Math.sin(TAU * 1.5 * t)) * e; o.Neck = [0, -18 * e, 0]; o.Head = [0, -10 * e, 0]; o.Jaw = [8 * e, 0, 0]; o.Spine = [0, -6 * e, 0]; brows(o, 1 * e, -.3 * e, -.3 * e); o.Hat = [0, 0, 7 * Math.sin(TAU * 3.5 * t) * e]; return o; } }
};
const FPS = 30, ANIM_BONES = ['Hips', 'Spine', 'Neck', 'Head', 'Jaw', 'ArmL', 'HandL', 'ArmR', 'HandR', 'LegL', 'FootL', 'LegR', 'FootR', 'Tail1', 'Tail2', 'Tail3', 'BrowL', 'BrowR', 'Hat'];

/* ---------- глаза: для веба зрачки рисуются заново, поэтому здесь — их место и текстура без нарисованных зрачков ---------- */
// GLB сохраняет исходную текстуру (в Cocos глаза остаются нарисованными); zavr-eyes.jpg — та же текстура, но в глазах только белок
const TW = tex.w, TH = tex.h, TPX = new Float32Array(TW * TH * 3).fill(NaN);
for (let t = 0; t < BODY_I; t += 3) { // каждой точке текстуры около глаз — её место на модели (только тело)
  const [a, b, c] = [I0[t], I0[t + 1], I0[t + 2]], cen = k => (P0[a * 3 + k] + P0[b * 3 + k] + P0[c * 3 + k]) / 3;
  if (cen(1) < .52 || cen(1) > .7 || cen(2) < .02 || cen(0) > 0 || cen(0) < -.2) continue; // развёртка зеркальная: обе стороны лица — одни и те же точки текстуры, берём левую (−x)
  const ua = UV[a * 2] * TW, va = UV[a * 2 + 1] * TH, ub = UV[b * 2] * TW, vb = UV[b * 2 + 1] * TH, uc = UV[c * 2] * TW, vc = UV[c * 2 + 1] * TH;
  const den = (vb - vc) * (ua - uc) + (uc - ub) * (va - vc); if (Math.abs(den) < 1e-9) continue;
  for (let y = Math.max(0, Math.floor(Math.min(va, vb, vc))); y <= Math.min(TH - 1, Math.ceil(Math.max(va, vb, vc))); y++)
    for (let x = Math.max(0, Math.floor(Math.min(ua, ub, uc))); x <= Math.min(TW - 1, Math.ceil(Math.max(ua, ub, uc))); x++) {
      const px = x + .5, py = y + .5, l1 = ((vb - vc) * (px - uc) + (uc - ub) * (py - vc)) / den, l2 = ((vc - va) * (px - uc) + (ua - uc) * (py - vc)) / den, l3 = 1 - l1 - l2;
      if (l1 < 0 || l2 < 0 || l3 < 0) continue;
      for (let k = 0; k < 3; k++) TPX[(y * TW + x) * 3 + k] = l1 * P0[a * 3 + k] + l2 * P0[b * 3 + k] + l3 * P0[c * 3 + k];
    }
}
const texel = (x, y) => { const o = (y * TW + x) * tex.bpp; return [tex.px[o], tex.px[o + 1], tex.px[o + 2]]; };
const OUT = new Uint8Array(TW * TH * 3); for (let i = 0; i < TW * TH; i++) for (let k = 0; k < 3; k++) OUT[i * 3 + k] = tex.px[i * tex.bpp + k];
const EYES = [], skinAcc = [0, 0, 0, 0];
for (const s of [-1]) {
  const inEye = p => s * p[0] > .015 && s * p[0] < .14 && p[1] > .55 && p[1] < .7 && p[2] > .05;
  let nn = [0, 0, 0]; for (let i = 0; i < BODY_V; i++) { const c = cls(i); if ((c === 'W' || c === 'K') && inEye([P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2]])) for (let k = 0; k < 3; k++) nn[k] += N0[i * 3 + k]; }
  nn = nrm3(nn); const u = nrm3([nn[2], 0, -nn[0]]), v = cross(nn, u);
  const pupil = [], white = [];
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const o = (y * TW + x) * 3; if (Number.isNaN(TPX[o])) continue; const p = [TPX[o], TPX[o + 1], TPX[o + 2]]; if (!inEye(p)) continue;
    const c = texel(x, y), mx = Math.max(...c), mn = Math.min(...c);
    if (mx < 25) pupil.push({ x, y, p }); else if (mn > 185) white.push({ x, y, p }); else if (c[2] > 200 && c[0] < 40) { for (let k = 0; k < 3; k++) skinAcc[k] += c[k]; skinAcc[3]++; }
  }
  // зрачок — чёрное пятно, окружённое белком (поля шляпы и ноздри тоже чёрные, но белок у них максимум с одной стороны)
  const isW = (x, y) => x >= 0 && y >= 0 && x < TW && y < TH && !Number.isNaN(TPX[(y * TW + x) * 3]) && Math.min(...texel(x, y)) > 185;
  const ringed = q => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => { for (let k = 4; k < 70; k++) if (isW(q.x + dx * k, q.y + dy * k)) return true; return false; }).length >= 3;
  const cand = pupil.length; for (let i = pupil.length - 1; i >= 0; i--) if (!ringed(pupil[i])) pupil.splice(i, 1);
  log(`глаз ${s < 0 ? 'L' : 'R'}: чёрных ${cand}, из них в белке ${pupil.length}, белых ${white.length}`);
  const med = a => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
  let pc = [0, 1, 2].map(k => med(pupil.map(q => q.p[k])));
  const pd = q => { const d = q.p.map((c, k) => c - pc[k]); return Math.hypot(dot(d, u), dot(d, v)); };
  const r0 = med(pupil.map(pd)) * 2.2, core = pupil.filter(q => pd(q) < r0);
  pc = [0, 1, 2].map(k => core.reduce((a, q) => a + q.p[k], 0) / core.length);
  const ds = core.map(pd).sort((a, b) => a - b), rd = ds[Math.floor(ds.length * .92)], ri = rd * 1.6;
  // стираем радужку: заливка от чёрного зрачка по «не коже» внутри круга (кожа под глазом, где радужка касалась края, остаётся),
  // затем тонкая кайма цвета кожи между радужкой и белком; место заливается белком от соседних белых точек
  const skinLike = c => Math.hypot(c[0], c[1] - 96, c[2] - 236) < 22;
  const inCirc = (x, y, f = 1.04) => { const o = (y * TW + x) * 3; if (Number.isNaN(TPX[o])) return false; const p = [TPX[o], TPX[o + 1], TPX[o + 2]]; if (!inEye(p)) return false; const d = p.map((c, k) => c - pc[k]); return Math.hypot(dot(d, u), dot(d, v)) < ri * f; };
  const grown = new Uint8Array(TW * TH), gq = [];
  for (const qq of core) { const k = qq.y * TW + qq.x; if (!grown[k]) { grown[k] = 1; gq.push(k); } }
  for (let h = 0; h < gq.length; h++) { const x = gq[h] % TW, y = (gq[h] / TW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy, k = yy * TW + xx; if (xx < 0 || yy < 0 || xx >= TW || yy >= TH || grown[k] || !inCirc(xx, yy) || skinLike(texel(xx, yy))) continue; grown[k] = 1; gq.push(k); } }
  const near = (x, y, r, test) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < TW && yy < TH && test(xx, yy)) return true; } return false; };
  const er = gq.slice(); let bx0 = TW, bx1 = 0, by0 = TH, by1 = 0;
  for (const k of gq) { const x = k % TW, y = (k / TW) | 0; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  for (let y = Math.max(0, by0 - 12); y <= Math.min(TH - 1, by1 + 12); y++) for (let x = Math.max(0, bx0 - 12); x <= Math.min(TW - 1, bx1 + 12); x++) {
    const k = y * TW + x; if (grown[k] || !inCirc(x, y, 1.35) || !skinLike(texel(x, y))) continue;
    const ringed = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => { for (let t = 1; t < 14; t++) { const xx = x + dx * t, yy = y + dy * t; if (xx >= 0 && yy >= 0 && xx < TW && yy < TH && grown[yy * TW + xx]) return true; } return false; }).length >= 3;
    if (ringed || (near(x, y, 6, (a, b) => grown[b * TW + a]) && near(x, y, 7, (a, b) => !grown[b * TW + a] && !Number.isNaN(TPX[(b * TW + a) * 3]) && Math.min(...texel(a, b)) > 185))) er.push(k);
  }
  const unk = new Uint8Array(TW * TH); er.forEach(i => unk[i] = 1);
  const isWhite = i => Math.min(OUT[i * 3], OUT[i * 3 + 1], OUT[i * 3 + 2]) > 150;
  const filled = new Uint8Array(TW * TH);
  for (let it = 0, left = er.length; it < 300 && left; it++) {
    const now = [];
    for (const i of er) { if (!unk[i]) continue; const x = i % TW, y = (i / TW) | 0; let r = 0, g = 0, b = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= TW || yy >= TH) continue; const j = yy * TW + xx; if (unk[j] || (!filled[j] && !isWhite(j))) continue; r += OUT[j * 3]; g += OUT[j * 3 + 1]; b += OUT[j * 3 + 2]; c++; }
      if (c) now.push([i, r / c, g / c, b / c]); }
    for (const [i, r, g, b] of now) { OUT[i * 3] = r; OUT[i * 3 + 1] = g; OUT[i * 3 + 2] = b; unk[i] = 0; filled[i] = 1; left--; }
    if (!now.length) break;
  }
  for (const i of er) if (unk[i]) { OUT[i * 3] = 228; OUT[i * 3 + 1] = 234; OUT[i * 3 + 2] = 244; }
  // плоскость глаза: центр, оси, границы белка — для век и движения зрачка
  const pts = white.concat(core).map(q => q.p), ce = [0, 1, 2].map(k => pts.reduce((a, p) => a + p[k], 0) / pts.length);
  const pl = p => { const d = p.map((c, k) => c - ce[k]); return [dot(d, u), dot(d, v)]; }, q2 = pts.map(pl), ic = pl(pc);
  EYES.push({ side: s < 0 ? 'L' : 'R', ce, n: nn, u, v, iris: ic, ri, rd,
    left: Math.min(...q2.map(q => q[0])), right: Math.max(...q2.map(q => q[0])), bot: Math.min(...q2.map(q => q[1])), top: Math.max(...q2.map(q => q[1])),
    re: Math.max(...pts.map(p => Math.hypot(...p.map((c, k) => c - ce[k])))) * 1.25, box: [bx0, by0, bx1, by1] });
}
{ // правый глаз (+x) — зеркало левого: та же картинка в текстуре, координаты отражены
  const e = EYES[0], m = v => [-v[0], v[1], v[2]], nn = m(e.n), u = nrm3([nn[2], 0, -nn[0]]);
  EYES.push(Object.assign({}, e, { side: 'R', ce: m(e.ce), n: nn, u, v: cross(nn, u), iris: [-e.iris[0], e.iris[1]], left: -e.right, right: -e.left }));
}
const SKIN = skinAcc.slice(0, 3).map(v => Math.round(v / skinAcc[3]));
// изнанка шляпы в исходнике берёт чёрный цвет из того же места текстуры, что и нарисованный зрачок, поэтому текстура без зрачков
// подставляется в вебе только в зоне глаз (assets/zavr-model-rig.js), а шляпа читает исходную
log('eyes', EYES.map(e => `${e.side}: iris r ${(e.ri * 100).toFixed(1)} см, белок ${((e.right - e.left) * 100).toFixed(1)}×${((e.top - e.bot) * 100).toFixed(1)} см, стёрто в ${e.box}`).join('; '), 'skin', SKIN);
{ // текстура без зрачков: BMP → JPEG (sips)
  const bmp = Buffer.alloc(54 + TW * TH * 3); bmp.write('BM', 0); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(TW, 18); bmp.writeInt32LE(TH, 22); bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28); bmp.writeUInt32LE(TW * TH * 3, 34);
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) { const o = 54 + ((TH - 1 - y) * TW + x) * 3, i = (y * TW + x) * 3; bmp[o] = OUT[i + 2]; bmp[o + 1] = OUT[i + 1]; bmp[o + 2] = OUT[i]; }
  const d = mkdtempSync(join(tmpdir(), 'zavr-')), a = join(d, 'eyes.bmp'); writeFileSync(a, bmp);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', a, '--out', join(dirname(outPath), EYES_FILE)], { stdio: 'ignore' });
}

/* ---------- запись GLB ---------- */
const chunks = []; let boff = 0; const bufferViews = [], accessors = [];
function pushData(arr, target) { const pad = (4 - boff % 4) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); boff += pad; } const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); bufferViews.push(Object.assign({ buffer: 0, byteOffset: boff, byteLength: b.length }, target ? { target } : {})); chunks.push(b); boff += b.length; return bufferViews.length - 1; }
function accessor(arr, type, o = {}) {
  const ct = arr instanceof Float32Array ? 5126 : arr instanceof Uint32Array ? 5125 : arr instanceof Uint16Array ? 5123 : 5121;
  const a = Object.assign({ bufferView: pushData(arr, o.target), componentType: ct, count: arr.length / NC[type], type }, o.normalized ? { normalized: true } : {});
  if (o.minmax) { const c = NC[type], mn = Array(c).fill(Infinity), mx = Array(c).fill(-Infinity); for (let i = 0; i < arr.length; i++) { mn[i % c] = Math.min(mn[i % c], arr[i]); mx[i % c] = Math.max(mx[i % c], arr[i]); } a.min = mn; a.max = mx; }
  accessors.push(a); return accessors.length - 1;
}
const lin = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(v => Math.pow(v / 255, 2.2));
const MATS = { zavr: 0, wood: 1, woodLid: 2, gold: 3, dark: 4, egg: 5, egg2: 6 };
const materials = [
  { name: 'Zavr', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: .62 } },
  { name: 'Wood', pbrMetallicRoughness: { baseColorFactor: [...lin(0x8a5427), 1], metallicFactor: 0, roughnessFactor: .7 } },
  { name: 'WoodLid', pbrMetallicRoughness: { baseColorFactor: [...lin(0x9a6130), 1], metallicFactor: 0, roughnessFactor: .7 } },
  { name: 'Gold', pbrMetallicRoughness: { baseColorFactor: [...lin(0xf4b63c), 1], metallicFactor: .7, roughnessFactor: .32 } },
  { name: 'Dark', pbrMetallicRoughness: { baseColorFactor: [...lin(0x24160c), 1], metallicFactor: 0, roughnessFactor: .8 } },
  { name: 'Egg', pbrMetallicRoughness: { baseColorFactor: [...lin(0x41e0d3), 1], metallicFactor: 0, roughnessFactor: .35 } },
  { name: 'Egg2', pbrMetallicRoughness: { baseColorFactor: [...lin(0x2fb8cf), 1], metallicFactor: 0, roughnessFactor: .35 } }
];
// тело
const POS = P0;
const bodyPrim = { attributes: { POSITION: accessor(POS, 'VEC3', { minmax: true, target: 34962 }), NORMAL: accessor(N0, 'VEC3', { target: 34962 }), TEXCOORD_0: accessor(UV, 'VEC2', { target: 34962 }), JOINTS_0: accessor(JOINTS, 'VEC4', { target: 34962 }), WEIGHTS_0: accessor(WEIGHTS, 'VEC4', { target: 34962 }) }, indices: accessor(I0, 'SCALAR', { target: 34963 }), material: MATS.zavr };
// жёсткие сетки сундука: по примитиву на материал
function rigidMesh(name, parts) {
  const by = {}; for (const g of parts) (by[g.mat] = by[g.mat] || []).push(g);
  return { name, primitives: Object.entries(by).map(([m, gs]) => { const p = [], nn = [], ii = []; for (const g of gs) { const b = p.length / 3; p.push(...g.p); nn.push(...g.n); ii.push(...g.i.map(k => k + b)); } return { attributes: { POSITION: accessor(new Float32Array(p), 'VEC3', { minmax: true, target: 34962 }), NORMAL: accessor(new Float32Array(nn), 'VEC3', { target: 34962 }) }, indices: accessor(new Uint32Array(ii), 'SCALAR', { target: 34963 }), material: MATS[m] }; }) };
}
const meshes = [{ name: 'ZavrMesh', primitives: [bodyPrim] }, rigidMesh('ChestBody', chestParts), rigidMesh('ChestLidMesh', lidParts)];
// узлы: 0 корень, 1 сетка, далее кости, затем сундук
const nodes = [{ name: 'Zavr', children: [1, 2] }, { name: 'ZavrMesh', mesh: 0, skin: 0 }]; // 2 — корень скелета (Root)
const jointNode = {}; [BONES[B.Root], ...BONES.filter(b => b[0] !== 'Root')].forEach(([name]) => { jointNode[name] = nodes.length; nodes.push({ name, translation: local(name) }); });
BONES.forEach(([name, parent]) => { if (parent) (nodes[jointNode[parent]].children = nodes[jointNode[parent]].children || []).push(jointNode[name]); });
// стойка — в самих узлах, чтобы модель без анимаций тоже стояла с опущенными руками
for (const [b, q] of Object.entries(BASEQ)) nodes[jointNode[b]].rotation = q;
const chestNode = nodes.length; nodes.push({ name: 'Chest', translation: CHEST_T, rotation: CHEST_Q, children: [chestNode + 1, chestNode + 2] });
nodes.push({ name: 'ChestBody', mesh: 1 });
nodes.push({ name: 'ChestLid', translation: LID_PIVOT, children: [chestNode + 3] });
nodes.push({ name: 'ChestLidMesh', mesh: 2 });
(nodes[jointNode.PalmR].children = nodes[jointNode.PalmR].children || []).push(chestNode);
const IBM = new Float32Array(NB * 16); BONES.forEach(([name], k) => { const h = head(name); IBM.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -h[0], -h[1], -h[2], 1], k * 16); });
const skins = [{ name: 'ZavrSkin', joints: BONES.map(([name]) => jointNode[name]), skeleton: jointNode.Root, inverseBindMatrices: accessor(IBM, 'MAT4') }];
// анимации
const animations = Object.entries(CLIPS).map(([name, c]) => {
  const nf = Math.round(c.dur * FPS) + 1, times = new Float32Array(nf); for (let f = 0; f < nf; f++) times[f] = f / FPS;
  const tin = accessor(times, 'SCALAR', { minmax: true }), rot = {}, hipsT = new Float32Array(nf * 3), lid = new Float32Array(nf * 4), chq = new Float32Array(nf * 4), browT = { BrowL: new Float32Array(nf * 3), BrowR: new Float32Array(nf * 3) };
  for (const b of ANIM_BONES) rot[b] = new Float32Array(nf * 4);
  for (let f = 0; f < nf; f++) {
    const t = c.loop && f === nf - 1 ? 0 : times[f], o = c.f(t);
    for (const b of ANIM_BONES) { const d = quat(o[b] || [0, 0, 0]); rot[b].set(BASEQ[b] ? qmul(d, BASEQ[b]) : d, f * 4); } // поворот от стойки — в осях родителя
    hipsT.set(add(local('Hips'), [0, o.$y || 0, 0]), f * 3); browT.BrowL.set(add(local('BrowL'), [0, (o.$bL || 0) * .013, 0]), f * 3); browT.BrowR.set(add(local('BrowR'), [0, (o.$bR || 0) * .013, 0]), f * 3); lid.set(quat([o.$lid || 0, 0, 0]), f * 4); chq.set(qmul(CHEST_Q, quat([0, o.$cy || 0, 0])), f * 4); // сундук поворачивается к зрителю, крышка откидывается от головы
  }
  const samplers = [], channels = [];
  const ch = (node, path, data, type) => { samplers.push({ input: tin, output: accessor(data, type), interpolation: 'LINEAR' }); channels.push({ sampler: samplers.length - 1, target: { node, path } }); };
  for (const b of ANIM_BONES) ch(jointNode[b], 'rotation', rot[b], 'VEC4');
  ch(jointNode.Hips, 'translation', hipsT, 'VEC3');
  for (const b of ['BrowL', 'BrowR']) ch(jointNode[b], 'translation', browT[b], 'VEC3');
  ch(chestNode, 'rotation', chq, 'VEC4');
  ch(chestNode + 2, 'rotation', lid, 'VEC4');
  return { name, samplers, channels, extras: { loop: !!c.loop } };
});
// текстура: JPEG заметно легче PNG (если есть sips на macOS), иначе исходный PNG
let img = png, mime = 'image/png';
try { const d = mkdtempSync(join(tmpdir(), 'zavr-')), a = join(d, 't.png'), b = join(d, 't.jpg'); writeFileSync(a, png); execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', a, '--out', b], { stdio: 'ignore' }); if (existsSync(b)) { img = readFileSync(b); mime = 'image/jpeg'; } } catch { /* остаётся PNG */ }
const imageView = pushData(new Uint8Array(img.buffer, img.byteOffset, img.byteLength));
const json = {
  asset: { version: '2.0', generator: 'zavr dev/rig/build.mjs' }, scene: 0, scenes: [{ name: 'Zavr', nodes: [0] }],
  nodes, meshes, skins, animations, materials, accessors, bufferViews,
  textures: [{ source: 0, sampler: 0 }], images: [{ bufferView: imageView, mimeType: mime }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
  buffers: [{ byteLength: boff }], extras: { bones: BONES.map(b => b[0]), eyes: EYES, skin: SKIN, eyesTexture: EYES_FILE, source: 'Zavrik_Pirate_V2 (Blender)' }
};
let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
let bin = Buffer.concat(chunks); bin = Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)]);
const hdr = Buffer.alloc(12); hdr.write('glTF', 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
const h1 = Buffer.alloc(8); h1.writeUInt32LE(js.length, 0); h1.writeUInt32LE(0x4e4f534a, 4);
const h2 = Buffer.alloc(8); h2.writeUInt32LE(bin.length, 0); h2.writeUInt32LE(0x004e4942, 4);
writeFileSync(outPath, Buffer.concat([hdr, h1, js, h2, bin]));
log('written', outPath, (12 + 16 + js.length + bin.length) / 1e6 | 0 ? ((12 + 16 + js.length + bin.length) / 1e6).toFixed(2) + ' MB' : ((12 + 16 + js.length + bin.length) / 1e3).toFixed(0) + ' KB', mime, Object.keys(CLIPS).join(','));
