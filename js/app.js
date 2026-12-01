/* Завр в квестах — страница-образец для переноса в Cocos.
 * Сверху вид на треть экрана: фон (js/world.js) и Завр (js/zavr.js, assets/models/zavr.glb); реплика — HTML-пузырь поверх Завра.
 * Ниже — квесты недели. Квесты здесь выдуманы для демо: в приложении они приходят с бэкенда (docs/backend.md).
 * Реплики, звуки, камера и тайминги — assets/data/zavr.json, логика описана в docs/cocos.md.
 * Параметры адреса: ?mute — без звука, ?done — сразу «все квесты выполнены» (открытый сундук), ?debug — window.__z. */
(async () => {
'use strict';
const T = THREE, $ = s => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const app = $('#app'), cv = $('#cv'), sayEl = $('#say');
const wait = ms => new Promise(r => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr, not) => { const a = arr.filter(x => x !== not); return a[Math.floor(Math.random() * a.length)]; };
const CFG = await (await fetch('assets/data/zavr.json')).json(), LINE = Object.fromEntries(CFG.lines.map(l => [l.id, l]));

/* ---------- сцена и камера ---------- */
const R = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
R.setPixelRatio(Math.min(2, devicePixelRatio || 1)); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
const W = ZavrWorld.buildWorld(T, R), scene = W.scene;
const cam = new T.PerspectiveCamera(CFG.camera.fov, 1, .1, 400), V3 = a => new T.Vector3(...a);
const CAM = { home: { p: V3(CFG.camera.home.position), l: V3(CFG.camera.home.target) }, trophy: { p: V3(CFG.camera.trophy.position), l: V3(CFG.camera.trophy.target) } };
let camGoal = CAM.home; const camLook = CAM.home.l.clone(); cam.position.copy(CAM.home.p);

/* ---------- звук: фон по кругу, короткие звуки, озвучка ---------- */
const SND = { on: !Q.has('mute'), loops: {} };
const audio = (file, volume, loop) => { const a = new Audio(file); a.volume = volume; a.loop = !!loop; return a; };
function startLoops() { // браузер пускает звук только после первого касания — тогда вызывается ещё раз
  if (!SND.on || document.hidden) return;
  for (const k of ['music', 'rain']) { const s = CFG.sounds[k], a = SND.loops[k] || (SND.loops[k] = audio(s.file, s.volume, true)); if (a.paused) a.play().catch(() => {}); }
}
const stopLoops = () => Object.values(SND.loops).forEach(a => a.pause());
function sfx(name) { if (!SND.on) return; const s = CFG.sounds[name]; audio(s.file, s.volume).play().catch(() => {}); }
const VO = { a: null, until: 0, token: 0, done: null };
function stopVoice() { if (VO.a) { VO.a.pause(); VO.a = null; } if (VO.done) { const d = VO.done; VO.done = null; d(); } }
// реплика: пузырь, анимация «говорит» и запись; без звука пузырь держится по длине текста. force — перебить текущую
function say(id, force) {
  const L = LINE[id]; if (!L || (!force && performance.now() < VO.until)) return Promise.resolve(false);
  stopVoice();
  const tok = ++VO.token; let ms = Math.max(1200, L.text.length * 55);
  sayEl.textContent = L.text; sayEl.classList.remove('off'); setBase('talk'); VO.until = performance.now() + ms;
  return new Promise(res => {
    let timer;
    const end = () => { if (VO.done !== finish) return; VO.done = null; finish(); };
    const finish = () => { clearTimeout(timer); if (tok === VO.token) { VO.a = null; VO.until = 0; sayEl.classList.add('off'); setBase('idle'); idleAt = performance.now() + rand(...CFG.idle.chatterEvery) * 1000; } res(true); };
    VO.done = finish; timer = setTimeout(end, ms + 400);
    if (!SND.on) return;
    const a = VO.a = audio(L.file, 1);
    a.addEventListener('loadedmetadata', () => { if (VO.a !== a || !isFinite(a.duration)) return; clearTimeout(timer); ms = a.duration * 1000; VO.until = performance.now() + ms; timer = setTimeout(end, ms + 500); }, { once: true });
    a.addEventListener('ended', () => { clearTimeout(timer); timer = setTimeout(end, 250); }, { once: true });
    a.play().catch(() => {}); // звук ещё не разрешён — остаётся пузырь
  });
}

/* ---------- Завр ---------- */
const data = await Zavr.loadZavr(CFG.model.file);
const ZR = Zavr.zavrScene(T, data, { scale: CFG.model.scale, env: Zavr.studioEnv(T, R), saturation: CFG.model.saturation }), N = ZR.N;
const dino = new T.Group(); dino.name = 'Zavr'; dino.add(ZR.root); scene.add(dino);
const mixer = new T.AnimationMixer(ZR.root), A = Object.fromEntries(ZR.clips.map(c => [c.name, mixer.clipAction(c)]));
for (const [k, a] of Object.entries(A)) if (!ZR.loops.has(k)) { a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; }
let baseName = 'idle', cur = null; A.idle.play();
function setBase(name) { // фоновая анимация (стойка или «говорит»); если идёт разовая — новая включится после неё
  if (name === baseName) return; const from = A[baseName], to = A[name]; baseName = name;
  if (cur) from.stop(); else { to.reset().play(); to.crossFadeFrom(from, .35, false); }
}
function play(name) { // разовая анимация поверх фоновой
  const a = A[name], from = cur || A[baseName]; a.reset().play(); if (from !== a) a.crossFadeFrom(from, .2, false); cur = a;
}
mixer.addEventListener('finished', e => { if (e.action !== cur) return; const b = A[baseName]; b.reset().play(); b.crossFadeFrom(cur, .35, false); cur = null; });

/* ---------- открытый сундук: стоит на площадке, когда все квесты выполнены ---------- */
const TC = CFG.trophy, trophy = Zavr.makeChest(T, N, { lid: TC.lidAngle, eggsLift: TC.eggsLift, eggsScale: TC.eggsScale });
trophy.name = 'Trophy'; trophy.visible = false; trophy.position.set(...TC.position); trophy.rotation.y = TC.rotationY; scene.add(trophy);
const trophyPick = []; trophy.traverse(o => { if (o.isMesh) trophyPick.push(o); });

/* ---------- облачко: исчезновение и появление ---------- */
const fx = [];
function poof(at, n = 10) {
  for (let i = 0; i < n; i++) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: W.tex.cloud, color: 0xc8d4ff, transparent: true, opacity: .7, depthWrite: false }));
    const a = Math.random() * Math.PI * 2, r = rand(.3, 1.1); s.position.set(at.x + Math.cos(a) * r, at.y + rand(-1.6, 1.4), at.z + Math.sin(a) * r * .5 + .3);
    s.scale.setScalar(rand(1, 1.6)); scene.add(s); fx.push({ s, v: new T.Vector3(Math.cos(a) * rand(1, 2.2), rand(.3, 1.2), Math.sin(a) * .5), t: 0, life: rand(.45, .7) });
  }
}
const pop = { o: null, from: 0, to: 1, t: 1, dur: .3, k: 1, done: null }; // плавный масштаб Завра или сундука
function scaleTo(o, k, from, to, dur) { return new Promise(res => Object.assign(pop, { o, k, from, to, t: 0, dur, done: res })); }

/* ---------- состояние недели ---------- */
const DEMO = [
  { id: 'math', title: 'Математика', sub: 'Карточки', done: 3, total: 3, h: 200 },
  { id: 'russian', title: 'Русский язык', sub: 'Словарные слова', done: 3, total: 3, h: 10 },
  { id: 'nature', title: 'Окружающий мир', sub: 'Природные зоны', done: 3, total: 3, h: 140 },
  { id: 'english', title: 'Английский', sub: 'Слова и выражения', done: 2, total: 3, h: 330 },
  { id: 'it', title: 'Информатика', sub: 'Алгоритмы', done: 0, total: 3, h: 260 },
  { id: 'logic', title: 'Курс «Логика»', sub: 'Пробный урок', done: 0, total: 4, h: 40 },
  { id: 'chess', title: 'Шахматы', sub: 'Как ходят фигуры', done: 1, total: 5, h: 180 }];
let quests = DEMO.map(q => Object.assign({}, q)), weekDone = false, cutscene = false, seq = 0;
const allDone = () => quests.every(q => q.done >= q.total);
function renderQuests() {
  const n = quests.filter(q => q.done >= q.total).length;
  $('#goalBar').style.width = n / quests.length * 100 + '%'; $('#goalNum').textContent = `${n} / ${quests.length}`;
  $('#goalText').textContent = weekDone ? 'Все квесты выполнены — сокровища Завра твои!' : 'Выполни все квесты недели — и сундук Завра твой';
  app.classList.toggle('done-week', weekDone);
  $('#list').innerHTML = quests.map(q => { const ok = q.done >= q.total;
    return `<button class="q${ok ? ' done' : ''}" data-id="${q.id}" aria-label="${q.title}: ${q.done} из ${q.total}"><span class="ic" style="--h:${q.h}">${q.title.replace(/^[^А-ЯA-Z]+/, '')[0]}</span><span><b>${q.title}</b><small>${q.sub}</small></span>`
      + `<span class="n">${ok ? '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m4 10.5 4 4 8-9"/></svg>' : `${q.done} / ${q.total}`}</span></button>`; }).join('');
}
// вид «неделя выполнена»: Завра нет, на площадке открытый сундук, камера смотрит на него
function trophyView(on) {
  dino.visible = !on; trophy.visible = on; trophy.scale.setScalar(CFG.trophy.scale); dino.scale.setScalar(1);
  camGoal = on ? CAM.trophy : CAM.home; app.classList.toggle('trophy', on);
}
async function finishWeek() { // все квесты выполнены: реплика, Завр показывает сундук, исчезает — остаётся открытый сундук
  const tok = ++seq; weekDone = true; cutscene = true; renderQuests();
  await wait(500); if (tok !== seq) return;
  play('wave'); await say('all', true); if (tok !== seq) return;
  play('chest'); setTimeout(() => tok === seq && sfx('creak'), 300); setTimeout(() => tok === seq && sfx('treasure'), 600);
  await wait(1500); if (tok !== seq) return;
  poof(new T.Vector3(0, 2.2, 0)); await scaleTo(dino, 1, 1, 0, .25); if (tok !== seq) return;
  trophyView(true); trophy.scale.setScalar(0); sfx('treasure');
  await scaleTo(trophy, CFG.trophy.scale, 0, 1, .5); if (tok !== seq) return;
  await wait(500); if (tok !== seq) return;
  await say('chest', true); cutscene = false;
}
async function newWeek() { // демо: всё сначала
  const tok = ++seq; stopVoice(); quests = DEMO.map(q => Object.assign({}, q)); weekDone = false; cutscene = true; renderQuests();
  poof(new T.Vector3(0, 2.2, 0)); trophyView(false); dino.scale.setScalar(0);
  await scaleTo(dino, 1, 0, 1, .35); if (tok !== seq) return;
  cutscene = false; play('wave'); say('greet', true);
}

/* ---------- нажатия ---------- */
let taps = [], lastTap = -1e9, lastWatch = -1e9, tapLine = null, idleAt = performance.now() + 18000, tailAt = performance.now() + rand(...CFG.idle.tailEvery) * 1000, chatLine = null;
function showChest(line) { play('chest'); setTimeout(() => sfx('creak'), 300); setTimeout(() => sfx('treasure'), 600); say(line, true); }
function tapZavr(part) {
  const now = performance.now(); lastTap = now; sfx('tap');
  taps = taps.filter(t => now - t < 4000); taps.push(now);
  if (taps.length >= 4) { taps = []; play('jump'); sfx('roar'); say('tap4', true); return; }
  if (part === 'chest') showChest('show');
  else if (part === 'hat') { play('jump'); sfx('roar'); say('hat', true); }
  else if (part === 'belly') { play('laugh'); sfx('laugh'); say('belly', true); }
  else if (part === 'tail') { play('tail'); say('tail', true); }
  else { if (part === 'arm') play('wave'); say(tapLine = pick(['tap1', 'tap2', 'tap3'], tapLine), true); }
}
function partAt(h) { // часть тела по кости с наибольшим весом в вершине под пальцем
  if (h.object.userData.part === 'chest') return 'chest';
  if (h.object !== ZR.skin || !h.face) return 'head';
  const si = ZR.skin.geometry.attributes.skinIndex, sw = ZR.skin.geometry.attributes.skinWeight, v = h.face.a, GET = ['getX', 'getY', 'getZ', 'getW']; let best = 0;
  for (let k = 1; k < 4; k++) if (sw[GET[k]](v) > sw[GET[best]](v)) best = k;
  const b = ZR.boneOf[si[GET[best]](v)], lp = dino.worldToLocal(h.point.clone());
  return b === 'Hat' ? 'hat' : /^Tail/.test(b) ? 'tail' : /^(Arm|Hand|Palm)R$/.test(b) ? 'chest' : /^(Arm|Hand|Palm)L$/.test(b) ? 'arm'
    : (b === 'Spine' || b === 'Hips' || b === 'Torso') && lp.z > 0 ? 'belly' : 'head';
}
const ray = new T.Raycaster(); let drag = null, look = [0, 0], lk = [0, 0], spin = 0, spinV = 0;
const ndc = ev => { const r = cv.getBoundingClientRect(); return new T.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); };
cv.addEventListener('pointerdown', ev => { drag = { x: ev.clientX, moved: 0, last: performance.now() }; });
cv.addEventListener('pointermove', ev => { const p = ndc(ev); look = [Math.max(-1, Math.min(1, p.x * 1.2)), Math.max(-1, Math.min(1, p.y * 1.2))];
  if (!drag || cutscene || !dino.visible) return; const dx = ev.clientX - drag.x, now = performance.now(); drag.x = ev.clientX; drag.moved += Math.abs(dx);
  if (drag.moved > 8) { spin += dx * .01; spinV = dx * .01 / Math.max(.008, (now - drag.last) / 1000); } drag.last = now; });
cv.addEventListener('pointerleave', () => { look = [0, 0]; });
cv.addEventListener('pointercancel', () => { drag = null; });
cv.addEventListener('pointerup', ev => {
  const d = drag; drag = null; if (!d || d.moved > 8 || cutscene) return;
  ray.setFromCamera(ndc(ev), cam);
  if (trophy.visible) { if (ray.intersectObjects(trophyPick, false).length) { sfx('tap'); sfx('treasure'); say('chest', true); } return; }
  const h = ray.intersectObjects(ZR.pickable, false)[0]; if (h) tapZavr(partAt(h));
});
$('#list').addEventListener('click', e => {
  const b = e.target.closest('.q'), q = b && quests.find(x => x.id === b.dataset.id); if (!q || q.done >= q.total || weekDone) return;
  const now = performance.now(); if (now - lastWatch > 20000 && !cutscene) { lastWatch = now; say('watch'); } // берётся за квест (не чаще раза в 20 с)
  q.done++; renderQuests(); if (allDone()) finishWeek();
});
$('#reset').onclick = newWeek;
$('#snd').onclick = () => { SND.on = !SND.on; app.classList.toggle('muted', !SND.on); if (SND.on) startLoops(); else { stopLoops(); if (VO.a) VO.a.pause(); } };
app.classList.toggle('muted', !SND.on);
document.addEventListener('pointerdown', startLoops);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopLoops(); else startLoops(); });

/* ---------- кадр ---------- */
const q = new T.Quaternion(), e = new T.Euler(), life = Zavr.eyeLife();
// кости, к которым добавляется своё движение поверх анимации. Микшер пишет в кость, только когда значение анимации меняется,
// поэтому перед кадром возвращаем чистую позу — иначе добавка накапливается и кость уезжает
const LAYER = ['Neck', 'Head', 'BrowL', 'BrowR'].map(n => ({ o: N[n], q: N[n].quaternion.clone(), p: N[n].position.clone() }));
let flick = 0, flickT = 3 + Math.random() * 3, flickSide = 0;
function update(dt) {
  const now = performance.now();
  W.update(dt);
  // Завр: анимация из файла, сверху — взгляд за пальцем, глаза, брови, вращение пальцем
  LAYER.forEach(l => { l.o.quaternion.copy(l.q); l.o.position.copy(l.p); });
  mixer.update(dt);
  LAYER.forEach(l => { l.q.copy(l.o.quaternion); l.p.copy(l.o.position); });
  lk[0] += (look[0] - lk[0]) * Math.min(1, dt * 4); lk[1] += (look[1] - lk[1]) * Math.min(1, dt * 4);
  N.Neck.quaternion.multiply(q.setFromEuler(e.set(0, lk[0] * .32, 0)));
  N.Head.quaternion.multiply(q.setFromEuler(e.set(-lk[1] * .14, lk[0] * .12, 0)));
  if (ZR.eyes) { const l = life(dt, [lk[0] * 1.1, lk[1] * 1.1]), w = n => A[n].isRunning() ? A[n].getEffectiveWeight() : 0, open = l.open * (1 - .55 * w('laugh'));
    ZR.eyes.look = [l.look, l.look]; ZR.eyes.open = [open, open]; ZR.eyes.update(); }
  flickT -= dt; if (flickT < 0) { flick = 1; flickT = 3.5 + Math.random() * 4; flickSide = Math.random() < .4 ? (Math.random() < .5 ? 1 : 2) : 0; }
  flick = Math.max(0, flick - dt * 2.2); const fl = flick > 0 ? Math.sin((1 - flick) * Math.PI) : 0;
  [N.BrowL, N.BrowR].forEach((b, k) => { const up = Math.max(0, lk[1]) * .045 + fl * .06 * (flickSide === 0 || flickSide === k + 1 ? 1 : 0); b.position.y += up; b.quaternion.multiply(q.setFromEuler(e.set(0, 0, (k ? -1 : 1) * up * 2.2))); });
  spin += spinV * dt; spinV *= Math.exp(-dt * 2.5); if (!drag && Math.abs(spinV) < .5) spin *= Math.exp(-dt * 1.6); // покрутили — сам возвращается лицом
  spin = Math.atan2(Math.sin(spin), Math.cos(spin)); dino.rotation.y = CFG.model.rotationY + spin;
  // сам: изредка машет хвостом, а если долго тихо — говорит
  if (!weekDone && !cutscene && dino.visible) {
    if (now > tailAt) { tailAt = now + rand(...CFG.idle.tailEvery) * 1000; if (!cur && now > VO.until) play('tail'); }
    if (now > idleAt && now > VO.until && now - lastTap > CFG.idle.quietAfterTap * 1000) say(chatLine = pick(CFG.idle.chatter, chatLine));
  }
  trophy.rotation.y = CFG.trophy.rotationY + Math.sin(now / 1000 * .6) * .08;
  if (pop.o && pop.t < 1) { pop.t = Math.min(1, pop.t + dt / pop.dur); const s = pop.t, ease = pop.to > pop.from ? 1 + 2.2 * (s - 1) ** 3 + 1.2 * (s - 1) ** 2 : s * s; // появление с лёгким перелётом
    pop.o.scale.setScalar(pop.k * (pop.from + (pop.to - pop.from) * ease)); if (pop.t >= 1) { pop.o.scale.setScalar(pop.k * pop.to); const d = pop.done; pop.done = null; d && d(); } }
  for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.t += dt; f.s.position.addScaledVector(f.v, dt); f.s.scale.multiplyScalar(1 + dt * 1.4); f.s.material.opacity = .7 * (1 - f.t / f.life) ** 2;
    if (f.t >= f.life) { scene.remove(f.s); f.s.material.dispose(); fx.splice(i, 1); } }
  // камера: на узком виде отъезжает, чтобы Завр помещался
  const aspectK = Math.max(1, .62 / cam.aspect), want = camGoal.p.clone(), k = 1 - Math.exp(-dt * 3);
  want.z *= aspectK * .9 + .1; want.x *= aspectK; cam.position.lerp(want, k); camLook.lerp(camGoal.l, k); cam.lookAt(camLook);
}
function resize() { const w = cv.clientWidth, h = cv.clientHeight; if (cv.width === Math.round(w * R.getPixelRatio()) && cv.height === Math.round(h * R.getPixelRatio())) return; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }

/* ---------- старт ---------- */
renderQuests();
if (Q.has('done')) { quests.forEach(x => { x.done = x.total; }); weekDone = true; renderQuests(); trophyView(true); cam.position.copy(CAM.trophy.p); camLook.copy(CAM.trophy.l); }
else setTimeout(() => { play('wave'); say('greet', true); }, 700);
startLoops();
if (Q.has('debug')) window.__z = { A, N, ZR, W, cam, play, say, setBase, finishWeek, newWeek, trophy, dino, CFG };
let last = performance.now();
(function frame(now) { requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000); last = now; resize(); update(dt); R.render(scene, cam); })(last);
})().catch(err => { console.error(err); const s = document.getElementById('say'); s.textContent = 'Не удалось загрузить Завра: ' + err.message; s.classList.remove('off'); });
