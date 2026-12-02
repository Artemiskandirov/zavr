/* Завр: assets/models/zavr.glb (собирается tools/build-zavr.mjs из модели Blender).
 * loadZavr — загрузка GLB без GLTFLoader; zavrScene — кости, сетка с весами, сундук, анимации из файла и живые глаза
 * (зрачки и веки рисует шейдер поверх текстуры без нарисованных зрачков); eyeLife — случайные взгляды и моргание;
 * makeChest и setChestOpen — сундук отдельно от Завра; studioEnv — окружение для отражений.
 * Требует three.js r149 (js/three.min.js). */
(function (root) {
  'use strict';
  const CT = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const bitmap = blob => createImageBitmap(blob, { imageOrientation: 'none' });

  async function loadZavr(url) {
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
    mat.customProgramCacheKey = () => 'zavr-eyes';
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
  function zavrScene(T, data, opt = {}) {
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

  /* живость поверх анимации: случайные взгляды и моргание  */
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

  /* сундук отдельно от Завра — копия узлов ChestBody и ChestLid (у Завра он в правой руке): показ сундука, открытый сундук
   * на площадке и assets/models/chest.glb. Создаётся закрытым; setChestOpen(g, k, o) открывает его на долю k (0…1): крышка
   * поворачивается по оси X до o.lidAngle, яйца увеличиваются от своего центра до o.eggsScale и поднимаются на o.eggsLift,
   * чтобы были видны над краем */
  const CHEST = new WeakMap(); // крышка и яйца сундука — не в userData, чтобы не попадали в extras при экспорте в glTF
  function makeChest(T, N) {
    const g = new T.Group(), body = N.ChestBody.clone(true), lid = N.ChestLid.clone(true), eggs = []; g.name = 'Chest';
    lid.quaternion.identity();
    [body, lid].forEach(n => n.traverse(m => {
      if (!m.isMesh) return; m.material = m.material.clone(); m.name = m.material.name;
      if (!/^Egg/.test(m.material.name)) return;
      m.material.emissive.setRGB(0, .05, .045); // насыщенные, чуть светятся изнутри
      m.geometry.computeBoundingBox(); eggs.push({ m, c: m.geometry.boundingBox.getCenter(new T.Vector3()), p: m.position.clone() });
    }));
    g.add(body, lid); CHEST.set(g, { lid, eggs, e: new T.Euler(), open: 0 }); return g;
  }
  function setChestOpen(g, k, o) {
    const C = CHEST.get(g), s = 1 + (o.eggsScale - 1) * k; C.open = k;
    C.lid.quaternion.setFromEuler(C.e.set(o.lidAngle * k, 0, 0));
    C.eggs.forEach(({ m, c, p }) => { m.scale.setScalar(s); m.position.copy(p).addScaledVector(c, 1 - s); m.position.y += o.eggsLift * k; });
  }

  /* мягкое студийное окружение для отражений на Завре (светлый верх, два софтбокса) */
  function studioEnv(T, renderer) {
    const sc = new T.Scene();
    sc.add(new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.ShaderMaterial({ side: T.BackSide,
      vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 v; void main(){ gl_FragColor = vec4(mix(vec3(0.22, 0.24, 0.3), vec3(0.92, 0.95, 1.0), smoothstep(-0.35, 0.7, v.y)), 1.0); }' })));
    const box = (w, h, pos, col) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: col, side: T.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); sc.add(m); };
    box(5, 4, [-4, 5, 6], new T.Color(3.2, 3.1, 3.0)); box(4, 6, [6, 3, -5], new T.Color(1.6, 1.9, 2.6)); box(8, 2, [0, -6, 3], new T.Color(.5, .5, .55));
    const pm = new T.PMREMGenerator(renderer), tex = pm.fromScene(sc, .02).texture; pm.dispose(); return tex;
  }

  const chestOpen = g => CHEST.get(g).open;

  root.Zavr = { loadZavr, zavrScene, eyeLife, makeChest, setChestOpen, chestOpen, studioEnv };
})(typeof window !== 'undefined' ? window : globalThis);
