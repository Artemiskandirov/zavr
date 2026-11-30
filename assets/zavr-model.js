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
    iris: 0x16152a, mouth: 0xb3203a, tongue: 0xff6f8a, blush: 0xff8fb0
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
  function spikeGeo(T) { return smoothLathe(T, [[0, 0], [.56, .04], [.72, .28], [.64, .58], [.36, .86], [0, .96]], 18, 22); }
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
    Z.belly = P(new T.SphereGeometry(1, 48, 32), 0xffffff, { parent: body, pos: [0, -.14, .72], scale: [.74, .84, .36], outline: 0, shadow: false, mo: { map: TX.belly } });
    // золотые гребни по спине
    [[.6, .3], [.26, .33], [-.1, .31], [-.44, .25]].forEach(([y, s]) => {
      const r = radiusAt(prof, y);
      P(SPK, C.gold, { parent: body, pos: [0, y, -r + .07], rot: [-1.3 - y * .25, 0, 0], scale: [s, s, s * .9], outline: .06 });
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

    /* ноги: толстые, большая ступня с тремя белыми когтями */
    Z.legs = [-1, 1].map(s => {
      const g = G(hips, [s * .5, -.5, .05]);
      P(blob(T, [[0, .2, -.06, .32, .42, .32], [0, -.1, .1, .4, .22, .52]], .08, 36, 24), 0, Object.assign({ parent: g, pos: [0, -.25, .06] }, SK));
      for (let k = -1; k <= 1; k++) P(new T.SphereGeometry(1, 14, 10), C.white, { parent: g, pos: [k * .15, -.42, .62 - Math.abs(k) * .06], scale: [.085, .08, .09], outline: .1 });
      return g;
    });

    /* руки согнуты в локте: левая (−x) держит ключ у груди, правая (+x) — сундук на ладони */
    const hold = (parent, pos) => { // точка хвата с осями, выровненными по миру (ключ стоит вертикально, сундук ровно)
      const g = G(parent, pos); dino.updateMatrixWorld(true);
      const q = new T.Quaternion(); parent.getWorldQuaternion(q); g.quaternion.copy(q.invert()); return g;
    };
    Z.arms = [-1, 1].map(s => {
      const g = G(hips, [s * .92, .86, .14]); g.rotation.z = s * .35; g.userData.s = s;
      const up = G(g);
      P(blob(T, [[0, .12, 0, .25, .3, .25], [0, -.2, .02, .23, .24, .23]], .07, 32, 24), 0, Object.assign({ parent: up, pos: [0, -.26, 0] }, SK));
      const elbow = G(up, [0, -.5, .02]); elbow.rotation.set(s < 0 ? -1.95 : -1.2, 0, -s * (s < 0 ? .55 : .4));
      P(blob(T, [[0, .02, 0, .2, .2, .2], [0, -.26, 0, .19, .26, .19]], .07, 32, 24), 0, Object.assign({ parent: elbow, pos: [0, -.04, 0] }, SK));
      const hand = G(elbow, [0, -.42, 0]);
      P(new T.SphereGeometry(.23, 22, 16), 0, Object.assign({ parent: hand, scale: [1, .92, 1] }, SK));
      for (let k = -1; k <= 1; k++) P(new T.SphereGeometry(.075, 12, 10), 0, Object.assign({ parent: hand, pos: [k * .1, -.12, .15], outline: .08 }, SK));
      P(new T.SphereGeometry(.09, 12, 10), 0, Object.assign({ parent: hand, pos: [-s * .17, .06, .1], outline: .08 }, SK));
      g.userData.hand = hand; return g;
    });

    /* ключ с «клеверным» ушком — стоит вертикально в левом кулаке */
    const keyHold = hold(Z.arms[0].userData.hand, [0, .02, .1]);
    const key = G(keyHold, [0, .1, 0]); Z.key = key; key.rotation.z = .4; // анимация «подбросить» крутит rotation.z от базы .4
    const keyIn = G(key); keyIn.rotation.z = -.4; keyIn.scale.setScalar(1.05);
    const ext = { depth: .05, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 3, curveSegments: 32 };
    const bow = new T.Shape(); for (let i = 0; i <= 64; i++) { const a = i / 64 * PI * 2, r = .19 + .025 * Math.cos(3 * a); bow[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const hole = new T.Path(); for (let i = 0; i <= 64; i++) { const a = i / 64 * PI * 2 + PI / 2, r = .075 + .04 * Math.max(0, Math.cos(3 * (a - PI / 2))); hole[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    bow.holes.push(hole);
    const bowG = new T.ExtrudeGeometry(bow, ext); bowG.translate(0, 0, -.025);
    P(bowG, C.gold, { parent: keyIn, pos: [0, .42, 0], outline: .05 });
    P(new T.CylinderGeometry(.045, .045, .62, 12), C.gold, { parent: keyIn, pos: [0, .0, 0], outline: .08 });
    P(new T.TorusGeometry(.06, .025, 8, 16), C.gold, { parent: keyIn, pos: [0, .24, 0], rot: [PI / 2, 0, 0], outline: 0 });
    P(new T.BoxGeometry(.14, .06, .05), C.gold, { parent: keyIn, pos: [.08, -.24, 0], outline: .06 });
    P(new T.BoxGeometry(.1, .05, .05), C.gold, { parent: keyIn, pos: [.06, -.13, 0], outline: .06 });
    Z.keyBase = key.position.clone();

    /* сундук с яйцами — лежит на правой ладони */
    const chestHold = hold(Z.arms[1].userData.hand, [0, 0, 0]);
    const chest = G(chestHold, [.05, .4, .05]); Z.chest = chest; chest.rotation.y = -.25;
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

    /* хвост: толстый у основания, кончик загнут вверх, золотые шишки сверху, светлое брюхо снизу */
    let tp = G(hips, [0, -.32, -.6]); Z.tail = [];
    [[.5, 0], [.42, .05], [.34, .12], [.26, .2], [.19, .27]].forEach(([rad, dy], i, arr) => {
      const g = G(tp, i ? [0, dy, -arr[i - 1][0] * 1.1] : [0, 0, 0]);
      P(new T.SphereGeometry(rad, 24, 18), 0, Object.assign({ parent: g, scale: [1, .9, 1.3] }, SK));
      P(new T.SphereGeometry(rad * .8, 16, 12), C.belly, { parent: g, pos: [0, -rad * .34, 0], scale: [.8, .55, 1.25], outline: 0, shadow: false });
      const k = .3 * rad / .5 + .05; P(SPK, C.gold, { parent: g, pos: [0, rad * .78, -rad * .15], rot: [-.7, 0, 0], scale: [k, k, k * .9], outline: .07 });
      Z.tail.push(g); tp = g;
    });

    /* голова: круглый череп и длинная широкая морда — одна гладкая форма */
    const neck = G(hips, [0, 1.28, .18]); Z.neck = neck; const head = G(neck); Z.head = head;
    P(blob(T, [[0, 0, 0, 1.0, .86, .88], [0, -.03, .62, .74, .3, .7]], .14, 64, 44), 0, Object.assign({ parent: head, pos: [0, .62, 0] }, SK));
    [-1, 1].forEach(s => {
      P(new T.SphereGeometry(1, 10, 8), C.black, { parent: head, pos: [s * .17, .86, 1.2], rot: [-.8, 0, 0], scale: [.055, .04, .03], outline: 0, shadow: false });
      P(new T.SphereGeometry(1, 14, 10), C.blush, { parent: head, pos: [s * .66, .56, .66], rot: [0, s * .75, 0], scale: [.15, .09, .05], outline: 0, shadow: false, mo: { transparent: true, opacity: .75 } });
    });
    // серьга-кольцо слева у Завра (справа на экране)
    const ear = G(head, [.97, .45, .1]); ear.rotation.set(0, PI / 2 - .3, 0);
    P(new T.SphereGeometry(.05, 10, 8), C.gold, { parent: ear, pos: [0, .08, 0], outline: .1 });
    P(new T.TorusGeometry(.14, .04, 10, 28), C.gold, { parent: ear, pos: [0, -.07, 0], outline: .06 });
    glow(0xffe08a, .45, .5, ear).position.y = -.07;
    // пасть открыта буквой «D»: под мордой — большая нижняя челюсть, язык, клыки по углам и золотой зуб
    const jaw = G(head, [0, .31, .24]); Z.jaw = jaw;
    const jl = G(jaw); jl.rotation.x = .5;
    P(blob(T, [[0, 0, 0, .64, .22, .58], [0, .02, .3, .5, .16, .36]], .08, 40, 28), 0, Object.assign({ parent: jl, pos: [0, -.08, .34] }, SK));
    P(new T.SphereGeometry(1, 28, 16), C.mouth, { parent: jl, pos: [0, .07, .3], scale: [.56, .16, .48], outline: 0, shadow: false });
    P(new T.SphereGeometry(1, 20, 12), C.tongue, { parent: jl, pos: [0, .12, .48], scale: [.34, .09, .3], outline: 0, shadow: false });
    [-1, 1].forEach(s => P(toothGeo(T, .05, .1), C.white, { parent: jl, pos: [s * .42, .08, .66], rot: [PI, 0, 0], outline: .1 }));
    [[-.4, C.white, .085], [.4, C.white, .085], [.14, C.gold, .07]].forEach(([x, c, r]) =>
      P(toothGeo(T, r, .19), c, { parent: head, pos: [x, .38 - (Math.abs(x) > .3 ? 0 : .02), 1.1 - Math.abs(x) * .34], outline: .1 }));
    // большие глаза: белок, крупный тёмный зрачок, блик
    Z.eyes = [-1, 1].map(s => {
      const e = G(head, [s * .31, .92, .72]);
      P(new T.SphereGeometry(.3, 28, 20), C.white, { parent: e, scale: [1, 1.12, .72] });
      const pu = G(e, [-s * .02, -.02, .13]);
      P(new T.SphereGeometry(.15, 20, 14), C.iris, { parent: pu, pos: [0, 0, .09], scale: [1, 1.1, .35], outline: 0 });
      P(new T.SphereGeometry(.05, 10, 8), C.white, { parent: pu, pos: [.05, .06, .14], outline: 0, shadow: false });
      P(new T.SphereGeometry(.022, 8, 6), C.white, { parent: pu, pos: [-.05, -.05, .14], outline: 0, shadow: false });
      const rg = glow(0xff2a2a, .6, 0, e); rg.position.z = .2; e.userData.rage = rg; e.userData.pupil = pu; return e;
    });
    Z.brows = [-1, 1].map(s => {
      // позицию по Y и наклон задаёт анимация (база y = 1.02), поэтому подъём зашит в геометрию
      const b = P(new T.CapsuleGeometry(.07, .26, 6, 12), C.blueD, { parent: head, pos: [s * .31, 1.02, .8], rot: [0, 0, s * .3], scale: [1, 1, .6] });
      b.geometry.rotateZ(PI / 2); b.geometry.translate(0, .23, -.02); return b;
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

  root.ZavrModel = { PAL, createKit, buildZavr, buildParrot };
})(typeof window !== 'undefined' ? window : globalThis);
