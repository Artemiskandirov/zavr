/* Фон Завра: ночное небо со звёздами, луна, облака, море с волнами, башня с чистой площадкой, пиратский флаг,
 * дальние башни, корабль, дождь и далёкие молнии. Мультяшный свет (MeshToonMaterial + подсветка по краю) и тёмные контуры.
 * buildWorld(T, renderer, opt) → { scene, set, tex, lights, update(dt), strike() }.
 * set — статичная часть сцены (башня, площадка, фонарь, флаг, дальние башни, корабль, море, луна): tools/export.html сохраняет её
 * в assets/models/environment.glb, tex — текстуры фона (сохраняются в assets/textures). Площадка — круг радиусом 3.3 на высоте 0.
 * Требует three.js r149. */
(function (root) {
  'use strict';

  function buildWorld(T, renderer, opt = {}) {
    const rf = (a, b) => a + Math.random() * (b - a), ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return new T.CanvasTexture(c); };

    /* ---------- текстуры ---------- */
    const tex = {};
    tex.glow = canvasTex(128, 128, g => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.2, 'rgba(255,255,255,.75)'); gr.addColorStop(.5, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
    tex.cloud = canvasTex(128, 128, g => { for (let i = 0; i < 14; i++) { const x = 40 + Math.random() * 48, y = 40 + Math.random() * 48, r = 18 + Math.random() * 26, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); } });
    tex.brick = canvasTex(256, 256, x => { x.fillStyle = '#454b62'; x.fillRect(0, 0, 256, 256);
      for (let row = 0; row < 8; row++) for (let col = -1; col < 6; col++) { const off = row % 2 ? 25 : 0, v = ri(-16, 16); x.fillStyle = `rgb(${110 + v},${118 + v},${142 + v})`; x.fillRect(col * 51 + off + 3, row * 32 + 3, 46, 26);
        x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(col * 51 + off + 3, row * 32 + 3, 46, 4); if (Math.random() < .25) { x.fillStyle = 'rgba(70,110,70,.35)'; x.fillRect(col * 51 + off + 3, row * 32 + 22, 46, 7); } } });
    tex.brick.wrapS = tex.brick.wrapT = T.RepeatWrapping; tex.brick.repeat.set(5, 3);
    tex.flag = canvasTex(256, 160, (g, w, h) => { g.fillStyle = '#111018'; g.fillRect(0, 0, w, h); g.fillStyle = '#f3efe4'; g.beginPath(); g.arc(128, 66, 30, 0, 7); g.fill(); g.fillRect(110, 84, 36, 22);
      g.fillStyle = '#111018'; g.beginPath(); g.arc(116, 64, 8, 0, 7); g.arc(140, 64, 8, 0, 7); g.fill(); g.fillRect(125, 74, 6, 9);
      g.strokeStyle = '#f3efe4'; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(80, 112); g.lineTo(176, 142); g.moveTo(176, 112); g.lineTo(80, 142); g.stroke(); });
    // мультяшный свет: 4 ступени яркости
    tex.ramp = new T.DataTexture(new Uint8Array([60, 60, 60, 255, 130, 130, 130, 255, 200, 200, 200, 255, 255, 255, 255, 255]), 4, 1, T.RGBAFormat);
    tex.ramp.minFilter = tex.ramp.magFilter = T.NearestFilter; tex.ramp.needsUpdate = true;

    /* ---------- материалы и помощники ---------- */
    const OUT = new T.MeshBasicMaterial({ color: 0x0e0b22, side: T.BackSide }); // контур: чуть увеличенная копия, видна только изнанка
    const rim = (m, col, str) => { m.onBeforeCompile = sh => { sh.uniforms.rimC = { value: new T.Color(col) }; sh.uniforms.rimS = { value: str };
      sh.fragmentShader = 'uniform vec3 rimC;uniform float rimS;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n float rimF=1.0-clamp(dot(normalize(normal),normalize(vViewPosition)),0.,1.);gl_FragColor.rgb+=rimC*pow(rimF,3.5)*rimS;'); };
      m.customProgramCacheKey = () => 'rim'; };
    const mat = (c, o = {}) => { const useRim = o.rim !== false; o = Object.assign({}, o); delete o.rim; const m = new T.MeshToonMaterial(Object.assign({ color: c, gradientMap: tex.ramp }, o)); if (useRim) rim(m, 0x6cc8ff, .45); return m; };
    const P = (geo, c, o = {}) => { const m = new T.Mesh(geo, o.material || mat(c, o.mo)); if (o.name) m.name = o.name; if (o.pos) m.position.set(...o.pos); if (o.rot) m.rotation.set(...o.rot);
      m.castShadow = o.shadow !== false; if (o.outline !== 0) { const ol = new T.Mesh(geo, OUT); ol.scale.setScalar(1 + (o.outline || .045)); ol.userData.outline = true; m.add(ol); } if (o.parent) o.parent.add(m); return m; };
    const G = (parent, pos, name) => { const g = new T.Group(); if (name) g.name = name; if (pos) g.position.set(...pos); if (parent) parent.add(g); return g; };
    const glow = (color, size, op, parent) => { const s = new T.Sprite(new T.SpriteMaterial({ map: tex.glow, color, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false, fog: false })); s.scale.setScalar(size); if (parent) parent.add(s); return s; };

    const scene = new T.Scene(); scene.fog = new T.FogExp2(0x1a2452, .022);
    const set = G(scene, null, 'Environment');

    /* ---------- небо, луна, облака ---------- */
    const sky = new T.Mesh(new T.SphereGeometry(200, 32, 16), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new T.Color(0x070b26) }, bot: { value: new T.Color(0x3d5aa0) }, flash: { value: 0 }, t: { value: 0 } },
      vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform vec3 top;uniform vec3 bot;uniform float flash;uniform float t;varying vec3 vP;
        float h21(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
        void main(){float h=clamp(vP.y*1.5+.18,0.,1.);vec3 c=mix(bot,top,h);
          vec2 st=vP.xz/(vP.y+.35)*40.;float s=step(.997,h21(floor(st)))*smoothstep(.25,.7,h)*(.6+.4*sin(t*3.+h21(floor(st))*20.));c+=s*vec3(.8,.85,1.)*.7;
          c+=flash*vec3(.55,.6,.9)*(1.-h*.35);gl_FragColor=vec4(c,1.);}` }));
    sky.name = 'Sky'; scene.add(sky);
    const moon = G(set, [-30, 21, -62], 'Moon'); moon.add(new T.Mesh(new T.SphereGeometry(3.2, 32, 16), new T.MeshBasicMaterial({ color: 0xfff3c9, fog: false })));
    glow(0xbfd4ff, 26, .55, moon); glow(0xfff1c4, 12, .6, moon);
    const clouds = G(scene, null, 'Clouds'), cloudMats = [];
    for (let i = 0; i < 26; i++) { const m = new T.SpriteMaterial({ map: tex.cloud, color: 0x2b3768, transparent: true, opacity: .95, depthWrite: false }); cloudMats.push(m);
      const s = new T.Sprite(m), ring = i < 17; s.position.set(ring ? ri(-55, 55) : ri(-30, 30), ring ? ri(11, 22) : ri(16, 26), ring ? -ri(40, 70) : -ri(25, 45));
      s.scale.set(ri(14, 26), ri(7, 12), 1); s.userData.v = .3 + Math.random() * .6; clouds.add(s); }

    /* ---------- свет ---------- */
    const hemi = new T.HemisphereLight(0xa8bcff, 0x2a2040, .85); scene.add(hemi);
    const moonL = new T.DirectionalLight(0xe6edff, .9); moonL.position.set(5, 14, 10); moonL.castShadow = true; moonL.shadow.mapSize.set(1024, 1024);
    Object.assign(moonL.shadow.camera, { left: -7, right: 7, top: 8, bottom: -4, near: 1, far: 40 }); moonL.shadow.bias = -.002; scene.add(moonL);
    const rimL = new T.DirectionalLight(0x58d6ff, 1.1); rimL.position.set(-6, 6, -8); scene.add(rimL);
    const flashL = new T.PointLight(0xcfe0ff, 0, 140); flashL.position.set(-8, 22, -10); scene.add(flashL);

    /* ---------- море с волнами ---------- */
    const seaG = new T.PlaneGeometry(260, 260, 44, 44); seaG.rotateX(-Math.PI / 2); const seaBase = seaG.attributes.position.array.slice();
    const sea = new T.Mesh(seaG, new T.MeshToonMaterial({ color: 0x123063, gradientMap: tex.ramp, flatShading: true })); sea.name = 'Sea'; sea.position.y = -10; set.add(sea);
    const waves = t => { const pa = seaG.attributes.position.array; for (let i = 0; i < pa.length; i += 3) { const x = seaBase[i], z = seaBase[i + 2]; pa[i + 1] = Math.sin(x * .12 + t * 1.1) * .45 + Math.cos(z * .16 + t * .8) * .35 + Math.sin((x + z) * .3 + t * 2) * .1; }
      seaG.attributes.position.needsUpdate = true; seaG.computeVertexNormals(); };
    waves(0);

    /* ---------- башня с площадкой ---------- */
    const tower = P(new T.CylinderGeometry(3.3, 3.8, 10, 40, 1, true), 0, { name: 'Tower', material: mat(0xffffff, { map: tex.brick, rim: false }), pos: [0, -5, 0], outline: .012 }); tower.receiveShadow = true; set.add(tower);
    const platform = P(new T.CylinderGeometry(3.3, 3.3, .3, 40), 0x5d6680, { name: 'Platform', pos: [0, -.15, 0], outline: .02 }); platform.receiveShadow = true; set.add(platform);
    // фонарь на стене башни
    const lan = G(set, [0, -2.4, 3.62], 'Lantern'); P(new T.BoxGeometry(.7, .9, .3), 0x2a2238, { parent: lan, outline: .05 });
    P(new T.BoxGeometry(.5, .7, .32), 0xffd56b, { parent: lan, material: new T.MeshBasicMaterial({ color: 0xffd56b }), outline: 0 }); const lanGlow = glow(0xffaa44, 3.4, .9, lan);
    const lanL = new T.PointLight(0xffa040, 2.2, 9); lanL.position.set(0, -2.1, 4.5); scene.add(lanL);
    // пиратский флаг
    set.add(P(new T.CylinderGeometry(.05, .06, 3.6, 8), 0x3a2a1a, { name: 'FlagPole', pos: [-2.5, 1.8, -1.6], outline: .1 }));
    const flagG = new T.PlaneGeometry(1.6, 1, 16, 8); flagG.translate(.8, 0, 0); const flagBase = flagG.attributes.position.array.slice();
    const flag = new T.Mesh(flagG, new T.MeshToonMaterial({ map: tex.flag, gradientMap: tex.ramp, side: T.DoubleSide })); flag.name = 'Flag'; flag.position.set(-2.5, 3.1, -1.6); set.add(flag);

    /* ---------- дальние башни и корабль ---------- */
    [[-15, -24, .7], [17, -30, .9]].forEach(([x, z, s], i) => { const g = G(set, [x, -10, z], 'FarTower' + (i + 1)); g.scale.setScalar(s);
      P(new T.CylinderGeometry(2, 2.4, 14, 20), 0x3a4260, { parent: g, pos: [0, 7, 0], outline: .02, rim: false });
      P(new T.ConeGeometry(2.6, 3.2, 20), 0x2c2246, { parent: g, pos: [0, 15.6, 0], outline: .03 });
      glow(0xffb050, 2.4, .85, g).position.set(0, 10, 2.2); glow(0xffb050, 1.6, .7, g).position.set(.8, 6, 2.1); });
    const ship = G(set, [12, -9.6, -22], 'Ship'); ship.scale.setScalar(.8); ship.rotation.y = -.6;
    P(new T.BoxGeometry(6, 1.3, 1.8), 0x3b2416, { parent: ship, pos: [0, .6, 0], outline: .03 }); P(new T.BoxGeometry(1.6, 1, 1.8), 0x3b2416, { parent: ship, pos: [-2.6, 1.6, 0], outline: .03 });
    [[-.6, 5], [1.6, 4.2]].forEach(([x, h]) => { P(new T.CylinderGeometry(.08, .1, h, 6), 0x2a1a10, { parent: ship, pos: [x, 1.2 + h / 2, 0], outline: .1 });
      P(new T.PlaneGeometry(1.8, h * .55, 4, 4), 0xd8cfb8, { parent: ship, pos: [x + .05, 1.6 + h * .45, .1], outline: 0, mo: { side: T.DoubleSide, rim: false } }); });
    glow(0xffb050, 1.8, .9, ship).position.set(-2.6, 2.4, .95);

    /* ---------- дождь: 900 штрихов, падают со скоростью 20–30 ---------- */
    const RN = 900, rpos = new Float32Array(RN * 6), rainV = new Float32Array(RN);
    for (let i = 0; i < RN; i++) { const x = Math.random() * 44 - 22, y = Math.random() * 28 - 9, z = Math.random() * 34 - 24; rpos.set([x, y, z, x + .06, y - .6, z], i * 6); rainV[i] = 20 + Math.random() * 10; }
    const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.BufferAttribute(rpos, 3));
    const rain = new T.LineSegments(rg, new T.LineBasicMaterial({ color: 0xb4c6f5, transparent: true, opacity: .38 })); rain.name = 'Rain'; rain.frustumCulled = false; rain.visible = opt.rain !== false; scene.add(rain);

    /* ---------- далёкие молнии: ветвистая трубка и вспышка неба ---------- */
    const bolt = G(scene, null, 'Bolt');
    const boltMat = new T.MeshBasicMaterial({ color: 0xeaf2ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, fog: false, depthWrite: false });
    const boltGlowMat = new T.MeshBasicMaterial({ color: 0x7aa8ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, fog: false, depthWrite: false });
    let flash = 0, boltT = 4;
    function strike() {
      bolt.children.slice().forEach(c => { bolt.remove(c); c.geometry.dispose(); });
      const x = (Math.random() < .5 ? -1 : 1) * (8 + Math.random() * 18), z = -34 - Math.random() * 12;
      const branch = (px, py, len, thick) => { const pts = [new T.Vector3(px, py, z)]; let y = py; for (let i = 0; i < len; i++) { y -= 1.6 + Math.random() * 2.2; px += Math.random() * 3 - 1.5; pts.push(new T.Vector3(px, y, z)); }
        const curve = new T.CatmullRomCurve3(pts); bolt.add(new T.Mesh(new T.TubeGeometry(curve, pts.length * 3, thick, 5), boltMat)); bolt.add(new T.Mesh(new T.TubeGeometry(curve, pts.length * 3, thick * 5, 5), boltGlowMat)); return pts; };
      const main = branch(x, 30, 16, .08); for (let b = 0; b < 3; b++) { const p = main[ri(3, 10)]; branch(p.x, p.y, ri(3, 6), .04); }
      flashL.position.set(x, 18, z + 10); flash = 1; setTimeout(() => { flash = Math.max(flash, .65); }, 110);
    }

    /* ---------- кадр ---------- */
    let t = 0, frame = 0;
    function update(dt) {
      t += dt; frame++;
      sky.material.uniforms.t.value = t;
      if (rain.visible) { const a = rg.attributes.position.array; for (let i = 0; i < RN; i++) { const k = i * 6; let y = a[k + 1] - rainV[i] * dt; if (y < -9) y += 28; a[k + 1] = y; a[k + 4] = y - .6; } rg.attributes.position.needsUpdate = true; }
      clouds.children.forEach(c => { c.position.x += c.userData.v * dt; if (c.position.x > 60) c.position.x = -60; });
      cloudMats.forEach(m => m.color.setRGB(.17 + flash * .5, .21 + flash * .5, .4 + flash * .45));
      if (frame % 3 === 0) waves(t);
      const fa = flagG.attributes.position.array; for (let i = 0; i < fa.length; i += 3) { const x = flagBase[i]; fa[i + 2] = Math.sin(x * 3 - t * 7) * .18 * x; fa[i + 1] = flagBase[i + 1] + Math.sin(x * 2 - t * 5) * .04 * x; }
      flagG.attributes.position.needsUpdate = true; if (frame % 2) flagG.computeVertexNormals();
      ship.position.y = -9.6 + Math.sin(t * .9) * .25; ship.rotation.z = Math.sin(t * .7) * .06;
      lanGlow.material.opacity = .75 + Math.sin(t * 13) * .08 + Math.random() * .08; lanL.intensity = 2 + Math.random() * .4;
      if (opt.lightning !== false) { boltT -= dt; if (boltT <= 0) { strike(); boltT = 5 + Math.random() * 6; } }
      flash *= Math.exp(-dt * 7); flashL.intensity = flash * 5; hemi.intensity = .85 + flash * .9; sky.material.uniforms.flash.value = flash;
      boltMat.opacity = Math.min(1, flash * 1.5); boltGlowMat.opacity = Math.min(.6, flash);
    }

    return { scene, set, tex, sky, clouds, rain, lights: { hemi, moonL, rimL, flashL, lanL }, update, strike };
  }

  root.ZavrWorld = { buildWorld };
})(typeof window !== 'undefined' ? window : globalThis);
