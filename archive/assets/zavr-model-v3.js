/* Завр, «Лепка 2»: собран с нуля по замерам референсов (вид спереди и сбоку, сетка 1024 px).
 * Масштаб: 1 px референса = 0.00509 единицы сцены, ступни на y = 0, морда смотрит в +z.
 * Голова — главная масса, тело уже головы; поля шляпы лежат прямо над бровями.
 * Требует zavr-model.js (ZavrModel._lib). Интерфейс тот же, что у buildZavr.
 */
(function (root) {
  'use strict';
  const L = root.ZavrModel._lib, { sd, smin, surfaceNets, textures, addTreasure, spikeGeo, toothGeo } = L;

  /* ---------- краска тела (по точке в позе сборки) ---------- */
  const PAINT = `
varying vec3 vBind;
vec3 zavrPaint(vec3 p){
  vec3 col = vec3(0.03, 0.2, 0.78);
  // светлое брюшко: от груди до паха
  float be = length(vec2(p.x / 0.43, (p.y - 1.38) / 0.72));
  float belly = (1.0 - smoothstep(0.95, 1.01, be)) * smoothstep(0.15, 0.36, p.z);
  col = mix(col, vec3(0.66, 0.8, 1.0), belly);
  float ln = 0.0;
  for (int i = 0; i < 2; i++) { float xx = p.x / 0.3, yl = 1.82 - float(i) * 0.2 + 0.035 * xx * xx; ln += (1.0 - smoothstep(0.006, 0.014, abs(p.y - yl))) * (1.0 - smoothstep(0.85, 1.0, abs(xx))); }
  col = mix(col, vec3(0.55, 0.72, 0.97), min(ln, 1.0) * belly * 0.6);
  // румянец
  float bl = min(length(vec2((p.x - 0.52) / 0.12, (p.y - 2.74) / 0.075)), length(vec2((p.x + 0.52) / 0.12, (p.y - 2.74) / 0.075)));
  col = mix(col, vec3(1.0, 0.52, 0.66), (1.0 - smoothstep(0.6, 1.0, bl)) * smoothstep(0.15, 0.35, p.z) * 0.85);
  // ноздри на верху морды
  float ns = min(length(vec2((p.x - 0.1) / 0.045, (p.z - 0.86) / 0.035)), length(vec2((p.x + 0.1) / 0.045, (p.z - 0.86) / 0.035)));
  col = mix(col, vec3(0.02, 0.05, 0.18), (1.0 - smoothstep(0.7, 1.0, ns)) * step(2.88, p.y));
  // пасть: тёмная внутри, язык снизу
  float lip = 2.56 + 0.1 * (p.x / 0.55) * (p.x / 0.55);
  float inMouth = (1.0 - smoothstep(0.98, 1.04, length((p - vec3(0.0, 2.56, 0.55)) / vec3(0.55, 0.42, 0.5)))) * step(p.y, lip + 0.012);
  vec3 mc = mix(vec3(0.72, 0.1, 0.2), vec3(1.0, 0.47, 0.57), smoothstep(2.44, 2.34, p.y));
  col = mix(col, mc, inMouth);
  // светлый низ хвоста и подошвы
  col = mix(col, vec3(0.45, 0.66, 1.0), smoothstep(-0.5, -0.7, p.z) * smoothstep(0.82, 0.6, p.y) * 0.85);
  return col;
}
`;

  /* ---------- треуголка по референсу ---------- */
  // поля: высокий передний отворот с двумя «волнами», острые боковые углы, задний край опущен
  function hatBrim(T, r0, R) {
    const lift = (a, t) => {
      const f = Math.max(0, Math.cos(a)), b = Math.max(0, -Math.cos(a)), sd2 = Math.abs(Math.sin(a));
      return Math.pow(t, 1.35) * (Math.pow(f, 1.25) * (1.02 - .2 * Math.exp(-Math.pow(a / .3, 2))) + .42 * Math.pow(sd2, 8) - .3 * Math.pow(b, 1.4));
    };
    const pos = (a, t) => { const f = Math.max(0, Math.cos(a)), r = r0 + (R - r0) * t * (1 - .5 * f * t); return new T.Vector3(Math.sin(a) * r, lift(a, t), Math.cos(a) * r); };
    const NA = 160, NT = 10, v = [], idx = [];
    for (let i = 0; i <= NA; i++) for (let j = 0; j <= NT; j++) { const p = pos(-Math.PI + i / NA * Math.PI * 2, j / NT); v.push(p.x, p.y, p.z); }
    for (let i = 0; i < NA; i++) for (let j = 0; j < NT; j++) { const k = i * (NT + 1) + j, k2 = k + NT + 1; idx.push(k, k2, k + 1, k + 1, k2, k2 + 1); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(v, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const edge = []; for (let i = 0; i < 200; i++) edge.push(pos(-Math.PI + i / 200 * Math.PI * 2, 1));
    return { geo, edge: new T.CatmullRomCurve3(edge, true), pos };
  }
  // перо: вытянутая лопасть с зазубринами, изогнутая назад
  function featherGeo(T, len, wid, bend) {
    const s = new T.Shape(), N = 40, pts = [];
    for (let i = 0; i <= N; i++) { const t = i / N, w = wid * Math.sin(Math.PI * Math.pow(t, .8)) * (1 - .25 * t) * (1 + (i % 7 === 3 && t > .2 && t < .9 ? -.35 : 0)); pts.push([w, t * len]); }
    s.moveTo(0, 0); pts.forEach(([w, y]) => s.lineTo(w, y)); for (let i = N; i >= 0; i--) { const [w, y] = pts[i]; s.lineTo(-w * .75, y); }
    const g = new T.ExtrudeGeometry(s, { depth: .02, bevelEnabled: true, bevelThickness: .015, bevelSize: .012, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, 0, -.01);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = bend * y / len, R = len / bend, z = p.getZ(i); p.setY(i, (R - z) * Math.sin(a)); p.setZ(i, R - (R - z) * Math.cos(a)); }
    g.computeVertexNormals(); return g;
  }

  /* ---------- глянцевый материал и «студийный» свет-отражение, как на рендерах референса ---------- */
  // Карта окружения: светлое небо, тёмный низ и два софтбокса (основной спереди-слева и холодный контровой).
  // Считается один раз на рендерер; без рендерера материалы работают без отражений.
  const ENV = new WeakMap();
  function studioEnv(T, r) {
    if (!r) return null; if (ENV.has(r)) return ENV.get(r);
    const sc = new T.Scene();
    sc.add(new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.ShaderMaterial({ side: T.BackSide,
      vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 v; void main(){ gl_FragColor = vec4(mix(vec3(0.22, 0.24, 0.3), vec3(0.92, 0.95, 1.0), smoothstep(-0.35, 0.7, v.y)), 1.0); }' })));
    const box = (w, h, pos, col) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: col, side: T.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); sc.add(m); };
    box(5, 4, [-4, 5, 6], new T.Color(3.2, 3.1, 3.0)); box(4, 6, [6, 3, -5], new T.Color(1.6, 1.9, 2.6)); box(8, 2, [0, -6, 3], new T.Color(.5, .5, .55));
    const pm = new T.PMREMGenerator(r), tex = pm.fromScene(sc, .02).texture; pm.dispose(); ENV.set(r, tex); return tex;
  }

  function buildZavr3(T, kit, opt = {}) {
    kit = kit || root.ZavrModel.createKit(T);
    const env = studioEnv(T, kit.renderer);
    // глянец вместо мультяшной заливки и без чёрных контуров: мягкий свет, блики, лак сверху
    const mat = (c, o = {}) => new T.MeshPhysicalMaterial(Object.assign({ color: c, roughness: .38, metalness: 0, clearcoat: .5, clearcoatRoughness: .28, envMap: env, envMapIntensity: env ? .8 : 0 }, o));
    const PAL = root.ZavrModel.PAL, GOLD = { metalness: .55, roughness: .28, clearcoat: .3 };
    const gmat = (c, o) => mat(c, Object.assign({}, c === PAL.gold || c === PAL.goldD ? GOLD : {}, o)); // золото — металлическое
    const P = (geo, c, q = {}) => {
      const m = new T.Mesh(geo, q.material || gmat(c, q.mo)); if (q.pos) m.position.set(...q.pos); if (q.rot) m.rotation.set(...q.rot); if (q.scale) m.scale.set(...q.scale);
      m.castShadow = q.shadow !== false; if (q.parent) q.parent.add(m); return m;
    };
    const { G, glow } = kit, C = Object.assign({}, root.ZavrModel.PAL, opt.palette || {});
    const hatKit = { P, mat }; kit = { P, G, mat: gmat, glow };
    const TX = textures(T), SPK = spikeGeo(T), PI = Math.PI, Z = {}, V3 = (x, y, z) => new T.Vector3(x, y, z);

    /* ---------- скелет ---------- */
    const dino = G(); Z.dino = dino; const bones = [];
    const bone = (parent, wp, rot, scale) => {
      const b = new T.Bone(); if (rot) b.rotation.set(...rot); if (scale) b.scale.set(...scale);
      parent.add(b); parent.updateMatrixWorld(true); b.position.copy(parent.worldToLocal(V3(...wp))); b.updateMatrixWorld(true); bones.push(b); return b;
    };
    const S = [[-.56, 2.0, .04], [.56, 2.0, .04]], E = [[-.9, 1.62, .2], [.93, 1.56, .14]], W = [[-1.1, 1.9, .48], [1.12, 1.44, .36]];
    const TP = [[0, 1.0, -.48], [0, .76, -.94], [0, .78, -1.3], [0, .98, -1.56], [0, 1.18, -1.68]];
    const browY = 3.27;
    const hips = bone(dino, [0, 1.05, 0]); Z.hips = hips;
    Z.body = bone(hips, [0, 1.45, 0], null, [.95, 1.1, .85]);
    Z.legs = [-1, 1].map(s => bone(hips, [s * .5, .82, 0]));
    Z.tail = []; { let tp = hips; for (let i = 0; i < 4; i++) { tp = bone(tp, TP[i], [-.1, 0, 0]); Z.tail.push(tp); } }
    Z.neck = bone(hips, [0, 2.08, 0]); Z.head = bone(Z.neck, [0, browY - 1.02, .02]);
    Z.jaw = bone(Z.head, [0, 2.5, .08]);
    Z.arms = [-1, 1].map((s, k) => { const a = bone(hips, S[k], [0, 0, s * .35]); a.userData.s = s; return a; });
    const elbows = [0, 1].map(k => bone(Z.arms[k], E[k]));

    /* ---------- лепка тела ---------- */
    const parts = [
      [sd.ell([0, 1.2, 0], [.76, .72, .64]), Z.body, 0],
      [sd.ell([0, 1.82, 0], [.62, .52, .56]), Z.body, .3],
      [sd.ell([0, 2.95, .02], [.9, .78, .7]), Z.head, .3],
      [sd.ell([0, 2.72, .55], [.5, .26, .5]), Z.head, .14],
      [sd.ell([-.46, 2.6, .3], [.36, .3, .32]), Z.head, .12],
      [sd.ell([.46, 2.6, .3], [.36, .3, .32]), Z.head, .12],
      [sd.ell([0, 2.3, .3], [.6, .26, .44]), Z.jaw, .1],
      ...[0, 1].flatMap(k => [
        [sd.cap(S[k], E[k], .24, .21), Z.arms[k], .1],
        [sd.cap(E[k], W[k], .2, .2), elbows[k], .06],
        [sd.ell(W[k], [.24, .23, .24]), elbows[k], .05]]),
      ...[-1, 1].flatMap((s, k) => [
        [sd.cap([s * .5, .9, 0], [s * .52, .3, .04], .3, .28), Z.legs[k], .12],
        [sd.ell([s * .52, .17, .2], [.33, .18, .42]), Z.legs[k], .07]]),
      [sd.cap(TP[0], TP[1], .36, .3), Z.tail[0], .14],
      [sd.cap(TP[1], TP[2], .3, .22), Z.tail[1], .05],
      [sd.cap(TP[2], TP[3], .22, .14), Z.tail[2], .04],
      [sd.cap(TP[3], TP[4], .14, .06), Z.tail[3], .03]
    ];
    // пасть-улыбка: глубокий круглый низ, почти прямая верхняя губа с приподнятыми уголками
    const mEll = sd.ell([0, 2.56, .55], [.55, .42, .5]);
    const mouthCut = (x, y, z) => Math.max(mEll(x, y, z), y - (2.56 + .1 * (x / .55) * (x / .55)));
    const field = (x, y, z) => {
      let d = parts[0][0](x, y, z);
      for (let i = 1; i < parts.length; i++) d = smin(d, parts[i][0](x, y, z), parts[i][2]);
      const m = mouthCut(x, y, z), h = Math.max(.08 - Math.abs(-m - d), 0) / .08; return Math.max(d, -m) + h * h * .08 * .25;
    };
    const m0 = surfaceNets(field, [-1.42, -.02, -1.86], [1.42, 3.8, 1.16], opt.cell || .038);
    const n = m0.pos.length / 3, pos = m0.pos, nor = new Float32Array(n * 3), e = .008;
    const grad = (x, y, z) => [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)];
    for (let i = 0; i < n; i++) {
      let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], g;
      for (let it = 0; it < 2; it++) { const d = field(x, y, z); g = grad(x, y, z); const gg = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1; const s = d * 2 * e / gg; x -= g[0] * s; y -= g[1] * s; z -= g[2] * s; }
      g = grad(x, y, z); const l = Math.hypot(...g) || 1;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; nor[i * 3] = g[0] / l; nor[i * 3 + 1] = g[1] / l; nor[i * 3 + 2] = g[2] / l;
    }
    bones.forEach((b, i) => { b.userData.i = i; });
    const sI = new Uint16Array(n * 4), sW = new Float32Array(n * 4), part = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], ds = parts.map(pp => pp[0](x, y, z)), dm = Math.min(...ds), acc = new Map();
      ds.forEach((d, k) => { const w = Math.exp(-(d - dm) / .05); if (w > .01) acc.set(parts[k][1], (acc.get(parts[k][1]) || 0) + w); });
      const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s2, t) => s2 + t[1], 0);
      top.forEach(([b, w], k) => { sI[i * 4 + k] = b.userData.i; sW[i * 4 + k] = w / sum; });
      part[i] = z < -.5 && y < 1.4 ? 3 : z > .2 && Math.abs(x) < .45 && y > .7 && y < 2.05 ? 4 : 0;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
    geo.setAttribute('skinIndex', new T.BufferAttribute(sI, 4)); geo.setAttribute('skinWeight', new T.BufferAttribute(sW, 4));
    geo.setIndex(new T.BufferAttribute(m0.idx, 1));
    const skinM = mat(0xffffff, { roughness: .42, clearcoat: .55 });
    skinM.onBeforeCompile = sh => {
      sh.vertexShader = 'varying vec3 vBind;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBind = position;');
      sh.fragmentShader = PAINT + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( zavrPaint( vBind ), opacity );');
    };
    skinM.customProgramCacheKey = () => 'zavr-skin-v3';
    const skin = new T.SkinnedMesh(geo, skinM); skin.castShadow = true; skin.frustumCulled = false; dino.add(skin);
    dino.updateMatrixWorld(true); skin.bind(new T.Skeleton(bones));
    Z.skin = skin; Z.belly = null;
    Z.partAt = h => h.object === skin && h.face ? [null, null, null, 'tail', 'belly'][part[h.face.a]] : null;

    const torso = (x, y, z) => smin(parts[0][0](x, y, z), parts[1][0](x, y, z), .3); // только туловище — для пояса
    const surfOf = (fn, o, dir, max = 2) => { const p = V3(...o), d = V3(...dir).normalize(); for (let t = 0; t < max; t += .006) { if (fn(p.x, p.y, p.z) > 0) return p; p.addScaledVector(d, .006); } return p; };
    const surf = (o, dir, max = 2) => { const p = V3(...o), d = V3(...dir).normalize(); for (let t = 0; t < max; t += .006) { if (field(p.x, p.y, p.z) > 0) return p; p.addScaledVector(d, .006); } return p; };
    const at = (parent, wp, rot) => { const g = G(parent); parent.updateMatrixWorld(true); g.position.copy(parent.worldToLocal(wp.isVector3 ? wp.clone() : V3(...wp))); if (rot) g.rotation.set(...rot); return g; };
    const hold = (parent, wp) => { const g = at(parent, wp); dino.updateMatrixWorld(true); const q = new T.Quaternion(); parent.getWorldQuaternion(q); g.quaternion.copy(q.invert()); return g; };

    /* ---------- глаза, брови, зубы, серьга ---------- */
    Z.eyes = [-1, 1].map(s => {
      const e = at(Z.head, surf([s * .235, 3.03, 0], [0, 0, 1]).add(V3(0, 0, -.06)));
      P(new T.SphereGeometry(1, 32, 24), C.white, { parent: e, scale: [.2, .245, .16], outline: .05 });
      const pu = G(e, [-s * .015, -.02, .13]);
      P(new T.SphereGeometry(1, 24, 16), C.iris, { parent: pu, pos: [s * -.015, -.01, .03], scale: [.115, .135, .05], outline: 0 });
      P(new T.SphereGeometry(.036, 10, 8), C.white, { parent: pu, pos: [.035, .05, .06], outline: 0, shadow: false });
      P(new T.SphereGeometry(.016, 8, 6), C.white, { parent: pu, pos: [-.035, -.04, .06], outline: 0, shadow: false });
      const rg = glow(0xff2a2a, .45, 0, e); rg.position.z = .17; e.userData.rage = rg; e.userData.pupil = pu; return e;
    });
    Z.brows = [-1, 1].map(s => { // анимация задаёт y = 1.02 (+мимика) и наклон
      const b = at(Z.head, surf([s * .24, browY, 0], [0, 0, 1]).add(V3(0, 0, .02)), [0, 0, s * .38]);
      P(new T.CapsuleGeometry(.055, .24, 8, 14), C.blueD, { parent: b, rot: [0, 0, PI / 2], scale: [1, 1, .65] }); return b;
    });
    [[-.28, C.white, .065, .17], [.3, C.gold, .06, .15]].forEach(([x, c, r, l]) => {
      const lipY = 2.56 + .1 * (x / .55) * (x / .55), top = surf([x, lipY + .02, .2], [0, 0, 1]); // передний край верхней губы
      P(toothGeo(T, r, l), c, { parent: at(Z.head, V3(x, lipY + .03, top.z - .05)), outline: .1 });
    });
    { const ear = at(Z.head, surf([.4, 2.65, -.1], [1, 0, 0]), [0, PI / 2 - .2, 0]);
      P(new T.SphereGeometry(.04, 10, 8), C.gold, { parent: ear, pos: [0, .02, 0], outline: .1 });
      P(new T.TorusGeometry(.13, .04, 12, 30), C.gold, { parent: ear, pos: [0, -.12, .02], outline: .06 });
      glow(0xffe08a, .4, .45, ear).position.y = -.12; }

    /* ---------- гребни ---------- */
    [[2.18, .26], [1.86, .28], [1.54, .27], [1.24, .23]].forEach(([y, k]) => {
      const p = surf([0, y, -.1], [0, 0, -1]); P(SPK, C.gold, { parent: at(hips, p.add(V3(0, 0, .05)), [-1.4 - (y - 1.6) * .3, 0, 0]), scale: [k, k, k * .9], outline: .06 });
    });
    [[0, .55, .2], [1, .5, .16], [2, .45, .12]].forEach(([i, t, k]) => {
      const a = TP[i], b = TP[i + 1], o = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], p = surf(o, [0, 1, -.3]);
      P(SPK, C.gold, { parent: at(Z.tail[i], p.add(V3(0, -.03, 0)), [-.8, 0, 0]), scale: [k, k, k * .9], outline: .07 });
    });

    /* ---------- когти, пальцы ---------- */
    [-1, 1].forEach((s, k) => { for (let c = -1; c <= 1; c++) {
      const p = surf([s * .52 + c * .13, .12, .2], [0, 0, 1]); P(new T.SphereGeometry(1, 14, 10), C.white, { parent: at(Z.legs[k], p.add(V3(0, 0, -.02))), scale: [.075, .07, .08], outline: .1 }); } });
    const hands = [0, 1].map(k => hold(elbows[k], W[k]));
    hands.forEach((h, k) => { for (let c = -1; c <= 1; c++) P(new T.SphereGeometry(.065, 12, 10), 0, { parent: h, pos: [c * .085, k ? .1 : -.06, .17], outline: .08, mo: { color: 0x1a5ce0 } }); });
    Z.arms.forEach((a, k) => { a.userData.hand = hands[k]; });

    /* ---------- пояс по поверхности тела ---------- */
    { const N = 72, Y = [.86, .94, 1.09, 1.24, 1.32], lift = [.015, .05, .065, .05, .015], pts = [];
      for (let r = 0; r < Y.length; r++) for (let i = 0; i <= N; i++) { const a = i / N * PI * 2, p = surfOf(torso, [0, Y[r], 0], [Math.sin(a), 0, Math.cos(a)], 1.6); p.add(V3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(lift[r])); pts.push(p.x, p.y, p.z); }
      const idx = []; for (let r = 0; r < Y.length - 1; r++) for (let i = 0; i < N; i++) { const a = r * (N + 1) + i, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); g.setIndex(idx); g.computeVertexNormals();
      const sash = G(hips); sash.position.y = -1.05; P(g, C.red, { parent: sash, outline: 0, mo: { side: T.DoubleSide } });
      const front = surf([0, 1.09, 0], [0, 0, 1]);
      const fr = new T.Shape(); fr.moveTo(-.29, -.15); fr.lineTo(.29, -.15); fr.lineTo(.29, .15); fr.lineTo(-.29, .15); fr.lineTo(-.29, -.15);
      const hl = new T.Path(); hl.moveTo(-.18, -.07); hl.lineTo(.18, -.07); hl.lineTo(.18, .07); hl.lineTo(-.18, .07); hl.lineTo(-.18, -.07); fr.holes.push(hl);
      const bg = new T.ExtrudeGeometry(fr, { depth: .04, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 2 }); bg.translate(0, 0, -.02);
      P(bg, C.gold, { parent: at(sash, front.clone().add(V3(0, 0, .085))), outline: .04 });
      P(new T.BoxGeometry(.06, .2, .05), C.goldD, { parent: at(sash, front.clone().add(V3(.05, 0, .1))), outline: 0 });
      const kp = surf([0, 1.05, 0], [Math.sin(1.0), 0, Math.cos(1.0)]), knot = at(sash, kp.add(V3(.02, 0, .02)), [0, 1.0, 0]);
      P(new T.SphereGeometry(.15, 18, 14), C.red, { parent: knot, scale: [1, .85, .75] });
      [[-.06, .22, .85], [.08, -.18, .75]].forEach(([x, r, l]) => {
        const tl = G(knot, [x, -.06, .02]); tl.rotation.z = r;
        P(new T.CapsuleGeometry(.1, .32 * l, 6, 12), C.red, { parent: tl, pos: [0, -.25 * l, 0], scale: [1.1, 1, .3] });
        P(new T.BoxGeometry(.22, .04, .07), C.gold, { parent: tl, pos: [0, -.43 * l - .03, 0], outline: 0 });
      }); }

    /* ---------- ключ: длинный, вертикально в левом кулаке ---------- */
    const key = G(hands[0], [-.16, .02, .06]); Z.key = key; key.rotation.z = .4;
    const keyIn = G(key); keyIn.rotation.z = -.4;
    { const ext = { depth: .05, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 3, curveSegments: 32 };
      const bow = new T.Shape(); for (let i = 0; i <= 96; i++) { const a = i / 96 * PI * 2, r = .19 + .06 * Math.cos(3 * a + PI / 2); bow[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      const hole = new T.Path(); for (let i = 0; i <= 96; i++) { const a = i / 96 * PI * 2, r = .065 + .03 * Math.cos(3 * a + PI / 2); hole[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      bow.holes.push(hole); const bowG = new T.ExtrudeGeometry(bow, ext); bowG.translate(0, 0, -.025);
      P(bowG, C.gold, { parent: keyIn, pos: [0, .62, 0], outline: .05 });
      P(new T.CylinderGeometry(.045, .045, .92, 14), C.gold, { parent: keyIn, pos: [0, -.04, 0], outline: .08 });
      P(new T.TorusGeometry(.06, .026, 8, 18), C.gold, { parent: keyIn, pos: [0, .42, 0], rot: [PI / 2, 0, 0], outline: 0 });
      const bit = new T.Shape(); bit.moveTo(0, 0); bit.lineTo(.17, 0); bit.lineTo(.17, -.06); bit.lineTo(.1, -.06); bit.lineTo(.1, -.1); bit.lineTo(.17, -.1); bit.lineTo(.17, -.17); bit.lineTo(0, -.17);
      const bitG = new T.ExtrudeGeometry(bit, ext); bitG.translate(0, 0, -.025); P(bitG, C.gold, { parent: keyIn, pos: [.03, -.36, 0], outline: .05 }); }
    Z.keyBase = key.position.clone();

    /* ---------- сундук на правой ладони ---------- */
    const chest = G(hands[1], [-.14, .38, .08]); Z.chest = chest; chest.rotation.y = -.15; chest.scale.setScalar(1.12);
    { const woodM = mat(0xffffff, { map: TX.wood }), rb = (w, h, d, r) => { const s2 = new T.Shape(); s2.moveTo(-w / 2 + r, -h / 2); s2.lineTo(w / 2 - r, -h / 2); s2.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); s2.lineTo(w / 2, h / 2 - r); s2.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s2.lineTo(-w / 2 + r, h / 2); s2.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s2.lineTo(-w / 2, -h / 2 + r); s2.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); const g = new T.ExtrudeGeometry(s2, { depth: d - .04, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 2 }); g.translate(0, 0, -(d - .04) / 2); return g; };
      P(rb(.82, .44, .56, .05), 0, { parent: chest, material: woodM, outline: .03 });
      [-.33, .33].forEach(x => P(rb(.09, .47, .6, .03), C.gold, { parent: chest, pos: [x, 0, 0], outline: .03 }));
      P(rb(.86, .07, .6, .02), C.gold, { parent: chest, pos: [0, .2, 0], outline: .02 }); P(rb(.86, .07, .6, .02), C.gold, { parent: chest, pos: [0, -.2, 0], outline: .02 });
      [[-.33, .3], [.33, .3], [-.33, -.3], [.33, -.3]].forEach(([x, z]) => [-.12, .1].forEach(y => P(new T.SphereGeometry(.025, 8, 6), C.goldD, { parent: chest, pos: [x, y, z], outline: 0 })));
      addTreasure(T, kit, TX, C, chest, Z);
      const lid = G(chest, [0, .23, -.29]); Z.lid = lid;
      P(new T.CylinderGeometry(.28, .28, .82, 26, 1, false, 0, PI), 0, { parent: lid, material: woodM, pos: [0, 0, .29], rot: [0, 0, PI / 2] });
      [-.33, .33].forEach(x => P(new T.CylinderGeometry(.3, .3, .09, 26, 1, false, 0, PI), C.gold, { parent: lid, pos: [x, 0, .29], rot: [0, 0, PI / 2], outline: .03 }));
      P(rb(.2, .24, .07, .03), C.gold, { parent: chest, pos: [0, .17, .3], outline: .05 });
      P(new T.CylinderGeometry(.03, .03, .03, 12), C.black, { parent: chest, pos: [0, .19, .345], rot: [PI / 2, 0, 0], outline: 0 });
      P(new T.BoxGeometry(.025, .06, .03), C.black, { parent: chest, pos: [0, .14, .345], outline: 0 }); }

    /* ---------- треуголка: поля над бровями, высокий передний отворот, опущенный задний край ---------- */
    { const HP = hatKit.P, hatP = at(Z.head, [0, 3.18, -.05], [-.16, 0, .05]), hat = G(hatP); Z.hat = hat; Z.hatSpring = { x: 0, v: 0, z: 0, vz: 0 };
      HP(new T.SphereGeometry(1, 40, 20, 0, PI * 2, 0, PI / 2), C.hat, { parent: hat, pos: [0, -.04, -.04], scale: [.74, .9, .72] });
      const br = hatBrim(T, .62, 1.24);
      HP(br.geo, 0, { parent: hat, material: hatKit.mat(C.hat, { side: T.DoubleSide }), outline: 0 });
      HP(new T.TubeGeometry(br.edge, 260, .045, 8, true), C.gold, { parent: hat, outline: 0 });
      { const a = 0, t = .6, e2 = .01, p = br.pos(a, t);
        const X = br.pos(a + e2, t).sub(br.pos(a - e2, t)).normalize(), Y0 = br.pos(a, t + e2).sub(br.pos(a, t - e2)).normalize();
        const Zv = new T.Vector3().crossVectors(X, Y0).normalize(), Y = new T.Vector3().crossVectors(Zv, X);
        const dec = new T.Mesh(new T.PlaneGeometry(.44, .44), new T.MeshBasicMaterial({ map: TX.skull, transparent: true, alphaTest: .4 }));
        dec.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(X, Y, Zv)); dec.position.copy(p).addScaledVector(Zv, .012); hat.add(dec); }
      // большое красное перо слева, уходит назад и вверх
      const fe = G(hat, [-.42, .4, -.1]); fe.rotation.set(-.25, -.15, 1.05);
      HP(featherGeo(T, 1.15, .34, 1.35), C.red, { parent: fe, outline: .03 });
      HP(featherGeo(T, .9, .22, 1.2), C.redD, { parent: fe, pos: [0, 0, -.04], rot: [0, 0, .25], outline: .03 });
      HP(new T.SphereGeometry(.06, 10, 8), C.gold, { parent: fe, outline: .08 }); }

    Z.jawK = .6;
    dino.rotation.y = .1;
    return Z;
  }

  root.ZavrModel.buildZavr3 = buildZavr3;
  root.ZavrModel._lib.studioEnv = studioEnv;
})(typeof window !== 'undefined' ? window : globalThis);
