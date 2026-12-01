/* Завр «Сетка Meshy»: форма — модель Meshy (assets/models/zavr-meshy.glb), подготовленная скриптами dev/meshy:
 * облегчение, материалы по участкам, отделённые шляпа/ключ/сундук/крышка, веса скелета растеканием.
 * Здесь: загрузка GLB без GLTFLoader, кости (порядок как в dev/meshy/build.mjs), глянцевые материалы,
 * перенос движений страницы на кости с мягкой амплитудой (Z.sync). Требует zavr-model.js и zavr-model-v3.js.
 */
(function (root) {
  'use strict';
  const BONES = ['hips', 'body', 'legL', 'legR', 'tail0', 'tail1', 'tail2', 'tail3', 'neck', 'head', 'jaw', 'eyeL', 'eyeR', 'browL', 'browR', 'hatP', 'hat', 'armL', 'armR', 'key', 'chest', 'lid'];
  // цвет и свойства материала для каждого участка (порядок как labels в build.mjs)
  const MATS = {
    skin: [0x0a3bd0, { roughness: .4, clearcoat: .55 }], belly: [0xa8ccff, { roughness: .45, clearcoat: .4 }],
    black: [0x1a1d2a, { roughness: .35, clearcoat: .6 }], white: [0xf4f4f6, { roughness: .25, clearcoat: .8 }],
    gold: [0xffb81c, { metalness: .55, roughness: .28, clearcoat: .3 }], red: [0xe02434, { roughness: .45, clearcoat: .3 }],
    mouth: [0x9e1a30, { roughness: .5 }], pink: [0xff7f95, { roughness: .4, clearcoat: .3 }],
    wood: [0x9a5a2c, { roughness: .7, clearcoat: 0 }], dwood: [0x4a2a14, { roughness: .7, clearcoat: 0 }], navy: [0x14307a, { roughness: .4, clearcoat: .5 }]
  };

  function loadMeshy(url) {
    return fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(b => {
      const jl = new DataView(b).getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20, jl))), bin = 20 + jl + 8;
      const CT = { 5126: Float32Array, 5125: Uint32Array, 5121: Uint8Array, 5120: Int8Array }, N = { SCALAR: 1, VEC3: 3, VEC4: 4 };
      const acc = i => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], C = CT[a.componentType]; return new C(b, bin + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * N[a.type]); };
      const at = j.meshes[0].primitives[0].attributes;
      return { pos: acc(at.POSITION), nor: acc(at.NORMAL), col: acc(at.COLOR_0), joints: acc(at.JOINTS_0), weights: acc(at.WEIGHTS_0), part: acc(at._PART), index: acc(j.meshes[0].primitives[0].indices), extras: j.extras };
    });
  }

  function buildZavrMeshy(T, kit, data) {
    const lib = root.ZavrModel._lib, { G, glow } = kit, env = lib.studioEnv(T, kit.renderer), PAL = root.ZavrModel.PAL, Z = {};
    const mat = (c, o = {}) => new T.MeshPhysicalMaterial(Object.assign({ color: c, roughness: .38, metalness: 0, clearcoat: .5, clearcoatRoughness: .28, envMap: env, envMapIntensity: env ? .8 : 0 }, o));
    const P = (geo, c, q = {}) => { const m = new T.Mesh(geo, q.material || mat(c, Object.assign({}, c === PAL.gold || c === PAL.goldD ? MATS.gold[1] : {}, q.mo))); if (q.pos) m.position.set(...q.pos); if (q.rot) m.rotation.set(...q.rot); if (q.scale) m.scale.set(...q.scale); if (q.parent) q.parent.add(m); return m; };
    const S = 2.35, OY = .952, W = (x, y, z) => new T.Vector3(x * S, (y + OY) * S, z * S);

    /* ---------- кости ---------- */
    const dino = G(); Z.dino = dino; const B = {};
    const bone = (name, parent, wp, rot, scale) => {
      const b = new T.Bone(); b.name = name; if (rot) b.rotation.set(...rot); if (scale) b.scale.set(...scale);
      parent.add(b); parent.updateMatrixWorld(true); b.position.copy(parent.worldToLocal(wp.clone())); b.updateMatrixWorld(true); B[name] = b; return b;
    };
    const browY = .412, headW = W(0, browY, .1).sub(new T.Vector3(0, 1.02, 0)); // брови на y = 1.02 в голове, как ждёт анимация
    bone('hips', dino, new T.Vector3(0, 1.05, 0)); bone('body', B.hips, W(0, -.3, 0), null, [.95, 1.1, .85]);
    bone('legL', B.hips, W(-.2, -.62, .05)); bone('legR', B.hips, W(.2, -.62, .05));
    let tp = B.hips; [-.4, -.47, -.53, -.58].forEach((z, i) => { tp = bone('tail' + i, tp, W(0, -.55 - (z + .4) * .5, z), [-.1, 0, 0]); });
    bone('neck', B.hips, headW); bone('head', B.neck, headW); bone('jaw', B.head, W(0, .03, .12));
    bone('eyeL', B.head, W(-.125, .325, .45)); bone('eyeR', B.head, W(.17, .327, .40));
    bone('browL', B.head, W(-.154, browY, .396), [0, 0, -.38]); bone('browR', B.head, W(.177, browY, .39), [0, 0, .38]);
    bone('hatP', B.head, W(0, .5, .05)); bone('hat', B.hatP, W(0, .5, .05));
    bone('armL', B.hips, W(-.3, -.02, .18), [0, 0, -.35]); bone('armR', B.hips, W(.3, -.02, .18), [0, 0, .35]);
    bone('key', B.armL, W(-.53, -.15, .43), [0, 0, .4]); bone('chest', B.armR, W(.43, -.12, .38)); bone('lid', B.chest, W(.43, -.12, .22));
    const bones = BONES.map(n => B[n]);

    Z.hips = B.hips; Z.body = B.body; Z.neck = B.neck; Z.head = B.head; Z.jaw = B.jaw; Z.chest = B.chest; Z.lid = B.lid;
    Z.tail = [B.tail0, B.tail1, B.tail2, B.tail3]; Z.brows = [B.browL, B.browR];
    Z.eyes = [B.eyeL, B.eyeR].map(e => { const pu = new T.Object3D(); e.add(pu); e.userData.pupil = pu; const rg = glow(0xff2a2a, .45, 0, e); rg.position.z = .2; e.userData.rage = rg; return e; });
    // руки, ноги, шляпа и ключ — через «ручки»: анимация крутит их, sync() переносит на кости мягче (руки срощены с телом)
    const proxy = b => { const o = new T.Object3D(); o.position.copy(b.position); o.rotation.copy(b.rotation); return o; };
    Z.arms = [B.armL, B.armR].map((b, k) => { const o = proxy(b); o.userData.s = k ? 1 : -1; o.userData.hand = b; return o; });
    Z.legs = [B.legL, B.legR].map(proxy); Z.hat = proxy(B.hat); Z.key = proxy(B.key); Z.keyBase = B.key.position.clone(); Z.hatSpring = { x: 0, v: 0, z: 0, vz: 0 };
    Z.sync = () => {
      Z.arms.forEach((o, k) => { const b = k ? B.armR : B.armL, s = o.userData.s; b.rotation.set(o.rotation.x * .45, o.rotation.y * .45, s * .35 + (o.rotation.z - s * .35) * .45); });
      Z.legs.forEach((o, k) => (k ? B.legR : B.legL).rotation.set(o.rotation.x * .55, 0, 0));
      B.hat.position.y = Z.hat.position.y * .14; B.hat.rotation.set(Math.sin(Z.hat.rotation.x) * .3, 0, Z.hat.rotation.z); // сальто → подпрыгивание и покачивание
      B.key.position.copy(Z.keyBase).addScaledVector(Z.key.position.clone().sub(Z.keyBase), .3); B.key.rotation.z = .4 + Math.sin(Z.key.rotation.z - .4) * .5;
    };

    /* ---------- сетка ---------- */
    const n = data.pos.length / 3, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = data.pos[i * 3] * S; pos[i * 3 + 1] = (data.pos[i * 3 + 1] + OY) * S; pos[i * 3 + 2] = data.pos[i * 3 + 2] * S; }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new T.InterleavedBufferAttribute(new T.InterleavedBuffer(data.nor, 4), 3, 0, true));
    geo.setAttribute('skinIndex', new T.BufferAttribute(data.joints, 4));
    geo.setAttribute('skinWeight', new T.BufferAttribute(data.weights, 4, true));
    geo.setIndex(new T.BufferAttribute(data.index, 1));
    // цвет — по вершинам (плавные границы участков), свойства материала — по классу вершины в альфе цвета
    const colBuf = new T.InterleavedBuffer(data.col, 4);
    geo.setAttribute('color', new T.InterleavedBufferAttribute(colBuf, 3, 0, true));
    geo.setAttribute('aMat', new T.InterleavedBufferAttribute(colBuf, 1, 3, false));
    const skinM = mat(0xffffff, { vertexColors: true, roughness: .4, clearcoat: .5 });
    skinM.onBeforeCompile = sh => {
      sh.vertexShader = 'attribute float aMat;\nvarying float vMat;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMat = aMat;');
      sh.fragmentShader = 'varying float vMat;\n' + sh.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  if (vMat > 0.5 && vMat < 1.5) { metalnessFactor = 0.55; roughnessFactor = 0.28; }
  else if (vMat > 1.5 && vMat < 2.5) { roughnessFactor = 0.72; }
  else if (vMat > 2.5) { roughnessFactor = 0.22; }`);
    };
    skinM.customProgramCacheKey = () => 'zavr-meshy';
    const labels = data.extras.labels;
    const skin = new T.SkinnedMesh(geo, skinM); skin.castShadow = true; skin.frustumCulled = false; dino.add(skin);
    dino.updateMatrixWorld(true); skin.bind(new T.Skeleton(bones));
    Z.skin = skin; Z.belly = null; Z.jawK = .6;
    const BELLY = labels.indexOf('belly');
    Z.partAt = h => {
      if (h.object !== skin || !h.face) return null; const pt = data.part[h.face.a * 4];
      return pt === 1 ? 'hat' : pt >= 3 ? 'chest' : data.part[h.face.a * 4 + 1] === BELLY ? 'belly' : pos[h.face.a * 3 + 2] < -.42 * S ? 'tail' : null;
    };

    lib.addTreasure(T, { P, G, mat: (c, o) => mat(c, o), glow }, lib.textures(T), PAL, Z.chest, Z); Z.eggs.scale.setScalar(1.25);
    dino.rotation.y = .1;
    return Z;
  }

  Object.assign(root.ZavrModel, { loadMeshy, buildZavrMeshy });
})(typeof window !== 'undefined' ? window : globalThis);
