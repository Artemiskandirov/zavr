/* Завр 3D — переиспользуемая модель для three.js (r149+), без внешних файлов.
 *
 *   const zavr = ZavrModel.buildZavr(THREE);          // или buildZavr(THREE, kit)
 *   scene.add(zavr.dino);
 *   const parrot = ZavrModel.buildParrot(THREE, kit);
 *   scene.add(parrot.root);
 *
 * buildZavr возвращает «скелет» из групп, которые двигает анимация страницы:
 * dino, hips, body, belly, legs[], arms[] (userData.s, userData.hand), key, keyBase,
 * chest, lid, eggs, eggGeo, eggMat, eggGlow, beam, tail[], neck, head, jaw,
 * eyes[] (userData.pupil, userData.rage), brows[], hat, hatSpring.
 * Нейтральная поза: hips.y = 1.05, body.scale = (.95, 1.1, .85), brows.y = 1.02.
 *
 * kit — общие фабрики материалов страницы {P, G, mat, glow}. Без него модуль
 * создаёт свой набор (toon + обводка + контровой свет) через createKit(THREE).
 */
(function (root) {
  'use strict';

  const PAL = {
    blue: 0x0661e6, blue2: 0x2ea6ff, blueD: 0x0838a8, belly: 0xa6d2fb,
    gold: 0xffc300, goldD: 0xe09a00, red: 0xff2a3d, redD: 0xc8102c, hat: 0x1b2238,
    wood: 0xa0522d, egg: 0x41e3d9, eggD: 0x0d8f92, white: 0xffffff, black: 0x14121c,
    iris: 0x5b3414, mouth: 0xa8132e, tongue: 0xff6f8a, blush: 0xff8fb0
  };

  function canvasTex(T, w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c); t.anisotropy = 4; return t;
  }

  /* ---------- kit: toon-материал, обводка, контровой свет ---------- */
  function createKit(T, o = {}) {
    const grad = new T.DataTexture(new Uint8Array([60, 60, 60, 255, 130, 130, 130, 255, 200, 200, 200, 255, 255, 255, 255, 255]), 4, 1, T.RGBAFormat);
    grad.minFilter = grad.magFilter = T.NearestFilter; grad.needsUpdate = true;
    const OUT = new T.MeshBasicMaterial({ color: o.outline || 0x0e0b22, side: T.BackSide });
    const mats = [];
    function rim(m, col, str) {
      m.onBeforeCompile = sh => {
        sh.uniforms.rimC = { value: new T.Color(col) }; sh.uniforms.rimS = { value: str };
        sh.fragmentShader = 'uniform vec3 rimC;uniform float rimS;\n' + sh.fragmentShader.replace('#include <dithering_fragment>',
          '#include <dithering_fragment>\n float rimF=1.0-clamp(dot(normalize(normal),normalize(vViewPosition)),0.,1.);gl_FragColor.rgb+=rimC*pow(rimF,3.5)*rimS;');
      };
      m.customProgramCacheKey = () => 'rim';
    }
    const mat = (c, mo = {}) => {
      const r = mo.rim; const opts = Object.assign({}, mo); delete opts.rim;
      const m = new T.MeshToonMaterial(Object.assign({ color: c, gradientMap: grad }, opts));
      if (r !== false) rim(m, o.rimColor || 0x6cc8ff, .45); mats.push(m); return m;
    };
    function P(geo, c, q = {}) {
      const m = new T.Mesh(geo, q.material || mat(c, q.mo));
      if (q.pos) m.position.set(...q.pos); if (q.rot) m.rotation.set(...q.rot); if (q.scale) m.scale.set(...q.scale);
      m.castShadow = q.shadow !== false;
      if (q.outline !== 0) { const ol = new T.Mesh(geo, OUT); ol.scale.setScalar(1 + (q.outline || .045)); m.add(ol); }
      if (q.parent) q.parent.add(m); return m;
    }
    const G = (parent, pos) => { const g = new T.Group(); if (pos) g.position.set(...pos); if (parent) parent.add(g); return g; };
    const GLOW = canvasTex(T, 128, 128, g => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.2, 'rgba(255,255,255,.75)'); gr.addColorStop(.5, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    });
    const glow = (color, size, op = 1, parent) => {
      const s = new T.Sprite(new T.SpriteMaterial({ map: GLOW, color, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
      s.scale.setScalar(size); if (parent) parent.add(s); return s;
    };
    return { P, G, mat, glow, mats };
  }

  /* ---------- мягкая заливка ---------- */
  // Плавный переход света вместо 4 ступеней: на больших круглых формах ступени читаются как «кольца».
  function softKit(T, kit) {
    const ramp = new T.DataTexture(new Uint8Array([105, 105, 105, 255, 165, 165, 165, 255, 220, 220, 220, 255, 255, 255, 255, 255]), 4, 1, T.RGBAFormat);
    ramp.minFilter = ramp.magFilter = T.LinearFilter; ramp.needsUpdate = true;
    const mat = (c, o = {}) => kit.mat(c, Object.assign({ gradientMap: ramp }, o));
    const P = (geo, c, q = {}) => kit.P(geo, c, q.material ? q : Object.assign({}, q, { mo: Object.assign({ gradientMap: ramp }, q.mo || {}) }));
    return Object.assign({}, kit, { P, mat });
  }

  /* ---------- геометрия ---------- */
  // Цельная гладкая форма из нескольких эллипсоидов (мягкое объединение), без швов на стыках.
  // parts: [[cx, cy, cz, rx, ry, rz], ...] относительно center; center должен лежать внутри каждой части.
  function blob(T, parts, k = .1, w = 48, h = 32) {
    const geo = new T.SphereGeometry(1, w, h), pos = geo.attributes.position, d = new T.Vector3();
    const smax = (a, b) => { const t = Math.min(1, Math.max(0, .5 + .5 * (a - b) / k)); return b + (a - b) * t + k * t * (1 - t); };
    for (let i = 0; i < pos.count; i++) {
      d.fromBufferAttribute(pos, i).normalize(); let r = 0;
      parts.forEach(([cx, cy, cz, rx, ry, rz], j) => {
        const ox = -cx / rx, oy = -cy / ry, oz = -cz / rz, dx = d.x / rx, dy = d.y / ry, dz = d.z / rz;
        const A = dx * dx + dy * dy + dz * dz, B = 2 * (ox * dx + oy * dy + oz * dz), C = ox * ox + oy * oy + oz * oz - 1;
        const t = (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
        r = j ? smax(r, t) : t;
      });
      pos.setXYZ(i, d.x * r, d.y * r, d.z * r);
    }
    geo.computeVertexNormals(); weldNormals(geo); return geo;
  }
  // Сфера дублирует вершины на шве и полюсах — усредняем нормали, иначе виден шов.
  function weldNormals(geo) {
    const p = geo.attributes.position, n = geo.attributes.normal, acc = new Map();
    const key = i => Math.round(p.getX(i) * 1e4) + ',' + Math.round(p.getY(i) * 1e4) + ',' + Math.round(p.getZ(i) * 1e4);
    for (let i = 0; i < p.count; i++) { const k = key(i), a = acc.get(k) || [0, 0, 0]; a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); acc.set(k, a); }
    for (let i = 0; i < p.count; i++) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1; n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
    n.needsUpdate = true;
  }
  // Тело вращения по сглаженному профилю [[r, y], ...] снизу вверх.
  function smoothLathe(T, pts, n = 28, seg = 40) {
    const curve = new T.CatmullRomCurve3(pts.map(([r, y]) => new T.Vector3(r, y, 0)), false, 'centripetal');
    const sm = curve.getPoints(n).map(p => new T.Vector2(Math.max(p.x, 1e-4), p.y));
    const geo = new T.LatheGeometry(sm, seg);
    geo.userData.profile = sm; return geo;
  }
  function radiusAt(profile, y) {
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i - 1], b = profile[i];
      if ((y - a.y) * (y - b.y) <= 0) { const k = (y - a.y) / ((b.y - a.y) || 1); return a.x + (b.x - a.x) * k; }
    }
    return 0;
  }
  // Изогнутый рог/клюв: тело вращения вдоль +Y, согнутое к +Z на угол bend.
  function hornGeo(T, r, len, bend) {
    const geo = smoothLathe(T, [[0, 0], [r, .001], [r * .96, .25 * len], [r * .72, .55 * len], [r * .36, .85 * len], [0, len]], 16, 16);
    const p = geo.attributes.position, R = len / bend;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), z = p.getZ(i), a = bend * y / len; p.setY(i, (R - z) * Math.sin(a)); p.setZ(i, R - (R - z) * Math.cos(a)); }
    geo.computeVertexNormals(); weldNormals(geo); return geo;
  }
  // Зуб со скруглённым кончиком: основание в нуле, кончик смотрит вниз (−Y).
  function toothGeo(T, r, h) { return smoothLathe(T, [[0, -h], [r * .3, -.95 * h], [r * .62, -.75 * h], [r * .92, -.4 * h], [r, 0], [0, 0]], 12, 14); }
  // Каплевидный «гребень»: остриё смотрит по +Y, основание в нуле.
  function spikeGeo(T) { return smoothLathe(T, [[0, 0], [.5, .04], [.62, .25], [.48, .55], [.22, .84], [0, 1]], 16, 18); }
  function eggGeo(T) {
    const pts = []; for (let i = 0; i <= 20; i++) { const a = i / 20 * Math.PI, y = -Math.cos(a); pts.push(new T.Vector2(Math.sin(a) * (1 - .18 * Math.max(0, y)) * .5, y * .66)); }
    return new T.LatheGeometry(pts, 24);
  }
  // Треуголка: поля как поверхность в полярных координатах (a — угол от «вперёд», t — 0..1 от тульи к краю).
  function tricorn(T, r0, R) {
    const lift = (a, t) => {
      const f = Math.max(0, Math.cos(a)), b = Math.max(0, -Math.cos(a));
      const dip = .2 * Math.exp(-Math.pow(a / .32, 2)); // ложбинка посередине переднего поля — две «волны»
      return Math.pow(t, 1.5) * ((.86 - dip) * Math.pow(f, .75) + .42 * Math.pow(b, 1.1) + .06);
    };
    const pos = (a, t) => {
      const f = Math.max(0, Math.cos(a)), b = Math.max(0, -Math.cos(a));
      const r = r0 + (R - r0) * t * (1 - .5 * f * t - .3 * b * t);
      return new T.Vector3(Math.sin(a) * r, lift(a, t), Math.cos(a) * r);
    };
    const NA = 120, NT = 8, v = [], uv = [], idx = [];
    for (let i = 0; i <= NA; i++) for (let j = 0; j <= NT; j++) {
      const a = -Math.PI + i / NA * Math.PI * 2, p = pos(a, j / NT); v.push(p.x, p.y, p.z); uv.push(i / NA, j / NT);
    }
    for (let i = 0; i < NA; i++) for (let j = 0; j < NT; j++) {
      const k = i * (NT + 1) + j, k2 = k + NT + 1; idx.push(k, k2, k + 1, k + 1, k2, k2 + 1);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(v, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const edge = []; for (let i = 0; i < 160; i++) edge.push(pos(-Math.PI + i / 160 * Math.PI * 2, 1));
    return { geo, edge: new T.CatmullRomCurve3(edge, true), pos };
  }

  /* ---------- текстуры ---------- */
  function textures(T) {
    const skull = canvasTex(T, 256, 256, (g) => {
      g.translate(128, 120);
      g.strokeStyle = '#f7f3ea'; g.lineCap = 'round'; g.lineWidth = 22;
      [[-1, 1], [1, -1]].forEach(([s1, s2]) => { g.beginPath(); g.moveTo(-78 * s1, 86); g.lineTo(78 * s1, 24); g.stroke(); });
      g.fillStyle = '#f7f3ea'; [[-82, 90], [-82, 20], [82, 90], [82, 20]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 15, 0, 7); g.fill(); });
      g.beginPath(); g.ellipse(0, -14, 58, 54, 0, 0, 7); g.fill(); g.fillRect(-32, 22, 64, 34);
      g.fillStyle = '#1b2238'; g.beginPath(); g.ellipse(-22, -12, 16, 18, 0, 0, 7); g.ellipse(22, -12, 16, 18, 0, 0, 7); g.fill();
      g.beginPath(); g.moveTo(0, 8); g.lineTo(-8, 22); g.lineTo(8, 22); g.fill();
      for (let i = -1; i <= 1; i++) g.fillRect(i * 14 - 3, 40, 6, 16);
    });
    const wood = canvasTex(T, 256, 128, (g, w, h) => {
      g.fillStyle = '#b8652f'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#a95a28' : '#c06c34'; g.fillRect(0, i * h / 6, w, h / 6 - 3); }
      g.fillStyle = '#6e3417'; for (let i = 1; i < 6; i++) g.fillRect(0, i * h / 6 - 3, w, 3);
      g.strokeStyle = 'rgba(110,52,23,.35)'; g.lineWidth = 2;
      for (let i = 0; i < 18; i++) { const y = Math.random() * h; g.beginPath(); g.moveTo(Math.random() * w, y); g.quadraticCurveTo(Math.random() * w, y + 4, Math.random() * w, y); g.stroke(); }
    });
    // брюшко: складки нарисованы на текстуре (UV сферы: фронт в u = .25, верх в v = 0)
    const belly = canvasTex(T, 1024, 512, (g, w, h) => {
      g.fillStyle = '#' + PAL.belly.toString(16).padStart(6, '0'); g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(64,128,214,.55)'; g.lineCap = 'round'; g.lineWidth = 6;
      [[.27, .085], [.37, .1], [.46, .095]].forEach(([v, span]) => {
        const cx = .25 * w, y = v * h, dx = span * w;
        g.beginPath(); g.moveTo(cx - dx, y - 10); g.quadraticCurveTo(cx, y + 14, cx + dx, y - 10); g.stroke();
      });
    });
    // кожа: едва заметные чешуйки и крапинки; рисуется бесшовно (с переносом через края)
    const skin = canvasTex(T, 256, 256, (g, w, h) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const wrap = (x, y, f) => { for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) f(x + dx, y + dy); };
      for (let row = 0; row < 12; row++) for (let col = 0; col < 12; col++) {
        const x = (col + (row % 2) * .5) * w / 12, y = row * h / 12, r = w / 24 * (.8 + rnd() * .3);
        wrap(x, y, (X, Y) => { g.strokeStyle = 'rgba(40,70,140,.10)'; g.lineWidth = 2; g.beginPath(); g.arc(X, Y, r, .15 * Math.PI, .85 * Math.PI); g.stroke(); });
      }
      for (let i = 0; i < 140; i++) {
        const x = rnd() * w, y = rnd() * h, r = 1 + rnd() * 2.5, light = rnd() < .5;
        wrap(x, y, (X, Y) => { g.fillStyle = light ? 'rgba(255,255,255,.9)' : 'rgba(30,60,130,.12)'; g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill(); });
      }
    });
    skin.wrapS = skin.wrapT = T.RepeatWrapping; skin.repeat.set(5, 3);
    const egg = canvasTex(T, 256, 128, (g, w, h) => {
      g.fillStyle = '#41e3d9'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#9af5ee';
      [[30, 40, 14], [90, 70, 18], [150, 34, 12], [210, 80, 16], [60, 100, 10], [180, 108, 9], [120, 20, 8], [240, 30, 10]].forEach(([x, y, r]) => { g.beginPath(); g.ellipse(x, y, r * 1.3, r, 0, 0, 7); g.fill(); });
    });
    return { skull, wood, egg, belly, skin };
  }

  // Яйца с монетами, сияние и луч внутри сундука: появляются, когда открывается крышка.
  function addTreasure(T, kit, TX, C, chest, Z) {
    const { P, G, mat, glow } = kit;
    const eggs = G(chest, [0, .12, 0]); Z.eggs = eggs; eggs.visible = false;
    Z.eggGeo = eggGeo(T);
    Z.eggMat = mat(0xffffff, { map: TX.egg, emissive: 0x0a6a63 });
    [[-.2, 0, -.08, .2], [.18, .02, -.1, -.2], [0, .07, .06, .1], [-.22, 0, .12, -.3], [.22, 0, .12, .25]].forEach(([x, y, z, r]) =>
      P(Z.eggGeo, 0, { material: Z.eggMat, parent: eggs, pos: [x, y, z], rot: [0, r * 3, r], scale: [.23, .23, .23], outline: .06 }));
    for (let i = 0; i < 7; i++) P(new T.CylinderGeometry(.06, .06, .02, 12), C.gold, { parent: eggs, pos: [(Math.random() - .5) * .55, -.05, (Math.random() - .5) * .35], rot: [Math.random(), 0, Math.random()], outline: 0 });
    Z.eggGlow = glow(0x5ff7e8, 1.6, 0, chest); Z.eggGlow.position.y = .4;
    Z.beam = new T.Mesh(new T.CylinderGeometry(.55, .3, 1.6, 24, 1, true), new T.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0, blending: T.AdditiveBlending, side: T.DoubleSide, depthWrite: false }));
    Z.beam.position.y = 1; chest.add(Z.beam);
    return eggs;
  }

  /* ================= ЗАВР ================= */
  function buildZavr(T, kit, opt = {}) {
    kit = kit || createKit(T);
    const hatKit = kit; kit = softKit(T, kit);
    const { P, G, mat, glow } = kit, C = Object.assign({}, PAL, opt.palette || {});
    const TX = textures(T), SPK = spikeGeo(T), PI = Math.PI;
    const Z = {};

    const skinM = mat(C.blue, { map: TX.skin }), SK = { material: skinM };
    const dino = G(); Z.dino = dino;
    const hips = G(dino, [0, 1.05, 0]); Z.hips = hips;

    /* туловище-«груша»; дышит через body.scale */
    const body = G(hips, [0, .38, 0]); Z.body = body; body.scale.set(.95, 1.1, .85);
    const torsoGeo = smoothLathe(T, [[0, -.95], [.55, -.87], [.9, -.6], [1.02, -.22], [.98, .15], [.86, .5], [.66, .8], [.36, .96], [0, 1.0]]);
    const prof = torsoGeo.userData.profile;
    P(torsoGeo, 0, Object.assign({ parent: body }, SK));
    // светлое брюшко с поперечными складками
    Z.belly = P(new T.SphereGeometry(1, 48, 32), 0xffffff, { parent: body, pos: [0, -.12, .73], scale: [.7, .8, .34], outline: 0, shadow: false, mo: { map: TX.belly } });
    // золотые гребни по спине
    [[.62, .24], [.28, .28], [-.08, .26], [-.42, .2]].forEach(([y, s]) => {
      const r = radiusAt(prof, y);
      P(SPK, C.gold, { parent: body, pos: [0, y, -r + .05], rot: [-1.15 - y * .3, 0, 0], scale: [s, s * 1.05, s * .8], outline: .06 });
    });

    /* пояс-кушак с пряжкой и узлом */
    const sash = G(hips, [0, -.16, 0]);
    { const r = radiusAt(prof, -.5);
      P(smoothLathe(T, [[r, -.19], [r + .09, -.15], [r + .13, 0], [r + .09, .15], [r, .19]], 12, 56), C.red, { parent: sash, scale: [.95, 1, .87], outline: .03 }); }
    const buckle = G(sash, [0, 0, .95]); buckle.rotation.x = -.1;
    P(new T.BoxGeometry(.4, .3, .07), C.gold, { parent: buckle, outline: .05 });
    P(new T.BoxGeometry(.26, .14, .08), C.goldD, { parent: buckle, pos: [0, 0, .01], outline: 0 });
    const knot = G(sash, [.7, -.02, .63]); knot.rotation.y = .8;
    P(new T.SphereGeometry(.2, 18, 14), C.red, { parent: knot, scale: [1, .85, .8] });
    [[-.08, .3, .8], [.1, -.25, .7]].forEach(([x, r, l]) => {
      const tl = G(knot, [x, -.1, .04]); tl.rotation.z = r;
      P(new T.CapsuleGeometry(.11, .3 * l, 6, 12), C.red, { parent: tl, pos: [0, -.24 * l, 0], scale: [1.1, 1, .32] });
      P(new T.BoxGeometry(.22, .035, .08), C.gold, { parent: tl, pos: [0, -.4 * l - .02, 0], outline: 0 });
    });

    /* ноги: толстые, ступня с тремя белыми когтями */
    Z.legs = [-1, 1].map(s => {
      const g = G(hips, [s * .5, -.5, .05]);
      P(blob(T, [[0, .2, -.06, .3, .42, .3], [0, -.1, .08, .36, .2, .46]], .08, 36, 24), 0, Object.assign({ parent: g, pos: [0, -.25, .06] }, SK));
      for (let k = -1; k <= 1; k++) P(new T.SphereGeometry(1, 10, 8), C.white, { parent: g, pos: [k * .14, -.4, .55 - Math.abs(k) * .05], scale: [.065, .07, .07], outline: .12 });
      return g;
    });

    /* руки: в правой (+x) сундук */
    Z.arms = [-1, 1].map(s => {
      const g = G(hips, [s * .9, .84, .14]); const up = G(g);
      P(blob(T, [[0, .2, -.03, .22, .42, .22], [0, -.18, .03, .24, .23, .24]], .07, 32, 24), 0, Object.assign({ parent: up, pos: [0, -.52, .03] }, SK));
      const hand = G(up, [0, -.7, .06]);
      P(new T.SphereGeometry(.1, 12, 10), 0, Object.assign({ parent: hand, pos: [-s * .17, .06, .12], outline: .06 }, SK));
      for (let k = -1; k <= 1; k++) P(new T.SphereGeometry(.035, 8, 6), C.white, { parent: hand, pos: [k * .09, -.21, .1], outline: .12 });
      g.rotation.z = s * .35; g.userData.s = s; g.userData.hand = hand; return g;
    });

    /* ключ с «клеверным» ушком — висит на кольце на поясе */
    const ring = G(sash, [-.62, -.17, .7]); ring.rotation.y = -.72;
    P(new T.TorusGeometry(.07, .022, 8, 20), C.gold, { parent: ring, outline: .08 });
    const key = G(sash, [-.62, -.36, .74]); Z.key = key; key.rotation.set(0, -.72, .4);
    const keyIn = G(key); keyIn.rotation.z = -.4; keyIn.scale.setScalar(.9);
    const ext = { depth: .05, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 3, curveSegments: 32 };
    const bow = new T.Shape(); for (let i = 0; i <= 64; i++) { const a = i / 64 * PI * 2, r = .19 + .025 * Math.cos(3 * a); bow[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const hole = new T.Path(); for (let i = 0; i <= 64; i++) { const a = i / 64 * PI * 2 + PI / 2, r = .075 + .04 * Math.max(0, Math.cos(3 * (a - PI / 2))); hole[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    bow.holes.push(hole);
    const bowG = new T.ExtrudeGeometry(bow, ext); bowG.translate(0, 0, -.025);
    P(bowG, C.gold, { parent: keyIn, pos: [0, .2, 0], outline: .05 });
    P(new T.CylinderGeometry(.045, .045, .55, 12), C.gold, { parent: keyIn, pos: [0, -.15, 0], outline: .08 });
    P(new T.TorusGeometry(.06, .025, 8, 16), C.gold, { parent: keyIn, pos: [0, .02, 0], rot: [PI / 2, 0, 0], outline: 0 });
    P(new T.BoxGeometry(.14, .06, .05), C.gold, { parent: keyIn, pos: [.08, -.36, 0], outline: .06 });
    P(new T.BoxGeometry(.1, .05, .05), C.gold, { parent: keyIn, pos: [.06, -.25, 0], outline: .06 });
    Z.keyBase = key.position.clone();

    /* сундук с яйцами */
    const chest = G(Z.arms[1].userData.hand, [.36, -.04, .16]); Z.chest = chest;
    const woodM = mat(0xffffff, { map: TX.wood });
    P(new T.BoxGeometry(.8, .42, .54), 0, { parent: chest, material: woodM, outline: .03 });
    [-.32, .32].forEach(x => P(new T.BoxGeometry(.08, .44, .56), C.gold, { parent: chest, pos: [x, 0, 0], outline: .03 }));
    P(new T.BoxGeometry(.82, .06, .56), C.gold, { parent: chest, pos: [0, .19, 0], outline: .02 });
    P(new T.BoxGeometry(.82, .06, .56), C.gold, { parent: chest, pos: [0, -.19, 0], outline: .02 });
    [[-.32, .28], [.32, .28], [-.32, -.28], [.32, -.28]].forEach(([x, z]) => P(new T.SphereGeometry(.035, 8, 6), C.goldD, { parent: chest, pos: [x, 0, z], outline: 0 }));
    addTreasure(T, kit, TX, C, chest, Z);
    const lid = G(chest, [0, .22, -.27]); Z.lid = lid;
    P(new T.CylinderGeometry(.27, .27, .8, 22, 1, false, 0, PI), 0, { parent: lid, material: woodM, pos: [0, 0, .27], rot: [0, 0, PI / 2] });
    [-.32, .32].forEach(x => P(new T.CylinderGeometry(.285, .285, .08, 22, 1, false, 0, PI), C.gold, { parent: lid, pos: [x, 0, .27], rot: [0, 0, PI / 2], outline: .03 }));
    P(new T.BoxGeometry(.18, .22, .07), C.gold, { parent: chest, pos: [0, .16, .28], outline: .05 });
    P(new T.CylinderGeometry(.025, .025, .02, 10), C.black, { parent: chest, pos: [0, .18, .32], rot: [PI / 2, 0, 0], outline: 0 });
    P(new T.BoxGeometry(.02, .05, .02), C.black, { parent: chest, pos: [0, .14, .32], outline: 0 });

    /* хвост: толстый, кончик загнут вверх, с гребнями */
    let tp = G(hips, [0, -.3, -.62]); Z.tail = [];
    [[.44, 0], [.36, .03], [.28, .08], [.21, .12], [.15, .14]].forEach(([rad, dy], i, arr) => {
      const g = G(tp, i ? [0, dy, -arr[i - 1][0] * 1.15] : [0, 0, 0]);
      P(new T.SphereGeometry(rad, 22, 16), 0, Object.assign({ parent: g, scale: [1, .92, 1.3] }, SK));
      P(new T.SphereGeometry(rad * .8, 16, 12), C.belly, { parent: g, pos: [0, -rad * .32, 0], scale: [.8, .55, 1.25], outline: 0, shadow: false });
      const s = .32 * rad / .44 + .06; P(SPK, C.gold, { parent: g, pos: [0, rad * .82, -rad * .2], rot: [-.55, 0, 0], scale: [s, s * 1.1, s * .8], outline: .07 });
      Z.tail.push(g); tp = g;
    });

    /* голова */
    const neck = G(hips, [0, 1.28, .2]); Z.neck = neck; const head = G(neck); Z.head = head;
    // голова с широкой мордой — одна гладкая форма
    P(blob(T, [[0, 0, 0, .98, .84, .88], [0, -.09, .56, .8, .34, .64]], .12, 64, 44), 0, Object.assign({ parent: head, pos: [0, .62, 0] }, SK));
    [-1, 1].forEach(s => {
      P(new T.SphereGeometry(1, 10, 8), C.black, { parent: head, pos: [s * .18, .7, 1.1], rot: [-.5, 0, 0], scale: [.05, .035, .03], outline: 0, shadow: false });
      P(new T.SphereGeometry(1, 14, 10), C.blush, { parent: head, pos: [s * .64, .5, .66], rot: [0, s * .7, 0], scale: [.15, .08, .05], outline: 0, shadow: false, mo: { transparent: true, opacity: .7 } });
    });
    // серьга-кольцо слева у Завра (справа на экране)
    const ear = G(head, [.94, .42, .16]); ear.rotation.set(0, PI / 2 - .3, 0);
    P(new T.SphereGeometry(.045, 10, 8), C.gold, { parent: ear, pos: [0, .07, 0], outline: .1 });
    P(new T.TorusGeometry(.12, .035, 10, 26), C.gold, { parent: ear, pos: [0, -.06, 0], outline: .06 });
    glow(0xffe08a, .4, .5, ear).position.y = -.06;
    // челюсть: всегда чуть приоткрыта — улыбка с зубами
    const jaw = G(head, [0, .27, .28]); Z.jaw = jaw;
    const jl = G(jaw); jl.rotation.x = .26;
    P(new T.SphereGeometry(1, 30, 18), 0, Object.assign({ parent: jl, pos: [0, -.06, .26], scale: [.66, .2, .52] }, SK));
    P(new T.SphereGeometry(1, 24, 14), C.mouth, { parent: jl, pos: [0, .06, .24], scale: [.56, .17, .44], outline: 0, shadow: false });
    P(new T.SphereGeometry(1, 16, 10), C.tongue, { parent: jl, pos: [0, .1, .4], scale: [.3, .08, .24], outline: 0, shadow: false });
    [-1, 1].forEach(s => P(toothGeo(T, .045, .1), C.white, { parent: jl, pos: [s * .4, .06, .56], rot: [PI, 0, 0], outline: .1 }));
    [[-.3, C.white, .085], [.3, C.white, .085], [.12, C.gold, .07]].forEach(([x, c, r]) =>
      P(toothGeo(T, r, .17), c, { parent: head, pos: [x, .33, 1.0 - Math.abs(x) * .3], outline: .1 }));
    // большие глаза: белок + карая радужка + зрачок + блик
    Z.eyes = [-1, 1].map(s => {
      const e = G(head, [s * .33, .86, .71]);
      P(new T.SphereGeometry(.27, 28, 20), C.white, { parent: e, scale: [1, 1.15, .75] });
      const pu = G(e, [-s * .02, -.02, .13]);
      P(new T.SphereGeometry(.13, 20, 14), C.iris, { parent: pu, pos: [0, 0, .07], scale: [1, 1.08, .35], outline: 0 });
      P(new T.SphereGeometry(.08, 16, 10), C.black, { parent: pu, pos: [0, 0, .1], scale: [1, 1.08, .35], outline: 0 });
      P(new T.SphereGeometry(.035, 8, 6), C.white, { parent: pu, pos: [.04, .05, .13], outline: 0, shadow: false });
      const rg = glow(0xff2a2a, .6, 0, e); rg.position.z = .2; e.userData.rage = rg; e.userData.pupil = pu; return e;
    });
    Z.brows = [-1, 1].map(s => {
      // позицию по Y и наклон задаёт анимация (база y = 1.02), поэтому подъём зашит в геометрию
      const b = P(new T.CapsuleGeometry(.055, .22, 6, 12), C.blueD, { parent: head, pos: [s * .32, 1.02, .78], rot: [0, 0, s * .3], scale: [1, 1, .6] });
      b.geometry.rotateZ(PI / 2); b.geometry.translate(0, .17, -.04); return b;
    });

    /* треуголка на пружинке */
    const hatP = G(head, [0, 1.3, -.04]); const hat = G(hatP); Z.hat = hat; Z.hatSpring = { x: 0, v: 0, z: 0, vz: 0 };
    hatP.rotation.set(-.1, 0, .07);
    const HP = hatKit.P, hatM = hatKit.mat(C.hat, { side: T.DoubleSide });
    HP(new T.SphereGeometry(.8, 40, 18, 0, PI * 2, 0, PI / 2), C.hat, { parent: hat, pos: [0, -.02, -.02], scale: [1, 1.08, .94] });
    const tc = tricorn(T, .7, 1.32);
    HP(tc.geo, 0, { parent: hat, material: hatM, outline: 0 });
    HP(new T.TubeGeometry(tc.edge, 220, .055, 8, true), C.gold, { parent: hat, outline: 0 });
    hat.add(new T.Mesh(new T.TubeGeometry(tc.edge, 220, .078, 8, true), new T.MeshBasicMaterial({ color: 0x0e0b22, side: T.BackSide })));
    { // череп с костями на переднем поле
      const a = 0, t = .62, e = .01, p = tc.pos(a, t);
      const X = tc.pos(a + e, t).sub(tc.pos(a - e, t)).normalize(), Y0 = tc.pos(a, t + e).sub(tc.pos(a, t - e)).normalize();
      const Zv = new T.Vector3().crossVectors(X, Y0).normalize(), Y = new T.Vector3().crossVectors(Zv, X);
      const dec = new T.Mesh(new T.PlaneGeometry(.46, .46), new T.MeshBasicMaterial({ map: TX.skull, transparent: true, alphaTest: .4 }));
      dec.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(X, Y, Zv)); dec.position.copy(p).addScaledVector(Zv, .012);
      hat.add(dec);
    }
    { // красное перо
      const fe = G(hat, [-.72, .42, .02]); fe.rotation.set(-.3, 0, .42); fe.scale.setScalar(1.25);
      HP(new T.SphereGeometry(.07, 10, 8), C.gold, { parent: fe, outline: .08 });
      [[0, 0, .62, C.red], [-.08, .3, .5, C.redD], [.08, -.28, .48, C.redD]].forEach(([x, r, l, c]) => {
        const g = G(fe); g.rotation.z = r;
        HP(new T.SphereGeometry(1, 16, 12), c, { parent: g, pos: [x, l * .9, 0], rot: [0, 0, -.25], scale: [.12, l, .06], outline: .06 });
      });
    }

    // челюсть у новой модели крупнее: анимация открывает её слабее, чтобы рот не уходил в грудь
    Z.jawK = .55;
    dino.rotation.y = .1;
    return Z;
  }


  /* ================= ЗАВР ИЗ MESHY ================= */
  // Модель Meshy, облегчённая и раскрашенная проекцией референсов (dev/meshy). Скелет и веса вершин
  // строятся здесь по зонам модели; кости называются как части процедурного Завра, поэтому
  // вся анимация страницы (дыхание, голова, руки, хвост, рот, шляпа, крышка сундука, ключ) работает без изменений.
  function loadMeshy(url) {
    return fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(b => {
      const jl = new DataView(b).getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20, jl))), bin = 20 + jl + 8;
      const CT = { 5126: Float32Array, 5125: Uint32Array, 5121: Uint8Array, 5120: Int8Array }, N = { SCALAR: 1, VEC3: 3, VEC4: 4 };
      const acc = i => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], C = CT[a.componentType]; return new C(b, bin + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * N[a.type]); };
      const p = j.meshes[0].primitives[0];
      return { pos: acc(p.attributes.POSITION), nor: acc(p.attributes.NORMAL), col: acc(p.attributes.COLOR_0), index: acc(p.indices) };
    });
  }

  function buildZavrMeshy(T, kit, data) {
    kit = softKit(T, kit || createKit(T));
    const { G, glow } = kit, C = PAL, TX = textures(T), PI = Math.PI, Z = {};
    const S = 2.35, OY = .952; // единицы Meshy → сцена: рост ~4.5, ступни на y = 0
    const M = data.pos, n = M.length / 3, CL = data.col;
    const W = (x, y, z) => new T.Vector3(x * S, (y + OY) * S, z * S);
    const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

    /* кости: те же имена и смысл, что у процедурной модели */
    const dino = G(); Z.dino = dino; const bones = [];
    const bone = (parent, wp, rot, scale) => {
      const b = new T.Bone(); if (rot) b.rotation.set(...rot); if (scale) b.scale.set(...scale);
      parent.add(b); parent.updateMatrixWorld(true); b.position.copy(parent.worldToLocal(wp.clone())); b.updateMatrixWorld(true);
      bones.push(b); return b;
    };
    const hips = bone(dino, new T.Vector3(0, 1.05, 0)); Z.hips = hips;
    Z.body = bone(hips, W(0, -.3, 0), null, [.95, 1.1, .85]);
    Z.legs = [-1, 1].map(s => bone(hips, W(s * .2, -.62, .05)));
    Z.tail = []; let tp = hips; [-.3, -.42, -.53].forEach(z => { tp = bone(tp, W(0, -.55 - (z + .3) * .4, z), [-.1, 0, 0]); Z.tail.push(tp); });
    const browY = (.402 + .422) / 2, headW = W(0, browY, .1).sub(new T.Vector3(0, 1.02, 0)); // брови в голове на y = 1.02, как ждёт анимация
    Z.neck = bone(hips, headW); Z.head = bone(Z.neck, headW);
    Z.jaw = bone(Z.head, W(0, .05, .15));
    Z.eyes = [[-.125, .325, .45], [.17, .327, .40]].map(([x, y, z]) => {
      const e = bone(Z.head, W(x, y, z)); const pu = new T.Object3D(); e.add(pu); e.userData.pupil = pu;
      const rg = glow(0xff2a2a, .6, 0, e); rg.position.z = .2; e.userData.rage = rg; return e;
    });
    Z.brows = [[-.154, .396, -1], [.177, .39, 1]].map(([x, z, s]) => bone(Z.head, W(x, browY, z), [0, 0, s * .38]));
    // шляпа, руки, ноги и ключ управляются «ручками» (proxy): анимация страницы крутит их как у процедурной
    // модели, а sync() переносит движение на кости с меньшей амплитудой — цельная модель Meshy не рвётся
    const hatP = bone(Z.head, W(0, .5, .05)), hatB = bone(hatP, W(0, .5, .05)); Z.hatSpring = { x: 0, v: 0, z: 0, vz: 0 };
    const armB = [-1, 1].map(s => bone(hips, W(s * .3, -.02, .18), [0, 0, s * .35]));
    const keyB = bone(armB[0], W(-.53, -.15, .43), [0, 0, .4]);
    Z.chest = bone(armB[1], W(.43, -.12, .38)); Z.lid = bone(Z.chest, W(.43, -.12, .22));
    const legB = Z.legs; // кости ног
    const proxy = (b, extra) => { const o = new T.Object3D(); o.position.copy(b.position); o.rotation.copy(b.rotation); return Object.assign(o, extra || {}); };
    Z.hat = proxy(hatB); Z.key = proxy(keyB); Z.keyBase = keyB.position.clone();
    Z.arms = armB.map((b, k) => { const o = proxy(b); o.userData.s = k ? 1 : -1; o.userData.hand = b; return o; });
    Z.legs = legB.map(b => proxy(b));
    bones.forEach((b, i) => { b.userData.i = i; });
    Z.sync = () => {
      const AK = .4, LK = .5;
      Z.arms.forEach((o, k) => { const b = armB[k], s = o.userData.s; b.rotation.set(o.rotation.x * AK, o.rotation.y * AK, s * .35 + (o.rotation.z - s * .35) * AK); });
      Z.legs.forEach((o, k) => legB[k].rotation.set(o.rotation.x * LK, o.rotation.y * LK, o.rotation.z * LK));
      hatB.position.y = Z.hat.position.y * .14; hatB.rotation.set(Math.sin(Z.hat.rotation.x) * .35, 0, Z.hat.rotation.z); // сальто → покачивание
      keyB.position.copy(Z.keyBase).addScaledVector(Z.key.position.clone().sub(Z.keyBase), .3); keyB.rotation.z = .4 + Math.sin(Z.key.rotation.z - .4) * .5;
    };

    /* зоны и веса вершин */
    const RIG = new Uint8Array(n), rigBone = [null, hatB, keyB, Z.chest, Z.lid]; // 0 мягкая зона, 1 шляпа, 2 ключ, 3 сундук, 4 крышка
    const TAP = new Uint8Array(n); // 0 тело, 1 шляпа, 2 сундук, 3 хвост, 4 пузо
    const softI = new Uint16Array(n * 4), softW = new Float32Array(n * 4);
    const near = (x, y, z, c, r) => Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]);
    for (let i = 0; i < n; i++) {
      const x = M[i * 3], y = M[i * 3 + 1], z = M[i * 3 + 2];
      const r = CL[i * 4], g = CL[i * 4 + 1], b = CL[i * 4 + 2], ax = Math.abs(x);
      const gold = r > 170 && g > 120 && b < 90 && r - b > 100, black = r < 70 && g < 70 && b < 80, red = r > 170 && g < 90 && b < 100, white = r > 215 && g > 215 && b > 215;
      const blue = b > 150 && r < 110, lightblue = b > 200 && r > 150 && r < 235 && g > 180;
      const face = z > .3 && y < .46 && ax < .32;
      if (x < -.36 && x > -.69 && y > -.44 && y < .13 && z > .3 && gold) RIG[i] = 2;
      else if (x > .18 && x < .68 && y > -.47 && y < .12 && z > .18 && z < .58 && !blue) { RIG[i] = y > -.12 ? 4 : 3; TAP[i] = 2; }
      else if (!face && (y > .47 || (y > .29 && (black || gold || red || (white && y > .55))))) { RIG[i] = 1; TAP[i] = 1; }
      // мягкие веса считаются для всех вершин: на стыке с жёсткой частью вершина раздваивается
      const inf = [];
      const head = sstep(-.16, -.04, y), leg = sstep(-.58, -.68, y), tail = z < -.28 && y < -.25 ? sstep(-.28, -.38, z) : 0;
      let arm = sstep(.27, .36, ax) * sstep(-.52, -.44, y) * (1 - sstep(.02, .12, y)) * (z > -.2 ? 1 : 0); if (red && y < -.3) arm = 0;
      let rest = 1;
      if (head > 0 && arm < .5) {
        const eye = Z.eyes.map((e, k) => 1 - sstep(.75, 1.05, near(x, y, z, k ? [.17, .327, .40] : [-.125, .325, .45], [.1, .1, .12])));
        const brow = [[-.154, .402, .396], [.177, .422, .39]].map(c => 1 - sstep(.7, 1.05, near(x, y, z, c, [.1, .055, .09])));
        const jaw = y < .035 && z > .2 && ax < .34 ? sstep(.035, .0, y) * sstep(.2, .3, z) : 0;
        let hw = head * (1 - arm); rest -= hw;
        eye.forEach((ew, k) => { if (ew > 0) { inf.push([Z.eyes[k], hw * ew]); hw *= 1 - ew; } });
        brow.forEach((bw, k) => { if (bw > 0) { inf.push([Z.brows[k], hw * bw]); hw *= 1 - bw; } });
        if (jaw > 0) { inf.push([Z.jaw, hw * jaw]); hw *= 1 - jaw; }
        inf.push([Z.head, hw]);
      }
      if (arm > 0 && rest > 0) { const aw = arm * rest; inf.push([armB[x < 0 ? 0 : 1], aw]); rest -= aw; }
      if (leg > 0 && rest > 0 && ax > .03) { const lw = leg * rest; inf.push([legB[x < 0 ? 0 : 1], lw]); rest -= lw; }
      if (tail > 0 && rest > 0) {
        const t = Math.min(1.999, Math.max(0, (-.3 - z) / .16)), k = Math.floor(t), f = t - k, tw = tail * rest;
        inf.push([Z.tail[k], tw * (1 - f)], [Z.tail[k + 1], tw * f]); rest -= tw; if (!TAP[i]) TAP[i] = 3;
      }
      if (rest > 0) inf.push([Z.body, rest]);
      if (!TAP[i] && lightblue && ax < .22 && y < 0 && y > -.48 && z > .3) TAP[i] = 4;
      inf.sort((a, b) => b[1] - a[1]); let sum = 0; for (let k = 0; k < 4 && k < inf.length; k++) sum += inf[k][1];
      for (let k = 0; k < 4; k++) { const e = inf[k]; softI[i * 4 + k] = e ? e[0].userData.i : 0; softW[i * 4 + k] = e ? e[1] / sum : 0; }
    }
    /* в жёсткой части остаются только крупные связные куски: мелкие островки (кайма шляпы, «нарисованная» на щеке) — на теле */
    {
      const I0 = data.index, par = new Int32Array(n).map((_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
      for (let t = 0; t < I0.length; t += 3) for (let k = 0; k < 3; k++) { const a = I0[t + k], b = I0[t + (k + 1) % 3]; if (RIG[a] && RIG[a] === RIG[b]) par[find(a)] = find(b); }
      const size = new Map(); for (let i = 0; i < n; i++) if (RIG[i]) { const r = find(i); size.set(r, (size.get(r) || 0) + 1); }
      for (let i = 0; i < n; i++) if (RIG[i] && size.get(find(i)) < 150) { RIG[i] = 0; if (TAP[i] === 1 || TAP[i] === 2) TAP[i] = 0; }
    }
    /* разрез по жёстким частям: треугольник принадлежит одной части, вершины на границе дублируются */
    const I0 = data.index, nt = I0.length / 3, remap = new Int32Array(n * 5).fill(-1), src = [], lab = [], idx = new Uint32Array(I0.length);
    for (let t = 0; t < nt; t++) {
      const a = RIG[I0[t * 3]], b = RIG[I0[t * 3 + 1]], c = RIG[I0[t * 3 + 2]];
      const L = a && (a === b || a === c) ? a : b && b === c ? b : 0;
      for (let k = 0; k < 3; k++) { const v = I0[t * 3 + k], key = v * 5 + L; let u = remap[key]; if (u < 0) { u = remap[key] = src.length; src.push(v); lab.push(L); } idx[t * 3 + k] = u; }
    }
    const nn = src.length, pos = new Float32Array(nn * 3), nor = new Int8Array(nn * 4), col = new Uint8Array(nn * 4);
    const iSkin = new Uint16Array(nn * 4), wSkin = new Float32Array(nn * 4), part = new Uint8Array(nn);
    for (let u = 0; u < nn; u++) {
      const v = src[u], L = lab[u], w = W(M[v * 3], M[v * 3 + 1], M[v * 3 + 2]);
      pos[u * 3] = w.x; pos[u * 3 + 1] = w.y; pos[u * 3 + 2] = w.z;
      for (let k = 0; k < 4; k++) { nor[u * 4 + k] = data.nor[v * 4 + k]; col[u * 4 + k] = CL[v * 4 + k]; }
      if (L) { iSkin[u * 4] = rigBone[L].userData.i; wSkin[u * 4] = 1; part[u] = L === 1 ? 1 : L >= 3 ? 2 : 0; }
      else { for (let k = 0; k < 4; k++) { iSkin[u * 4 + k] = softI[v * 4 + k]; wSkin[u * 4 + k] = softW[v * 4 + k]; } part[u] = TAP[v] === 1 || TAP[v] === 2 ? 0 : TAP[v]; }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new T.InterleavedBufferAttribute(new T.InterleavedBuffer(nor, 4), 3, 0, true));
    geo.setAttribute('color', new T.BufferAttribute(col, 4, true));
    geo.setAttribute('skinIndex', new T.BufferAttribute(iSkin, 4));
    geo.setAttribute('skinWeight', new T.BufferAttribute(wSkin, 4));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    // цвета уже запечены с мягким светом референса — сцена добавляет лишь лёгкую светотень;
    // двусторонний материал: внутри открытого сундука и под шляпой видна стенка, а не дыра
    const ramp = new T.DataTexture(new Uint8Array([165, 165, 165, 255, 205, 205, 205, 255, 236, 236, 236, 255, 255, 255, 255, 255]), 4, 1, T.RGBAFormat);
    ramp.minFilter = ramp.magFilter = T.LinearFilter; ramp.needsUpdate = true;
    const skel = new T.Skeleton(bones);
    const mesh = new T.SkinnedMesh(geo, kit.mat(0xffffff, { vertexColors: true, gradientMap: ramp, rim: false, side: T.DoubleSide }));
    const ol = new T.SkinnedMesh(geo, new T.MeshBasicMaterial({ color: 0x0e0b22, side: T.BackSide }));
    ol.material.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + normal * 0.014;'); };
    [mesh, ol].forEach(m => { m.frustumCulled = false; dino.add(m); });
    mesh.castShadow = true; ol.raycast = () => {};
    dino.updateMatrixWorld(true); mesh.bind(skel); ol.bind(skel, mesh.bindMatrix);
    Z.skin = mesh; Z.belly = null; Z.jawK = .6;
    Z.partAt = h => h.object === mesh && h.face ? ['body', 'hat', 'chest', 'tail', 'belly'][part[h.face.a]] : null;

    addTreasure(T, kit, TX, C, Z.chest, Z); Z.eggs.scale.setScalar(1.25);
    dino.rotation.y = .1;
    return Z;
  }

  /* ================= ПОПУГАЙ ================= */
  function buildParrot(T, kit, opt = {}) {
    kit = softKit(T, kit || createKit(T));
    const { P, G } = kit, PI = Math.PI;
    const RED = 0xe8322e, YEL = 0xffc93a, BLU = 0x1f7fd6, BLU2 = 0x2ea6ff, IVORY = 0xf2ead8, DARK = 0x1d1b26;
    const par = G(); const pbd = G(par); par.scale.setScalar(opt.scale || 1.15);
    // тело-капля
    P(smoothLathe(T, [[0, 0], [.13, .03], [.19, .16], [.18, .32], [.13, .46], [0, .54]], 18, 24), RED, { parent: pbd, pos: [0, .08, 0], rot: [.18, 0, 0] });
    P(new T.SphereGeometry(1, 16, 12), 0xff6a3d, { parent: pbd, pos: [0, .26, .09], scale: [.12, .16, .08], outline: 0, shadow: false });
    // лапки на насесте
    [-1, 1].forEach(s => P(new T.CapsuleGeometry(.025, .08, 4, 8), 0x6d6a78, { parent: pbd, pos: [s * .06, .05, .06], rot: [PI / 2, 0, 0], outline: .15 }));
    // голова
    const phd = G(pbd, [0, .62, .05]);
    P(new T.SphereGeometry(.17, 20, 16), RED, { parent: phd });
    [-1, 1].forEach(s => {
      P(new T.SphereGeometry(1, 14, 10), 0xffffff, { parent: phd, pos: [s * .1, .01, .07], rot: [0, s * .6, 0], scale: [.075, .085, .04], outline: 0 });
      P(new T.SphereGeometry(.035, 10, 8), DARK, { parent: phd, pos: [s * .12, .02, .1], outline: 0 });
      P(new T.SphereGeometry(.012, 6, 6), 0xffffff, { parent: phd, pos: [s * .125, .035, .125], outline: 0, shadow: false });
    });
    // пиратская повязка на правом глазу
    P(new T.SphereGeometry(1, 14, 10), DARK, { parent: phd, pos: [-.12, .02, .11], rot: [0, -.6, 0], scale: [.05, .055, .02], outline: 0 });
    // клюв крючком
    const bk = G(phd, [0, .0, .12]);
    P(hornGeo(T, .07, .2, 1.9), IVORY, { parent: bk, rot: [PI / 2 - .25, 0, 0], scale: [1, 1, 1.1], outline: .07 }); // верхний клюв крючком
    P(hornGeo(T, .045, .08, .5), DARK, { parent: bk, pos: [0, -.045, -.01], rot: [PI / 2 + .35, 0, 0], outline: .08 }); // нижний
    // хохолок
    [[-.25, .09], [0, .12], [.25, .09]].forEach(([r, l]) => P(new T.SphereGeometry(1, 8, 6), RED, { parent: phd, pos: [Math.sin(r) * .08, .17 + l * .5, -.04], rot: [-.5, 0, r], scale: [.025, l, .02], outline: .1 }));
    // крылья: красный — жёлтый — синий
    const wings = [-1, 1].map(s => {
      const w = G(pbd, [s * .17, .48, -.02]);
      P(new T.SphereGeometry(1, 14, 10), RED, { parent: w, pos: [s * .03, -.1, 0], scale: [.06, .16, .13] });
      P(new T.SphereGeometry(1, 12, 10), YEL, { parent: w, pos: [s * .035, -.2, -.02], scale: [.055, .1, .12], outline: .05 });
      P(new T.SphereGeometry(1, 12, 10), BLU, { parent: w, pos: [s * .03, -.32, -.06], rot: [.35, 0, 0], scale: [.05, .16, .09], outline: .05 });
      w.userData.s = s; return w;
    });
    // хвост: длинные перья
    const ptl = G(pbd, [0, .16, -.14]); ptl.rotation.x = -2.55;
    [[BLU, -.06, .12, .4], [RED, 0, 0, .55], [BLU2, .06, -.12, .4]].forEach(([c, x, r, l]) =>
      P(new T.CapsuleGeometry(.035, l, 4, 8), c, { parent: ptl, pos: [x, l / 2 + .05, 0], rot: [0, 0, r], scale: [1, 1, .35], outline: .1 }));
    return { root: par, body: pbd, head: phd, wings };
  }

  root.ZavrModel = { PAL, createKit, buildZavr, buildParrot, loadMeshy, buildZavrMeshy };
})(typeof window !== 'undefined' ? window : globalThis);
