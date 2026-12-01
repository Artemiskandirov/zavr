/* Старый Завр и попугай из примитивов (версия до редизайна) — для сравнения с новой моделью.
 * Тот же интерфейс, что у ZavrModel.buildZavr / buildParrot; kit — {P, G, mat, glow} страницы.
 */
(function (root) {
  'use strict';
  function buildZavrClassic(T3, kit) {
    const { P, G, mat, glow } = kit, Z = {}, sc = null;
  const BL=0x2f86e8,BLD=0x1b52b0,BEL=0xa8dcff,RED=0xd63a3a,BLK=0x1d1b26,GOLD=0xf2c14e,WHITE=0xffffff;
  const dino=G(sc);Z.dino=dino;
  const hips=G(dino,[0,1.05,0]);Z.hips=hips;
  const body=P(new T3.SphereGeometry(1,40,28),BL,{parent:hips,pos:[0,.38,0],scale:[.95,1.1,.85]});Z.body=body;
  Z.belly=P(new T3.SphereGeometry(1,28,18),BEL,{parent:hips,pos:[0,.28,.42],scale:[.66,.86,.5],outline:0,shadow:false});
  for(let i=0;i<4;i++)P(new T3.TorusGeometry(.5-i*.03,.018,6,30,Math.PI),0x86c4ec,{parent:hips,pos:[0,.62-i*.2,.86-i*.0],rot:[0,0,Math.PI],scale:[1,.35,1],outline:0,shadow:false});
  P(new T3.TorusGeometry(.86,.15,14,44),RED,{parent:hips,pos:[0,-.08,0],rot:[Math.PI/2,0,0],scale:[1.04,.94,1]});
  P(new T3.BoxGeometry(.3,.26,.08),GOLD,{parent:hips,pos:[0,-.08,.86],outline:.06});P(new T3.BoxGeometry(.16,.13,.1),0x8b5a2b,{parent:hips,pos:[0,-.08,.88],outline:0});
  [[.45,-.35,.66,.3],[.58,-.45,.55,.6]].forEach(([x,y,z,r])=>P(new T3.BoxGeometry(.14,.45,.06),RED,{parent:hips,pos:[x,y,z],rot:[0,0,r]}));
  for(let i=0;i<7;i++){const a=-.45+i*.3;P(new T3.ConeGeometry(.14,.38,12),BLD,{parent:hips,pos:[0,.1+Math.sin(a+.9)*1.07,-Math.cos(a+.9)*.87-.02],rot:[-(a+.9)+Math.PI/2+1.2,0,0]})}
  for(let i=0;i<6;i++)P(new T3.SphereGeometry(.07+Math.random()*.05,10,8),BLD,{parent:hips,pos:[(Math.random()-.5)*1.3,.4+Math.random()*.7,-.55-Math.random()*.2],outline:0,shadow:false});
  Z.legs=[-1,1].map(s=>{const g=G(hips,[s*.45,-.45,0]);P(new T3.CapsuleGeometry(.28,.4,8,14),BL,{parent:g,pos:[0,-.2,0]});P(new T3.SphereGeometry(1,18,12),BLD,{parent:g,pos:[0,-.6,.18],scale:[.35,.2,.5]});
    for(let k=-1;k<=1;k++)P(new T3.ConeGeometry(.06,.15,8),WHITE,{parent:g,pos:[k*.14,-.6,.67],rot:[Math.PI/2,0,0],outline:.08});return g});
  Z.arms=[-1,1].map(s=>{const g=G(hips,[s*.86,.82,.12]);const up=G(g);P(new T3.CapsuleGeometry(.17,.5,8,14),BL,{parent:up,pos:[0,-.35,0]});const hand=G(up,[0,-.75,.05]);P(new T3.SphereGeometry(.22,18,12),BL,{parent:hand});
    for(let k=-1;k<=1;k++)P(new T3.ConeGeometry(.045,.12,6),WHITE,{parent:hand,pos:[k*.1,-.2,.12],rot:[2.6,0,0],outline:.1});g.rotation.z=s*.35;g.userData.s=s;g.userData.hand=hand;return g});
  const key=G(Z.arms[0].userData.hand,[-.08,-.15,.15]);Z.key=key;Z.keyBase=key.position.clone();P(new T3.TorusGeometry(.16,.05,8,20),GOLD,{parent:key,pos:[0,.12,0]});P(new T3.CylinderGeometry(.045,.045,.6,8),GOLD,{parent:key,pos:[0,-.2,0]});P(new T3.BoxGeometry(.16,.08,.05),GOLD,{parent:key,pos:[.08,-.42,0]});key.rotation.z=.4;
  // treasure chest with opening lid and eggs inside
  const chest=G(Z.arms[1].userData.hand,[.34,-.05,.14]);Z.chest=chest;
  P(new T3.BoxGeometry(.74,.42,.52),0x8b5a2b,{parent:chest});
  [-.3,.3].forEach(x=>P(new T3.BoxGeometry(.06,.44,.54),GOLD,{parent:chest,pos:[x,0,0],outline:.03}));
  P(new T3.BoxGeometry(.76,.06,.54),GOLD,{parent:chest,pos:[0,.19,0],outline:.02});
  const eggs=G(chest,[0,.12,0]);Z.eggs=eggs;eggs.visible=false;
  const eggPts=[];for(let i=0;i<=20;i++){const a=i/20*Math.PI,y=-Math.cos(a);eggPts.push(new T3.Vector2(Math.sin(a)*(1-.18*Math.max(0,y))*.5,y*.66))}
  const eggGeo=new T3.LatheGeometry(eggPts,24);Z.eggGeo=eggGeo;
  const eggMat=mat(0x33e3d4,{emissive:0x0a6a63});Z.eggMat=eggMat;
  [[-.18,0,-.08,.2],[.16,.02,-.1,-.2],[0,.06,.08,.1],[-.22,0,.12,-.3],[.22,0,.12,.25]].forEach(([x,y,z,r])=>{const e=P(eggGeo,0,{material:eggMat,parent:eggs,pos:[x,y,z],rot:[0,0,r],scale:[.22,.22,.22],outline:.06});
    P(new T3.SphereGeometry(.18,8,6),0x1fbab0,{parent:e,pos:[.12,.15,.42],outline:0,shadow:false})});
  for(let i=0;i<7;i++)P(new T3.CylinderGeometry(.06,.06,.02,12),GOLD,{parent:eggs,pos:[(Math.random()-.5)*.55,-.05,(Math.random()-.5)*.35],rot:[Math.random(),0,Math.random()],outline:0});
  Z.eggGlow=glow(0x5ff7e8,1.6,0,chest);Z.eggGlow.position.y=.4;
  Z.beam=new T3.Mesh(new T3.CylinderGeometry(.55,.3,1.6,24,1,true),new T3.MeshBasicMaterial({color:0xffe9a0,transparent:true,opacity:0,blending:T3.AdditiveBlending,side:T3.DoubleSide,depthWrite:false}));Z.beam.position.y=1;chest.add(Z.beam);
  const lid=G(chest,[0,.22,-.26]);Z.lid=lid;
  P(new T3.CylinderGeometry(.26,.26,.74,18,1,false,0,Math.PI),0x9b6531,{parent:lid,pos:[0,0,.26],rot:[0,0,Math.PI/2]});
  [-.3,.3].forEach(x=>P(new T3.CylinderGeometry(.27,.27,.06,18,1,false,0,Math.PI),GOLD,{parent:lid,pos:[x,0,.26],rot:[0,0,Math.PI/2],outline:.03}));
  P(new T3.BoxGeometry(.13,.17,.07),GOLD,{parent:chest,pos:[0,.17,.27],outline:.05});
  // tail
  let tp=G(hips,[0,-.25,-.7]);Z.tail=[];[.42,.33,.25,.17].forEach((rad,i)=>{const g=G(tp,i?[0,.05,-rad*1.4]:[0,0,0]);P(new T3.SphereGeometry(rad,18,12),i===3?BLD:BL,{parent:g});
    if(i<3)P(new T3.ConeGeometry(.08,.2,8),BLD,{parent:g,pos:[0,rad*.95,0]});Z.tail.push(g);tp=g});
  // head
  const neck=G(hips,[0,1.28,.12]);Z.neck=neck;const head=G(neck);Z.head=head;
  P(new T3.SphereGeometry(.86,40,28),BL,{parent:head,pos:[0,.5,.05],scale:[1.12,.95,1]});
  P(new T3.SphereGeometry(1,30,20),BL,{parent:head,pos:[0,.32,.68],scale:[.74,.4,.62]});
  [-1,1].forEach(s=>{P(new T3.SphereGeometry(.06,8,6),BLK,{parent:head,pos:[s*.2,.52,1.26],outline:0});P(new T3.SphereGeometry(.14,12,8),0xff8fb0,{parent:head,pos:[s*.62,.42,.62],scale:[1,.6,.4],outline:0,shadow:false,mo:{transparent:true,opacity:.55}})});
  [[.4,.95,-.35],[-.3,1.05,-.3],[.15,.8,-.6]].forEach(p=>P(new T3.SphereGeometry(.08,10,8),BLD,{parent:head,pos:p,outline:0,shadow:false}));
  const ear=G(head,[.95,.45,0]);P(new T3.TorusGeometry(.11,.03,8,20),GOLD,{parent:ear,rot:[0,Math.PI/2,0],outline:.05});glow(0xffe08a,.35,.6,ear);
  const jaw=G(head,[0,.2,.3]);Z.jaw=jaw;
  P(new T3.SphereGeometry(1,28,16),BL,{parent:jaw,pos:[0,-.1,.36],scale:[.66,.24,.6]});
  P(new T3.SphereGeometry(1,20,12),0x6a1022,{parent:jaw,pos:[0,0,.36],scale:[.56,.12,.5],outline:0,shadow:false});
  P(new T3.SphereGeometry(1,14,8),0xff6f8a,{parent:jaw,pos:[0,.03,.42],scale:[.3,.06,.28],outline:0,shadow:false});
  for(let i=0;i<5;i++){const a=(i-2)*.32;P(new T3.ConeGeometry(.07,.17,8),WHITE,{parent:jaw,pos:[Math.sin(a)*.52,.08,.36+Math.cos(a)*.48],outline:.1})}
  for(let i=0;i<4;i++){const a=(i-1.5)*.34;P(new T3.ConeGeometry(.07,.17,8),i===2?GOLD:WHITE,{parent:head,pos:[Math.sin(a)*.58,.08,.68+Math.cos(a)*.5],rot:[Math.PI,0,0],outline:.1})}
  Z.eyes=[-1,1].map(s=>{const e=G(head,[s*.34,.78,.74]);P(new T3.SphereGeometry(.22,24,16),WHITE,{parent:e,scale:[1,1.12,.7]});
    const pu=P(new T3.SphereGeometry(.1,16,10),BLK,{parent:e,pos:[-s*.02,-.02,.13],outline:0});P(new T3.SphereGeometry(.035,8,6),WHITE,{parent:pu,pos:[.03,.04,.08],outline:0});
    const rg=glow(0xff2a2a,.6,0,e);rg.position.z=.2;e.userData.rage=rg;e.userData.pupil=pu;return e});
  Z.brows=[-1,1].map(s=>P(new T3.BoxGeometry(.44,.11,.12),BLD,{parent:head,pos:[s*.34,1.02,.78],rot:[0,0,s*.38]}));
  // pirate hat on a spring
  const hatP=G(head,[0,1.22,-.02]);const hat=G(hatP);Z.hat=hat;Z.hatSpring={x:0,v:0,z:0,vz:0};hatP.rotation.set(-.12,0,.08);
  P(new T3.CylinderGeometry(1.25,1.3,.09,44),BLK,{parent:hat,scale:[1,1,.82]});
  P(new T3.SphereGeometry(.78,36,16,0,Math.PI*2,0,Math.PI/2),BLK,{parent:hat,pos:[0,.02,0],scale:[1,1.05,.92]});
  P(new T3.TorusGeometry(.78,.055,8,44),GOLD,{parent:hat,pos:[0,.1,0],rot:[Math.PI/2,0,0],scale:[1,.92,1],outline:.02});
  [-1,1].forEach(s=>P(new T3.BoxGeometry(.9,.42,.08),BLK,{parent:hat,pos:[s*.82,.2,.2],rot:[-.3,s*-.9,s*.35]}));
  P(new T3.BoxGeometry(1.4,.38,.08),BLK,{parent:hat,pos:[0,.2,-.98],rot:[.35,0,0]});
  const fe=G(hat,[-.55,.55,-.2]);fe.rotation.set(-.4,0,.6);P(new T3.SphereGeometry(1,12,8),0xd63a3a,{parent:fe,scale:[.09,.5,.04]});
  const sk=G(hat,[0,.45,.7]);P(new T3.SphereGeometry(.13,14,10),WHITE,{parent:sk,outline:.06});[-1,1].forEach(s=>P(new T3.BoxGeometry(.34,.05,.03),WHITE,{parent:sk,pos:[0,-.17,0],rot:[0,0,s*.6],outline:.1}));
  [-1,1].forEach(s=>P(new T3.SphereGeometry(.03,6,6),BLK,{parent:sk,pos:[s*.05,.02,.11],outline:0}));
    return Z;
  }
  function buildParrotClassic(T3, kit) {
    const { P, G } = kit, Z = {}, sc = null;
  const par=G(sc,[-2.42,.86,1.93]);Z.parrot=par;par.rotation.y=.95;const pbd=G(par);Z.parBody=pbd;
  P(new T3.SphereGeometry(1,16,12),0x2bb84a,{parent:pbd,pos:[0,.32,0],scale:[.2,.28,.2]});
  P(new T3.SphereGeometry(1,12,8),0xffd23f,{parent:pbd,pos:[0,.28,.1],scale:[.13,.2,.12],outline:0});
  const phd=G(pbd,[0,.62,.03]);Z.parHead=phd;P(new T3.SphereGeometry(.15,16,12),0xe8433a,{parent:phd});
  P(new T3.ConeGeometry(.06,.17,8),0xffb02e,{parent:phd,pos:[0,-.03,.16],rot:[1.9,0,0]});
  [-1,1].forEach(s=>{P(new T3.SphereGeometry(.045,8,6),0xffffff,{parent:phd,pos:[s*.08,.04,.11],outline:0});P(new T3.SphereGeometry(.022,6,6),0x111111,{parent:phd,pos:[s*.085,.04,.15],outline:0})});
  Z.parWings=[-1,1].map(s=>{const w=G(pbd,[s*.17,.44,-.02]);P(new T3.SphereGeometry(1,10,8),0x1f7fd6,{parent:w,pos:[s*.04,-.12,0],scale:[.06,.2,.13]});w.userData.s=s;return w});
  const ptl=G(pbd,[0,.14,-.15]);ptl.rotation.x=-2.5;[0x1f7fd6,0xe8433a,0xffd23f].forEach((c,i)=>P(new T3.BoxGeometry(.05,.42,.02),c,{parent:ptl,pos:[(i-1)*.05,.2,0],rot:[0,0,(i-1)*.15],outline:.15}));
    return { root: Z.parrot, body: Z.parBody, head: Z.parHead, wings: Z.parWings };
  }
  root.ZavrModel = Object.assign(root.ZavrModel || {}, { buildZavrClassic, buildParrotClassic });
})(typeof window !== 'undefined' ? window : globalThis);
