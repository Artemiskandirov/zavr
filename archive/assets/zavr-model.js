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

  // Треуголка с каймой, черепом и пером (дизайн утверждён — не менять).
  function buildHat(T, hatKit, TX, C, G, head, pos) {
    const PI = Math.PI;
    /* треуголка на пружинке */
    const hatP = G(head, pos); const hat = G(hatP);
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

    return hat;
  }

  /* ================= ЗАВР: ЛЕПКА С НУЛЯ ================= */
  // Тело — одна гладкая поверхность из поля расстояний (SDF): туловище, голова с мордой и щеками,
  // челюсть, руки, ноги и хвост плавно сливаются, пасть вырезана внутрь. Поверхность строится
  // алгоритмом Surface Nets, нормали — из градиента поля. Раскраска (брюшко, складки, румянец,
  // ноздри, пасть, язык) считается в шейдере по точке тела. Скелет: веса вершин — по близости к
  // формам, поэтому сгибы плавные. Остальные детали — отдельные меши на костях.
  const sd = {
    ell: (c, r) => (x, y, z) => {
      const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2], k0 = Math.sqrt(px * px + py * py + pz * pz);
      const qx = px / r[0], qy = py / r[1], qz = pz / r[2], k1 = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1e-9; return k0 * (k0 - 1) / k1;
    },
    cap: (a, b, ra, rb) => {
      const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], bb = bx * bx + by * by + bz * bz;
      return (x, y, z) => {
        const px = x - a[0], py = y - a[1], pz = z - a[2], t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / bb));
        return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
      };
    }
  };
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };

  // Surface Nets: вершина в каждой ячейке со сменой знака, четырёхугольник на каждое пересечённое ребро.
  function surfaceNets(f, b0, b1, h) {
    const nx = Math.ceil((b1[0] - b0[0]) / h) + 1, ny = Math.ceil((b1[1] - b0[1]) / h) + 1, nz = Math.ceil((b1[2] - b0[2]) / h) + 1;
    const V = new Float32Array(nx * ny * nz), id = (i, j, k) => i + nx * (j + ny * k);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) V[id(i, j, k)] = f(b0[0] + i * h, b0[1] + j * h, b0[2] + k * h);
    const cid = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k), cell = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), pos = [];
    const C8 = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E12 = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const v8 = new Float32Array(8);
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let neg = 0; for (let c = 0; c < 8; c++) { v8[c] = V[id(i + C8[c][0], j + C8[c][1], k + C8[c][2])]; if (v8[c] < 0) neg++; }
      if (!neg || neg === 8) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of E12) { if ((v8[a] < 0) === (v8[b] < 0)) continue; const t = v8[a] / (v8[a] - v8[b]); sx += C8[a][0] + (C8[b][0] - C8[a][0]) * t; sy += C8[a][1] + (C8[b][1] - C8[a][1]) * t; sz += C8[a][2] + (C8[b][2] - C8[a][2]) * t; n++; }
      cell[cid(i, j, k)] = pos.length / 3; pos.push(b0[0] + (i + sx / n) * h, b0[1] + (j + sy / n) * h, b0[2] + (k + sz / n) * h);
    }
    const idx = [], quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const s0 = V[id(i, j, k)] < 0;
      if (s0 !== (V[id(i + 1, j, k)] < 0)) quad(cell[cid(i, j - 1, k - 1)], cell[cid(i, j, k - 1)], cell[cid(i, j, k)], cell[cid(i, j - 1, k)], !s0);
      if (s0 !== (V[id(i, j + 1, k)] < 0)) quad(cell[cid(i - 1, j, k - 1)], cell[cid(i - 1, j, k)], cell[cid(i, j, k)], cell[cid(i, j, k - 1)], !s0);
      if (s0 !== (V[id(i, j, k + 1)] < 0)) quad(cell[cid(i - 1, j - 1, k)], cell[cid(i, j - 1, k)], cell[cid(i, j, k)], cell[cid(i - 1, j, k)], !s0);
    }
    return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
  }

  // Краска тела в шейдере: координата точки тела в позе сборки (до скелета) → цвет.
  const PAINT = `
varying vec3 vBind;
vec3 zavrPaint(vec3 p){
  vec3 col = vec3(0.04, 0.42, 0.98);
  // светлое брюшко
  float be = length(vec2(p.x / 0.6, (p.y - 1.5) / 0.74));
  float belly = (1.0 - smoothstep(0.96, 1.01, be)) * smoothstep(0.18, 0.4, p.z);
  col = mix(col, vec3(0.72, 0.86, 1.0), belly);
  // складки брюшка — тонкие дуги
  for (int i = 0; i < 3; i++) {
    float xx = p.x / 0.38, yl = 1.98 - float(i) * 0.22 + 0.05 * xx * xx;
    float ln = (1.0 - smoothstep(0.007, 0.018, abs(p.y - yl))) * (1.0 - smoothstep(0.9, 1.0, abs(xx)));
    col = mix(col, vec3(0.42, 0.64, 0.95), ln * belly * 0.85);
  }
  // румянец
  float bl = min(length(vec2((p.x - 0.66) / 0.17, (p.y - 2.62) / 0.1)), length(vec2((p.x + 0.66) / 0.17, (p.y - 2.62) / 0.1)));
  col = mix(col, vec3(1.0, 0.55, 0.7), (1.0 - smoothstep(0.65, 1.0, bl)) * smoothstep(0.3, 0.55, p.z) * 0.8);
  // ноздри
  float ns = min(length(vec2((p.x - 0.16) / 0.06, (p.z - 1.3) / 0.045)), length(vec2((p.x + 0.16) / 0.06, (p.z - 1.3) / 0.045)));
  col = mix(col, vec3(0.03, 0.07, 0.22), (1.0 - smoothstep(0.75, 1.0, ns)) * step(2.72, p.y));
  // пасть: тёмная внутри, язык снизу спереди
  float m = length((p - vec3(0.0, 2.36, 1.02)) / vec3(0.6, 0.15, 0.52));
  float mouth = 1.0 - smoothstep(1.0, 1.08, m);
  vec3 mc = mix(vec3(0.5, 0.05, 0.14), vec3(1.0, 0.45, 0.56), smoothstep(2.34, 2.27, p.y) * smoothstep(0.55, 0.85, p.z));
  col = mix(col, mc, mouth);
  // светлый низ хвоста
  col = mix(col, vec3(0.5, 0.74, 1.0), smoothstep(-0.55, -0.75, p.z) * smoothstep(0.86, 0.66, p.y) * 0.8);
  return col;
}
`;

  function buildZavr(T, kit, opt = {}) {
    kit = kit || createKit(T);
    const hatKit = kit; kit = softKit(T, kit);
    const { P, G, mat, glow } = kit, C = Object.assign({}, PAL, opt.palette || {});
    const TX = textures(T), SPK = spikeGeo(T), PI = Math.PI, Z = {};
    const V3 = (x, y, z) => new T.Vector3(x, y, z);

    /* ---------- скелет (имена и роли — как ждёт анимация страницы) ---------- */
    const dino = G(); Z.dino = dino; const bones = [];
    const bone = (parent, wp, rot, scale) => {
      const b = new T.Bone(); if (rot) b.rotation.set(...rot); if (scale) b.scale.set(...scale);
      parent.add(b); parent.updateMatrixWorld(true); b.position.copy(parent.worldToLocal(V3(...wp))); b.updateMatrixWorld(true); bones.push(b); return b;
    };
    const S = [[-.72, 2.02, .12], [.72, 2.02, .12]], E = [[-1.04, 1.55, .38], [1.07, 1.5, .32]], W = [[-.9, 1.98, .98], [1.0, 1.58, .98]];
    const TP = [[0, 1.0, -.55], [0, .72, -1.0], [0, .7, -1.38], [0, .88, -1.65], [0, 1.1, -1.78]];
    const browY = 3.38;
    const hips = bone(dino, [0, 1.05, 0]); Z.hips = hips;
    Z.body = bone(hips, [0, 1.5, 0], null, [.95, 1.1, .85]);
    Z.legs = [-1, 1].map(s => bone(hips, [s * .48, .98, .02]));
    Z.tail = []; { let tp = hips; for (let i = 0; i < 4; i++) { tp = bone(tp, TP[i], [-.1, 0, 0]); Z.tail.push(tp); } }
    Z.neck = bone(hips, [0, 2.2, .05]); Z.head = bone(Z.neck, [0, browY - 1.02, .05]);
    Z.jaw = bone(Z.head, [0, 2.44, .3]);
    Z.arms = [-1, 1].map((s, k) => { const a = bone(hips, S[k], [0, 0, s * .35]); a.userData.s = s; return a; });
    const elbows = [0, 1].map(k => bone(Z.arms[k], E[k]));

    /* ---------- лепка тела ---------- */
    const parts = [ // [поле, кость, мягкость слияния]
      [sd.ell([0, 1.25, .02], [.98, .8, .86]), Z.body, 0],
      [sd.ell([0, 1.9, 0], [.8, .62, .74]), Z.body, .3],
      [sd.ell([0, 3.0, .05], [.98, .84, .88]), Z.head, .35],
      [sd.ell([0, 2.62, .78], [.8, .33, .68]), Z.head, .16],
      [sd.ell([-.58, 2.56, .5], [.38, .34, .36]), Z.head, .14],
      [sd.ell([.58, 2.56, .5], [.38, .34, .36]), Z.head, .14],
      [sd.ell([0, 2.2, .66], [.7, .27, .62]), Z.jaw, .12],
      ...[0, 1].flatMap(k => [
        [sd.cap(S[k], E[k], .26, .22), Z.arms[k], .12],
        [sd.cap(E[k], W[k], .21, .2), elbows[k], .07],
        [sd.ell(W[k], [.26, .24, .26]), elbows[k], .06]]),
      ...[-1, 1].flatMap((s, k) => [
        [sd.cap([s * .48, 1.0, .02], [s * .55, .42, .12], .36, .33), Z.legs[k], .15],
        [sd.ell([s * .56, .2, .36], [.38, .21, .52]), Z.legs[k], .08]]),
      [sd.cap(TP[0], TP[1], .44, .36), Z.tail[0], .15],
      [sd.cap(TP[1], TP[2], .36, .27), Z.tail[1], .06],
      [sd.cap(TP[2], TP[3], .27, .17), Z.tail[2], .05],
      [sd.cap(TP[3], TP[4], .17, .07), Z.tail[3], .04]
    ];
    const mouthCut = sd.ell([0, 2.36, 1.02], [.6, .15, .52]);
    const field = (x, y, z) => {
      let d = parts[0][0](x, y, z);
      for (let i = 1; i < parts.length; i++) d = smin(d, parts[i][0](x, y, z), parts[i][2]);
      const m = mouthCut(x, y, z), h = Math.max(.05 - Math.abs(-m - d), 0) / .05; return Math.max(d, -m) + h * h * .05 * .25; // вырезать пасть
    };
    const mesh0 = surfaceNets(field, [-1.45, -.02, -2.0], [1.45, 3.92, 1.62], opt.cell || .045);
    const n = mesh0.pos.length / 3, pos = mesh0.pos, nor = new Float32Array(n * 3), e = .01;
    const grad = (x, y, z) => [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)];
    for (let i = 0; i < n; i++) { // притянуть вершину к поверхности и взять нормаль из градиента
      let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], g;
      for (let it = 0; it < 2; it++) { const d = field(x, y, z); g = grad(x, y, z); const gg = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1; const s = d * 2 * e / gg; x -= g[0] * s; y -= g[1] * s; z -= g[2] * s; }
      g = grad(x, y, z); const l = Math.hypot(...g) || 1;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; nor[i * 3] = g[0] / l; nor[i * 3 + 1] = g[1] / l; nor[i * 3 + 2] = g[2] / l;
    }
    /* веса скелета: чем ближе форма, тем сильнее её кость */
    bones.forEach((b, i) => { b.userData.i = i; });
    const sI = new Uint16Array(n * 4), sW = new Float32Array(n * 4), part = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], ds = parts.map(pp => pp[0](x, y, z)), dm = Math.min(...ds), acc = new Map();
      ds.forEach((d, k) => { const w = Math.exp(-(d - dm) / .06); if (w > .01) acc.set(parts[k][1], (acc.get(parts[k][1]) || 0) + w); });
      const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, t) => s + t[1], 0);
      top.forEach(([b, w], k) => { sI[i * 4 + k] = b.userData.i; sW[i * 4 + k] = w / sum; });
      part[i] = z < -.55 && y < 1.45 ? 3 : z > .25 && Math.abs(x) < .62 && y > .95 && y < 2.15 ? 4 : 0;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
    geo.setAttribute('skinIndex', new T.BufferAttribute(sI, 4));
    geo.setAttribute('skinWeight', new T.BufferAttribute(sW, 4));
    geo.setIndex(new T.BufferAttribute(mesh0.idx, 1));
    const skinM = mat(0xffffff, {}), prevCompile = skinM.onBeforeCompile;
    skinM.onBeforeCompile = (sh, r) => {
      if (prevCompile) prevCompile(sh, r);
      sh.vertexShader = 'varying vec3 vBind;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBind = position;');
      sh.fragmentShader = PAINT + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( zavrPaint( vBind ), opacity );');
    };
    skinM.customProgramCacheKey = () => 'zavr-skin';
    const skin = new T.SkinnedMesh(geo, skinM), ol = new T.SkinnedMesh(geo, new T.MeshBasicMaterial({ color: 0x0e0b22, side: T.BackSide }));
    ol.material.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + normal * 0.03;'); };
    ol.raycast = () => {}; skin.castShadow = true;
    [skin, ol].forEach(m => { m.frustumCulled = false; dino.add(m); });
    dino.updateMatrixWorld(true); const skel = new T.Skeleton(bones); skin.bind(skel); ol.bind(skel, skin.bindMatrix);
    Z.skin = skin; Z.belly = null;
    Z.partAt = h => h.object === skin && h.face ? [null, null, null, 'tail', 'belly'][part[h.face.a]] : null;

    // точка на поверхности тела: идём из точки o по направлению dir, пока не выйдем наружу
    const surf = (o, dir, max = 2) => { const p = V3(...o), d = V3(...dir).normalize(); for (let t = 0; t < max; t += .01) { if (field(p.x, p.y, p.z) > 0) return p; p.addScaledVector(d, .01); } return p; };
    const at = (parent, wp, rot) => { const g = G(parent); parent.updateMatrixWorld(true); g.position.copy(parent.worldToLocal(wp.clone ? wp.clone() : V3(...wp))); if (rot) g.rotation.set(...rot); return g; };
    const hold = (parent, wp) => { const g = at(parent, wp); dino.updateMatrixWorld(true); const q = new T.Quaternion(); parent.getWorldQuaternion(q); g.quaternion.copy(q.invert()); return g; };

    /* ---------- глаза, брови, зубы, серьга ---------- */
    Z.eyes = [-1, 1].map(s => {
      const e = at(Z.head, [s * .29, 3.02, .8]);
      P(new T.SphereGeometry(.3, 32, 24), C.white, { parent: e, scale: [1, 1.13, .7] });
      const pu = G(e, [-s * .02, -.02, .13]);
      P(new T.SphereGeometry(.155, 24, 16), C.iris, { parent: pu, pos: [s * -.01, -.01, .08], scale: [1, 1.12, .35], outline: 0 });
      P(new T.SphereGeometry(.055, 10, 8), C.white, { parent: pu, pos: [.05, .07, .14], outline: 0, shadow: false });
      P(new T.SphereGeometry(.025, 8, 6), C.white, { parent: pu, pos: [-.05, -.05, .14], outline: 0, shadow: false });
      const rg = glow(0xff2a2a, .6, 0, e); rg.position.z = .2; e.userData.rage = rg; e.userData.pupil = pu; return e;
    });
    Z.brows = [-1, 1].map(s => { // анимация задаёт y = 1.02 (+мимика) и наклон
      const b = at(Z.head, [s * .3, browY, .97], [0, 0, s * .38]);
      P(new T.CapsuleGeometry(.075, .3, 8, 14), C.blueD, { parent: b, rot: [0, 0, PI / 2], scale: [1, 1, .62] }); return b;
    });
    [[-.45, C.white, .085, .19], [.45, C.white, .085, .19], [.15, C.gold, .07, .16]].forEach(([x, c, r, l]) => {
      const top = surf([x, 2.6, 1.0 - Math.abs(x) * .2], [0, -1, .15]); // нижний край верхней губы
      P(toothGeo(T, r, l), c, { parent: at(Z.head, top.add(V3(0, .04, -.02))), outline: .1 });
    });
    [-1, 1].forEach(s => { const lip = surf([s * .36, 2.1, 1.0], [0, 1, .2]); P(toothGeo(T, .05, .1), C.white, { parent: at(Z.jaw, lip.add(V3(0, -.03, -.02))), rot: [PI, 0, 0], outline: .1 }); });
    { const ear = at(Z.head, surf([.5, 2.74, .12], [1, 0, 0]), [0, PI / 2 - .3, 0]);
      P(new T.SphereGeometry(.05, 10, 8), C.gold, { parent: ear, pos: [0, .02, 0], outline: .1 });
      P(new T.TorusGeometry(.15, .042, 12, 30), C.gold, { parent: ear, pos: [0, -.14, .02], outline: .06 });
      glow(0xffe08a, .45, .5, ear).position.y = -.14; }

    /* ---------- гребни по спине и хвосту (на поверхности) ---------- */
    [[2.3, .3], [1.95, .33], [1.6, .32], [1.27, .27]].forEach(([y, k]) => {
      const p = surf([0, y, -.2], [0, 0, -1]); P(SPK, C.gold, { parent: at(hips, p.add(V3(0, 0, .06)), [-1.35 - (y - 1.6) * .3, 0, 0]), scale: [k, k, k * .9], outline: .06 });
    });
    [[TP[0], TP[1], .55, .25, 0], [TP[1], TP[2], .5, .2, 1], [TP[2], TP[3], .5, .15, 2], [TP[3], TP[4], .4, .1, 3]].forEach(([a, b, t, k, i]) => {
      const o = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], p = surf(o, [0, 1, -.25]);
      P(SPK, C.gold, { parent: at(Z.tail[i], p.add(V3(0, -.04, 0)), [-.75, 0, 0]), scale: [k, k, k * .9], outline: .07 });
    });

    /* ---------- когти, пальцы ---------- */
    [-1, 1].forEach((s, k) => { for (let c = -1; c <= 1; c++) {
      const p = surf([s * .56 + c * .15, .14, .4], [0, 0, 1]); P(new T.SphereGeometry(1, 14, 10), C.white, { parent: at(Z.legs[k], p.add(V3(0, 0, -.02))), scale: [.085, .08, .09], outline: .1 }); } });
    const hands = [0, 1].map(k => hold(elbows[k], W[k]));
    hands.forEach((h, k) => { const s = k ? 1 : -1; for (let c = -1; c <= 1; c++) P(new T.SphereGeometry(.08, 12, 10), 0, { parent: h, pos: [c * .1 - s * .02, k ? .12 : -.08, .2], outline: .08, mo: { color: C.blue } }); });
    Z.arms.forEach((a, k) => { a.userData.hand = hands[k]; });

    /* ---------- пояс по реальной поверхности тела ---------- */
    { const N = 72, Y = [1.0, 1.08, 1.2, 1.32, 1.4], lift = [.02, .06, .075, .06, .02], pts = [];
      for (let r = 0; r < Y.length; r++) for (let i = 0; i <= N; i++) { const a = i / N * PI * 2, p = surf([0, Y[r], 0], [Math.sin(a), 0, Math.cos(a)], 2); p.add(V3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(lift[r])); pts.push(p.x, p.y, p.z); }
      const idx = []; for (let r = 0; r < Y.length - 1; r++) for (let i = 0; i < N; i++) { const a = r * (N + 1) + i, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); g.setIndex(idx); g.computeVertexNormals();
      const sash = G(hips); sash.position.y = -1.05; P(g, C.red, { parent: sash, outline: 0, mo: { side: T.DoubleSide } });
      const front = surf([0, 1.2, 0], [0, 0, 1]); // пряжка — золотая рамка
      const fr = new T.Shape(); fr.moveTo(-.22, -.16); fr.lineTo(.22, -.16); fr.lineTo(.22, .16); fr.lineTo(-.22, .16); fr.lineTo(-.22, -.16);
      const hl = new T.Path(); hl.moveTo(-.12, -.07); hl.lineTo(.12, -.07); hl.lineTo(.12, .07); hl.lineTo(-.12, .07); hl.lineTo(-.12, -.07); fr.holes.push(hl);
      const bg = new T.ExtrudeGeometry(fr, { depth: .04, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 2 }); bg.translate(0, 0, -.02);
      P(bg, C.gold, { parent: at(sash, front.clone().add(V3(0, 0, .09))), outline: .04 });
      P(new T.BoxGeometry(.07, .2, .05), C.goldD, { parent: at(sash, front.clone().add(V3(.04, 0, .11))), outline: 0 });
      const kp = surf([0, 1.16, 0], [Math.sin(.95), 0, Math.cos(.95)]), knot = at(sash, kp.add(V3(.03, 0, .03)), [0, .95, 0]); // узел на правом боку
      P(new T.SphereGeometry(.17, 18, 14), C.red, { parent: knot, scale: [1, .85, .75] });
      [[-.07, .25, .85], [.09, -.22, .72]].forEach(([x, r, l]) => {
        const tl = G(knot, [x, -.08, .02]); tl.rotation.z = r;
        P(new T.CapsuleGeometry(.11, .3 * l, 6, 12), C.red, { parent: tl, pos: [0, -.24 * l, 0], scale: [1.1, 1, .3] });
        P(new T.BoxGeometry(.24, .04, .07), C.gold, { parent: tl, pos: [0, -.41 * l - .03, 0], outline: 0 });
      }); }

    /* ---------- ключ вертикально в левом кулаке ---------- */
    const key = G(hands[0], [.02, .08, .1]); Z.key = key; key.rotation.z = .4; // анимация «подбросить» крутит rotation.z от базы .4
    const keyIn = G(key); keyIn.rotation.z = -.4;
    { const ext = { depth: .05, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 3, curveSegments: 32 };
      const bow = new T.Shape(); for (let i = 0; i <= 96; i++) { const a = i / 96 * PI * 2, r = .2 + .04 * Math.cos(3 * a + PI / 2); bow[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      const hole = new T.Path(); for (let i = 0; i <= 96; i++) { const a = i / 96 * PI * 2, r = .07 + .035 * Math.cos(3 * a + PI / 2); hole[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      bow.holes.push(hole); const bowG = new T.ExtrudeGeometry(bow, ext); bowG.translate(0, 0, -.025);
      P(bowG, C.gold, { parent: keyIn, pos: [0, .44, 0], outline: .05 });
      P(new T.CylinderGeometry(.05, .05, .66, 14), C.gold, { parent: keyIn, outline: .08 });
      P(new T.TorusGeometry(.065, .028, 8, 18), C.gold, { parent: keyIn, pos: [0, .25, 0], rot: [PI / 2, 0, 0], outline: 0 });
      const bit = new T.Shape(); bit.moveTo(0, 0); bit.lineTo(.16, 0); bit.lineTo(.16, -.06); bit.lineTo(.1, -.06); bit.lineTo(.1, -.1); bit.lineTo(.16, -.1); bit.lineTo(.16, -.16); bit.lineTo(0, -.16);
      const bitG = new T.ExtrudeGeometry(bit, ext); bitG.translate(0, 0, -.025); P(bitG, C.gold, { parent: keyIn, pos: [.03, -.16, 0], outline: .05 }); }
    Z.keyBase = key.position.clone();

    /* ---------- сундук на правой ладони ---------- */
    const chest = G(hands[1], [0, .44, .02]); Z.chest = chest; chest.rotation.y = -.2;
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

    /* ---------- треуголка ---------- */
    Z.hat = buildHat(T, hatKit, TX, C, G, Z.head, [0, 1.32, -.04]); Z.hatSpring = { x: 0, v: 0, z: 0, vz: 0 };

    Z.jawK = .6;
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

  root.ZavrModel = { PAL, createKit, buildZavr, buildParrot,
    // инструменты лепки для других версий модели (zavr-model-v3.js)
    _lib: { sd, smin, surfaceNets, softKit, textures, addTreasure, spikeGeo, toothGeo, smoothLathe, canvasTex } };
})(typeof window !== 'undefined' ? window : globalThis);
