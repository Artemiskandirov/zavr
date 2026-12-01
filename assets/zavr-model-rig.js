/* Завр со скелетом: assets/models/zavr-rig.glb (собирается dev/rig/build.mjs).
 * loadRig — загрузка GLB без GLTFLoader; rigScene — сцена в нужном масштабе: кости, сетка с весами, сундук, анимации из файла
 * и живые глаза (зрачки и веки рисует шейдер поверх текстуры без нарисованных зрачков); buildZavrRig — интерфейс Z для страницы игры.
 * Требует three.js r149. На странице игры нужны ещё zavr-model.js и zavr-model-v3.js (яйца в сундуке, студийный свет). */
(function (root) {
  'use strict';
  const ZM = root.ZavrModel = root.ZavrModel || {};
  const CT = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const bitmap = blob => createImageBitmap(blob, { imageOrientation: 'none' });

  async function loadRig(url) {
    const buf = await (await fetch(url)).arrayBuffer();
    const jl = new DataView(buf).getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))), BIN = 20 + jl + 8;
    const iv = J.bufferViews[J.images[0].bufferView];
    const img = await bitmap(new Blob([new Uint8Array(buf, BIN + (iv.byteOffset || 0), iv.byteLength)], { type: J.images[0].mimeType }));
    let eyesImg = null; // та же текстура, но без нарисованных зрачков — зрачки рисует шейдер
    if (J.extras && J.extras.eyesTexture) try { eyesImg = await bitmap(await (await fetch(new URL(J.extras.eyesTexture, new URL(url, location.href)))).blob()); } catch (e) { console.warn('Текстура глаз не загрузилась — глаза останутся нарисованными', e); }
    return { J, buf, BIN, img, eyesImg };
  }

  /* ---------- живые глаза: шейдер поверх текстуры ---------- */
  const EYE_VS = ['varying vec3 vBind;', 'vBind = position;'];
  const EYE_FS = `
  #ifdef ZAVR_EYES
  { // глаз — всё, что в рамке глаза не кожа и не бровь (у них красный канал почти ноль): белок вместе с серыми тенями.
    // Зрачок и веко рисуются только по глазу, поэтому край глаза и бровь сами их обрезают.
    // Текстура без зрачков читается до всех условий: внутри условия у видеокарты нет производных для выбора уровня мипмапа,
    // и по краю зоны глаза проступали тонкие тёмные штрихи
    vec4 eyeTex = texture2D(uEyesMap, vUv);
    for (int i = 0; i < 2; i++) {
      vec3 rel = vBind - uEyeC[i];
      if (dot(rel, rel) > uEyeR2[i]) continue;
      vec2 q = vec2(dot(rel, uEyeU[i]), dot(rel, uEyeV[i]));
      vec4 bx = uEyeBox[i]; float mw = (bx.y - bx.x) * .15, mh = (bx.w - bx.z) * .15;
      if (q.x < bx.x - mw || q.x > bx.y + mw || q.y < bx.z - mh || q.y > bx.w + mh) continue;
      // в зоне глаза — текстура без нарисованного зрачка (остальное, например изнанка шляпы с тем же участком текстуры, — исходная)
      diffuseColor.rgb = diffuse * eyeTex.rgb;
      float wht = smoothstep(.05, .16, eyeTex.r);
      float R = uIrisR[i];
      vec2 d = (q - uIris[i]) / R; float r = length(d);
      vec3 iris = mix(vec3(.004, .02, .2), vec3(.06, .38, 1.), smoothstep(-.2, .95, -d.y));      // радужка: тёмный верх, яркий низ
      iris = mix(iris, vec3(.002, .006, .05), smoothstep(.8, .97, r));                           // тёмный ободок
      iris = mix(iris, vec3(0., 0., .012), 1. - smoothstep(.5, .57, r));                         // зрачок
      float hl = max(1. - smoothstep(.17, .23, length(d - vec2(-.3, .36))), 1. - smoothstep(.07, .11, length(d - vec2(.34, -.28))));
      iris = mix(iris, vec3(1.), hl);                                                            // блики
      float inI = (1. - smoothstep(.96, 1.03, r)) * wht;
      diffuseColor.rgb = mix(diffuseColor.rgb, iris, inI);
      // веко: кромка — дуга (ниже посередине), кожа темнее у кромки, тёмная ресничная линия
      float cx = (bx.x + bx.y) * .5, hw = (bx.y - bx.x) * .5, ax = clamp((q.x - cx) / hw, -1., 1.);
      float edge = uLid[i] - (bx.w - bx.z) * .16 * (1. - ax * ax);
      float lidE = R * .05, eye = max(wht, inI), over = smoothstep(edge - lidE, edge + lidE, q.y);
      vec3 lid = uSkin * mix(.5, .88, smoothstep(0., R * .8, q.y - edge));
      diffuseColor.rgb = mix(diffuseColor.rgb, lid, over * eye);
      float lash = (1. - smoothstep(R * .05, R * .15, abs(q.y - edge))) * eye * uLash[i];
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0., .008, .05), lash);                       // ресничная кромка
    }
  }
  #endif
  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.2126, .7152, .0722))), diffuseColor.rgb, uSat); // насыщенность Завра под фон`;
  function eyeMaterial(T, mat, E, S, skin, eyesTex, sat = 1) {
    const V3 = a => new T.Vector3().fromArray(a), U = {
      uEyeC: { value: E.map(e => V3(e.ce).multiplyScalar(S)) }, uEyeU: { value: E.map(e => V3(e.u)) }, uEyeV: { value: E.map(e => V3(e.v)) },
      uEyeR2: { value: E.map(e => (e.re * 1.4 * S) ** 2) }, uEyeBox: { value: E.map(e => new T.Vector4(e.left * S, e.right * S, e.bot * S, e.top * S)) }, uIrisR: { value: E.map(e => e.ri * S) }, uIris: { value: E.map(() => new T.Vector2()) },
      uLid: { value: E.map(e => e.top * S + 1) }, uEyesMap: { value: eyesTex }, uSat: { value: sat }, uLash: { value: [0, 0] }, uSkin: { value: new T.Color().setRGB(...skin.map(v => Math.pow(v / 255, 2.2))) }
    };
    mat.defines = Object.assign(mat.defines || {}, { ZAVR_EYES: '' });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = EYE_VS[0] + '\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  ' + EYE_VS[1]);
      sh.fragmentShader = 'varying vec3 vBind;\nuniform vec3 uEyeC[2]; uniform vec3 uEyeU[2]; uniform vec3 uEyeV[2]; uniform float uEyeR2[2]; uniform vec4 uEyeBox[2]; uniform float uIrisR[2]; uniform vec2 uIris[2]; uniform float uLid[2]; uniform float uLash[2]; uniform vec3 uSkin; uniform sampler2D uEyesMap; uniform float uSat;\n'
        + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>' + EYE_FS);
    };
    mat.customProgramCacheKey = () => 'zavr-rig-eyes';
    // управление: look[i] = [-1..1 вправо, -1..1 вверх], open[i] = 0 (закрыт) … 1 (открыт)
    const eyes = { look: [[0, 0], [0, 0]], open: [1, 1], update() {
      E.forEach((e, i) => {
        const half = (e.right - e.left) / 2 * S, halfV = (e.top - e.bot) / 2 * S, rest = e.iris.map(v => v * S * .55), [lx, ly] = this.look[i];
        U.uIris.value[i].set(rest[0] + lx * half * .5, rest[1] + ly * halfV * .42);
        const o = Math.max(0, Math.min(1, this.open[i]));
        const hgt = e.top - e.bot; U.uLid.value[i] = o >= .999 ? e.top * S + 1 : (e.bot - .12 * hgt + o * hgt * 1.5) * S; // 1 — веко убрано, 0 — глаз закрыт целиком
        U.uLash.value[i] = o >= .999 ? 0 : Math.min(1, (1 - o) * 6);
      });
    } };
    eyes.update();
    return eyes;
  }

  /* ---------- сцена со скелетом ---------- */
  function rigScene(T, data, opt = {}) {
    const { J, buf, BIN } = data, S = opt.scale || 1, env = opt.env || null;
    const acc = i => { const a = J.accessors[i], v = J.bufferViews[a.bufferView], C = CT[a.componentType], o = BIN + (v.byteOffset || 0) + (a.byteOffset || 0); return new C(buf.slice(o, o + a.count * NC[a.type] * C.BYTES_PER_ELEMENT)); };
    const mkTex = img => { const t = new T.Texture(img); t.flipY = false; t.encoding = T.sRGBEncoding; t.anisotropy = 4; t.needsUpdate = true; return t; };
    const withEyes = opt.eyes !== false && data.eyesImg && J.extras && J.extras.eyes, tex = mkTex(data.img), eyesTex = withEyes ? mkTex(data.eyesImg) : null;
    // узлы: кости и группы; все расстояния сразу в масштабе сцены, чтобы у костей не было масштаба
    const jointSet = new Set(J.skins[0].joints), nodes = J.nodes.map((nd, i) => {
      const o = jointSet.has(i) ? new T.Bone() : new T.Group(); o.name = nd.name;
      if (nd.translation) o.position.fromArray(nd.translation).multiplyScalar(S); if (nd.rotation) o.quaternion.fromArray(nd.rotation); if (nd.scale) o.scale.fromArray(nd.scale);
      return o;
    });
    J.nodes.forEach((nd, i) => (nd.children || []).forEach(c => nodes[i].add(nodes[c])));
    const N = Object.fromEntries(nodes.map(o => [o.name, o]));
    const mats = J.materials.map(m => { const p = m.pbrMetallicRoughness, o = { roughness: p.roughnessFactor, metalness: p.metallicFactor, envMap: env, envMapIntensity: env ? .7 : 0 };
      if (p.baseColorTexture) Object.assign(o, { map: tex, envMapIntensity: env ? .45 : 0 }); else o.color = new T.Color().setRGB(...p.baseColorFactor.slice(0, 3));
      const mm = new T.MeshStandardMaterial(o); mm.name = m.name; return mm; });
    const geom = pr => { const g = new T.BufferGeometry(), A = pr.attributes, pos = acc(A.POSITION); for (let k = 0; k < pos.length; k++) pos[k] *= S;
      g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(acc(A.NORMAL), 3));
      if (A.TEXCOORD_0 != null) g.setAttribute('uv', new T.BufferAttribute(acc(A.TEXCOORD_0), 2));
      if (A.JOINTS_0 != null) { g.setAttribute('skinIndex', new T.BufferAttribute(acc(A.JOINTS_0), 4)); g.setAttribute('skinWeight', new T.BufferAttribute(acc(A.WEIGHTS_0), 4, true)); }
      g.setIndex(new T.BufferAttribute(acc(pr.indices), 1)); return g; };
    const top = nodes[J.scenes[0].nodes[0]];
    let skin = null; const pickable = [], eggMeshes = [];
    J.nodes.forEach((nd, i) => { if (nd.mesh == null) return; J.meshes[nd.mesh].primitives.forEach(pr => {
      const mt = mats[pr.material], m = nd.skin != null ? new T.SkinnedMesh(geom(pr), mt) : new T.Mesh(geom(pr), mt);
      m.castShadow = true; m.receiveShadow = true; m.userData.part = nd.skin != null ? 'body' : 'chest'; nodes[i].add(m); pickable.push(m);
      if (/^Egg/.test(mt.name)) eggMeshes.push(m);
      if (nd.skin != null) { skin = m; m.frustumCulled = false; }
    }); });
    { const sk = J.skins[0], ibm = acc(sk.inverseBindMatrices); for (let k = 0; k < sk.joints.length; k++) for (const c of [12, 13, 14]) ibm[k * 16 + c] *= S;
      top.updateMatrixWorld(true); skin.bind(new T.Skeleton(sk.joints.map(j => nodes[j]), sk.joints.map((j, k) => new T.Matrix4().fromArray(ibm, k * 16))), new T.Matrix4()); }
    const clips = J.animations.map(a => new T.AnimationClip(a.name, -1, a.channels.map(c => {
      const s = a.samplers[c.sampler], name = J.nodes[c.target.node].name, tm = acc(s.input), v = acc(s.output);
      if (c.target.path === 'rotation') return new T.QuaternionKeyframeTrack(name + '.quaternion', tm, v);
      for (let k = 0; k < v.length; k++) v[k] *= S; return new T.VectorKeyframeTrack(name + '.position', tm, v);
    })));
    const loops = new Set(J.animations.filter(a => a.extras && a.extras.loop).map(a => a.name));
    const eyes = withEyes ? eyeMaterial(T, skin.material, J.extras.eyes, S, J.extras.skin, eyesTex, opt.saturation || 1) : null;
    return { root: top, N, skin, pickable, eggMeshes, clips, loops, eyes, boneOf: J.skins[0].joints.map(j => J.nodes[j].name), eyeInfo: withEyes ? J.extras.eyes : null, S };
  }

  /* живость поверх анимации: случайные взгляды и моргание (общие для страниц) */
  function eyeLife() {
    let blink = 2 + Math.random() * 2, bt = -1, sacc = 1, target = [0, 0], cur = [0, 0];
    return function (dt, follow) { // follow — [x, y] куда смотреть (или null); возвращает { look, open }
      blink -= dt; if (blink < 0 && bt < 0) { bt = 0; blink = 2.2 + Math.random() * 3.2; if (Math.random() < .15) blink = .25; } // иногда двойное моргание
      let open = 1; if (bt >= 0) { bt += dt; open = bt < .07 ? 1 - bt / .07 : bt < .16 ? (bt - .07) / .09 : 1; if (bt >= .16) bt = -1; }
      sacc -= dt; if (sacc < 0) { sacc = .6 + Math.random() * 2; target = [(Math.random() - .5) * 1.1, (Math.random() - .5) * .7]; }
      const goal = follow ? [follow[0] * .9 + target[0] * .15, follow[1] * .8 + target[1] * .15] : target, k = Math.min(1, dt * 18); // быстрые скачки взгляда
      cur = [cur[0] + (goal[0] - cur[0]) * k, cur[1] + (goal[1] - cur[1]) * k];
      return { look: cur, open };
    };
  }

  /* ---------- Завр для страницы игры: те же «ручки», что у остальных моделей ---------- */
  function buildZavrRig(T, kit, data) {
    const lib = ZM._lib, PAL = ZM.PAL, { G, glow } = kit, env = lib.studioEnv ? lib.studioEnv(T, kit.renderer) : null, S = 4.7;
    const R = rigScene(T, data, { scale: S, env, saturation: root.ZAVR_SAT || 1 }), N = R.N, Z = {};
    const dino = G(); Z.dino = dino; dino.add(R.root); R.root.updateMatrixWorld(true);
    const BONES = R.boneOf, base = {}; BONES.forEach(b => { base[b] = { p: N[b].position.clone(), q: N[b].quaternion.clone() }; });
    const P3 = () => new T.Object3D(), e = new T.Euler(), q = new T.Quaternion();
    const pose = (b, x, y, z, pre) => { q.setFromEuler(e.set(x, y, z)); if (pre) N[b].quaternion.copy(q).multiply(base[b].q); else N[b].quaternion.copy(base[b].q).multiply(q); };
    // «ручки»: страница двигает их, sync переносит движение на кости с подходящей силой
    Z.hips = P3(); Z.hips.position.y = 1.05; Z.body = P3(); Z.body.scale.set(.95, 1.1, .85); Z.neck = P3(); Z.jaw = P3(); Z.jawK = 1;
    Z.legs = [P3(), P3()]; Z.tail = [P3(), P3(), P3()]; Z.hat = P3(); Z.hatSpring = { x: 0, v: 0, z: 0, vz: 0 }; Z.key = P3(); Z.keyBase = new T.Vector3();
    Z.head = P3(); N.Head.add(Z.head); Z.head.position.y = (N.BrowL.position.y + N.BrowR.position.y) / 2 - 1.02; // страница ждёт брови на y = 1.02 в голове
    Z.brows = [P3(), P3()]; Z.brows.forEach(b => { b.position.y = 1.02; });
    Z.arms = [0, 1].map(k => { const o = P3(); o.userData.s = k ? 1 : -1; o.rotation.z = o.userData.s * .35; const hand = P3(); (k ? N.HandR : N.HandL).add(hand); hand.position.x = (k ? 1 : -1) * .5; o.userData.hand = hand; return o; });
    Z.eyes = (R.eyeInfo || [{ ce: [-.07, .66, .2] }, { ce: [.07, .66, .2] }]).map(ei => { const o = P3(), pu = P3(); o.add(pu); o.userData.pupil = pu;
      const rg = glow(0xff2a2a, .45, 0, N.Head); rg.position.copy(N.Head.worldToLocal(new T.Vector3().fromArray(ei.ce).multiplyScalar(S))); rg.position.z += .15; o.userData.rage = rg; return o; });
    // сундук: страница сама вращает его при «показе» и кладёт внутрь светящиеся яйца — для этого нужна группа без своего поворота
    Z.chest = G(N.Chest); [N.ChestBody, N.ChestLid].forEach(o => Z.chest.add(o)); Z.lid = N.ChestLid;
    R.eggMeshes.forEach(m => { m.visible = false; }); // свои яйца в сундуке прячем: их заменяют яйца страницы
    const mat = (c, o = {}) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: .4, envMap: env, envMapIntensity: env ? .7 : 0 }, o));
    const P = (geo, c, o = {}) => { const m = new T.Mesh(geo, o.material || mat(c, o.mo)); if (o.pos) m.position.set(...o.pos); if (o.rot) m.rotation.set(...o.rot); if (o.scale) m.scale.set(...o.scale); if (o.parent) o.parent.add(m); m.castShadow = true; return m; };
    lib.addTreasure(T, { P, G, mat, glow }, lib.textures(T), PAL, Z.chest, Z); Z.eggs.scale.setScalar(1.1);
    Z.eggs.name = 'TreasureEggs'; Z.eggGlow.name = 'TreasureGlow'; Z.beam.name = 'TreasureBeam'; // по именам их находит открытый сундук после победы
    const life = eyeLife(), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    // своя постановка показа сундука («peek»): у этого Завра короткие руки и большая голова, и общий жест страницы
    // (сундук к морде) загоняет сундук в голову. Здесь рука почти прямая — вперёд и вбок, сундук на уровне груди, в стороне от морды
    const aim = d => { d = d.clone().normalize(); return new T.Quaternion().setFromEuler(new T.Euler(0, Math.atan2(-d.z, d.x), Math.asin(d.y))); };
    const qPeekArm = aim(new T.Vector3(.78, -.34, .53)), qPeekHand = aim(new T.Vector3(.6, -.1, .79).applyQuaternion(qPeekArm.clone().invert()));
    Z.sync = function (dt) { // this — объект Завра на странице (там же список действий acts)
      const pk = (this.acts || []).find(a => a.kind === 'peek'), t = pk ? pk.t : 0;
      const hold = pk ? sm(0, .8, t) * (1 - sm(4.6, 5.4, t)) : 0, gaze = hold * (1 - sm(3, 3.4, t)); // держит сундук; смотрит на него до рыка
      const h = Z.hips; N.Hips.position.copy(base.Hips.p); N.Hips.position.y += (h.position.y - 1.05) * .8; pose('Hips', h.rotation.x, h.rotation.y, h.rotation.z); N.Hips.scale.copy(h.scale);
      N.Spine.scale.set(1, 1 + (Z.body.scale.y - 1.1) * .5, 1);
      const nr = Z.neck.rotation, mix = (a, b) => a + (b - a) * gaze, nx = mix(nr.x, .3), ny = mix(nr.y, .22 + .05 * Math.sin(t * 5)), nz = mix(nr.z, -.1);
      pose('Neck', nx * .4, ny * .4, nz * .4); pose('Head', nx * .6, ny * .6, nz * .6);
      pose('Jaw', -.05 + Math.max(Z.jaw.rotation.x, .32 * hold * sm(1.3, 1.7, t)) * .5, 0, 0); // открытая улыбка, когда крышка открыта
      Z.arms.forEach((o, k) => { const s = o.userData.s, f = k ? .7 : .85; pose(k ? 'ArmR' : 'ArmL', o.rotation.x * f, o.rotation.y * f, (o.rotation.z - s * .35) * f, true); });
      N.HandR.quaternion.copy(base.HandR.q);
      if (hold > 0) { N.ArmR.quaternion.slerp(qPeekArm, hold); N.HandR.quaternion.slerp(qPeekHand, hold); }
      // сундук показывается отдельно: вылетает из руки дугой, висит перед Завром справа, открывается, потом возвращается в руку
      const fly = pk ? sm(.05, .7, t) * (1 - sm(4.7, 5.4, t)) : 0;
      Z.chest.position.set(0, 0, 0); Z.chest.scale.setScalar(1 + .22 * fly);
      if (fly > 0) {
        N.Chest.updateWorldMatrix(true, false); const from = N.Chest.getWorldPosition(new T.Vector3());
        const to = dino.localToWorld(new T.Vector3(1.45, 1.6 + .06 * Math.sin(t * 2.4), 1.85)), p = from.lerp(to, fly);
        p.y += Math.sin(Math.PI * fly) * .45 * (t < 2.5 ? 1 : 0);
        Z.chest.position.copy(N.Chest.worldToLocal(p));
      }
      Z.legs.forEach((o, k) => pose(k ? 'LegR' : 'LegL', o.rotation.x * .8, 0, 0));
      Z.tail.forEach((o, k) => pose('Tail' + (k + 1), o.rotation.x * .5, o.rotation.y * .55, 0));
      // шляпа срослась с головой: пружинка и подскок — небольшие, сальто превращается в покачивание
      pose('Hat', Math.sin(Z.hat.rotation.x) * .5, 0, Z.hat.rotation.z * .6); N.Hat.position.copy(base.Hat.p); N.Hat.position.y += Math.min(.1, Z.hat.position.y * .07);
      Z.brows.forEach((b, k) => { const n = k ? 'BrowR' : 'BrowL', up = (b.position.y - 1.02) * .5 + .07 * gaze; N[n].position.copy(base[n].p); N[n].position.y += up; pose(n, 0, 0, b.rotation.z * .8 * (1 - gaze) + (k ? -1 : 1) * .18 * gaze); });
      if (R.eyes) { // зрачки и моргание — из «ручек» глаз страницы, плюс собственные быстрые взгляды; при показе сундука — на сундук
        const l = life(dt, null);
        Z.eyes.forEach((o, i) => { const s = i ? 1 : -1, pu = o.userData.pupil.position, lx = (pu.x + s * .02) / .07, ly = (pu.y + .02) / .06;
          const x = Math.max(-1, Math.min(1, lx + l.look[0] * .35)), y = Math.max(-1, Math.min(1, ly + l.look[1] * .3));
          R.eyes.look[i] = [x + (1 - x) * gaze, y + (-.5 - y) * gaze];
          R.eyes.open[i] = Math.max(o.scale.y, gaze); }); // моргает сама страница; на сокровища — глаза широко открыты
        R.eyes.update();
      }
    };
    Z.partAt = hit => {
      if (hit.object.userData.part === 'chest' && R.pickable.includes(hit.object)) return 'chest';
      if (hit.object !== R.skin || !hit.face) return null;
      const si = R.skin.geometry.attributes.skinIndex, sw = R.skin.geometry.attributes.skinWeight, v = hit.face.a, GET = ['getX', 'getY', 'getZ', 'getW']; let best = 0;
      for (let k = 1; k < 4; k++) if (sw[GET[k]](v) > sw[GET[best]](v)) best = k;
      const b = BONES[si[GET[best]](v)], lp = dino.worldToLocal(hit.point.clone());
      return b === 'Hat' ? 'hat' : /^Tail/.test(b) ? 'tail' : (b === 'Spine' || b === 'Hips' || b === 'Torso') && lp.z > 0 ? 'belly' : null;
    };
    Z.skin = R.skin; Z.belly = null;
    dino.rotation.y = .1;
    return Z;
  }

  Object.assign(ZM, { loadRig, rigScene, eyeLife, buildZavrRig });
})(typeof window !== 'undefined' ? window : globalThis);
