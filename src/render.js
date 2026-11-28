// Canvas renderer: isometric station, lighting, effects and hit testing.
import { COURIER_STAGES, MAP_W, MAP_H, ROOMS, DOORS, MACHINES, CRAFT_TIME, DRONE_WORK, EGG_SPOT, EGG_SHIELD, SPECIES } from './data.js';
import { tileAt, roomAt, doorAt, isDoorOpen, liveDebris, FLOOR, WALL, DOOR, AST, AST_W, AST_H, astTileAt, machineActive, hazardAt } from './map.js';
import { isRestored, roomLit, roomAccessible, powerCap, targetPos, hopperCap, mitePos, craftTime, level, droneWorkProgress, maxDrones, recycleInterval, recycleYield, lumenRange, activeBreaches, shieldMax, ventActive, ventWarning, gardenCap } from './systems.js';

export const TW = 64, TH = 32;
export const WALL_H = 58, DOOR_H = 66;
const FADED_HULL_ALPHA = .12;

// Cosmetic milestones; levels and capacity always come from the rules.
export const machineVisualTier = (n) => n>=10?3:n>=6?2:n>=3?1:0;
export const reactorArtHeight = (tier) => [43,50,57,64][tier];
// Shared by machine drawings and picking. These are art extents, not collision.
export const recyclerArtHeight = tier => [43,48,54,60][tier];
export const fabricatorArtHeight = tier => [47,51,57,63][tier];
// Local turret upgrade and shared capacitor research are separate visual inputs.
export const turretEmitterHeight = (tier,heavy) => 32+tier*5+(heavy?5:0);
export const courierSensorTier = n => n>=30?3:n>=15?2:n>=5?1:0;
// Four cosmetic geological bands, aligned with the courier's survey sensors.
const KX7_STYLES=[
  {name:'Dust shelf',low:'#55505e',high:'#948795',shadow:'#302b39',rim:'#756579',vein:'#a68eb7',crystal:'#ad82f1',sky:'#17152b',nebula:'#745990',cliff:22,relief:0},
  {name:'Basalt rifts',low:'#3c454f',high:'#78878a',shadow:'#202d37',rim:'#526e77',vein:'#78a9ad',crystal:'#b49cf4',sky:'#12232e',nebula:'#4f8398',cliff:29,relief:1},
  {name:'Violet geodes',low:'#50405f',high:'#9780a8',shadow:'#32253e',rim:'#88699a',vein:'#c8a0e8',crystal:'#cc9cff',sky:'#261735',nebula:'#9459b4',cliff:35,relief:2},
  {name:'Luminous fractures',low:'#394b60',high:'#7c96ad',shadow:'#202c43',rim:'#66869d',vein:'#8bd4e5',crystal:'#d6baff',sky:'#14253d',nebula:'#647abf',cliff:42,relief:3},
];
export const sectorArt = n => KX7_STYLES[courierSensorTier(n)];
// Art only: smaller silhouette variation keeps all outcrops within their tap bounds.
export const mineralArtScale = (sector,x,y) => .78+courierSensorTier(sector)*.018+((x*13+y*7)%5)*.012;
export const lumenArtScale = tier => [1,1.10,1.21,1.32][tier];
// Presentation budgets: never cap gameplay events, only transient artwork.
export const FX_LIMITS=Object.freeze({particles:220,floaters:28,rings:24,zaps:40,accents:28});
export const MINING_CONTACTS=Object.freeze([.335,.835]);
export function miningContacts(before,after){return MINING_CONTACTS.filter(k=>before<k&&after>=k);}
export const feedbackPalette=Object.freeze({scrap:'#ffd58a',parts:'#a9d4ff',crystals:'#d7b8ff',repair:'#8ff5e1',danger:'#ff8ba6'});
export const processingPhase = (elapsed,duration) => Math.max(0,Math.min(1,elapsed/Math.max(.001,duration)));
export function dockBerthLayout(capacity){
  // Three front sockets, then individual modules installed along the rear rail.
  return Array.from({length:capacity},(_,i)=>({x:-16+(i%3)*16,y:i<3?-11+(i%3-1)*1.4:-26+(i%3-1)*1.4,rear:i>=3,index:i}));
}

// Screen-space staging only. A nose anchor is shared by the impact shot
// and its tests, so the courier actually contacts the docking aperture.
export function cinematicStage(w,h,opening=true){
  const side=opening&&w/h>1.35;
  const width=side?w*.57:w,height=opening?(side?h:h*.62):h*.76;
  return {width,height,unit:Math.min(width,height)/390,side,top:opening?0:h*.12};
}
export function courierApproach(portX,portY,scale,angle,remaining){
  const dx=Math.sin(angle),dy=-Math.cos(angle),distance=67*scale+Math.max(0,remaining);
  return {x:portX-dx*distance,y:portY-dy*distance};
}
export function flightMoment(progress){
  const p=Math.max(0,Math.min(1,progress));
  const phase=p<.33?'departure':p<.66?'cruise':'arrival';
  const local=phase==='departure'?p/.33:phase==='cruise'?(p-.33)/.33:(p-.66)/.34;
  return {p,phase,local,fade:Math.max(0,1-p/.09,(p-.91)/.09)};
}
export const project = (x, y) => ({ x: (x - y) * TW / 2, y: (x + y) * TH / 2 });
export function unproject(px, py) {
  const a = px / (TW / 2), b = py / (TH / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

// Rendering-only screen-space occlusion, independent of room membership.
// The depth comparison matches the painter's ordering. A small padding
// starts the fade before the moving engineer enters the silhouette.
export function hullOccludes(x,y,player,height,door=false){
  const depth=x+y+(door?.02:0),playerDepth=player.x+player.y+.05;
  if(depth<playerDepth-.12)return false;
  const p=project(x,y),q=project(player.x,player.y);
  const half=door?TW*.28:TW/2;
  const overlap=half+26-Math.abs(p.x-q.x);
  if(overlap<=0)return false;
  // A projected prism has a sloping roof and base. Use the nearest
  // horizontal point of the padded character envelope, not a whole room.
  const nearest=Math.max(0,Math.abs(p.x-q.x)-26);
  const taper=door?TH*.28:TH/2;
  const roof=p.y-height-taper*(1-nearest/half);
  const base=p.y+taper*(1-nearest/half);
  return roof<q.y+12&&base>q.y-78;
}
export function easeHullAlpha(previous,occluded,dt){
  const target=occluded?FADED_HULL_ALPHA:1;
  if(previous===undefined)return target;
  const k=1-Math.exp(-Math.max(0,dt)*(occluded?34:9));
  const next=previous+(target-previous)*k;
  return Math.abs(next-target)<.002?target:next;
}

// Station atmosphere is strictly visual. Colors belong to rooms, not resources.
const ATMOSPHERE = {
  core:     { color:'#73e5d4', system:'reactor' },
  cargo:    { color:'#f0c78f', system:'recycler' },
  workshop: { color:'#c1dbef', system:'fabricator' },
  solar:    { color:'#a6eee0', system:'solar' },
  comms:    { color:'#8fcaff', system:'comms' },
  drones:   { color:'#89edcf', system:'dock' },
  hangar:   { color:'#dfc7ff', system:'shuttle' },
  port:     { color:'#e9d0a7', system:'courier' },
};
export function atmosphereCondition(state,roomId){
  const style=ATMOSPHERE[roomId];
  return {powered:roomLit(state,roomId),accessible:roomAccessible(state,roomId),
    repaired:style?.system==='courier'?state.courierStage>=COURIER_STAGES.length:!!style&&isRestored(state,style.system),
    color:style?.color??'#a6d3df'};
}
// Mount exactly one light on each of the two camera-facing inner walls,
// selecting a real wall tile rather than placing anything across a door.
export function roomFixtureLayout(room){
  const fixtures=[];
  for(const side of [0,1]){
    const n=side===0?room.w:room.h;
    const candidates=Array.from({length:n},(_,i)=>i).sort((a,b)=>Math.abs(a-(n-1)/2)-Math.abs(b-(n-1)/2));
    for(const i of candidates){
      const x=side===0?room.x+i:room.x-1,y=side===0?room.y-1:room.y+i;
      if(tileAt(x,y)!==WALL)continue;
      fixtures.push({x,y,side,room:room.id,slot:side,
        floorX:x+(side===1?.85:0),floorY:y+(side===0?.85:0),vent:side===1});
      break;
    }
  }
  return fixtures;
}
export function atmosphereLamp(light,slot,t,quiet=false){
  // Staggered warm-up, then steady light. Very soft breathing only while
  // emergency-powered; no flashes, and no time dependence in reduced motion.
  const start=slot*.16,k=Math.max(0,Math.min(1,(light-start)/(1-start)));
  const ramp=k*k*(3-2*k);
  const emergency=quiet?.23:.23+.045*Math.sin(t*.0016+slot*1.8);
  return emergency*(1-ramp)+ramp;
}

// ---------- colour helpers ----------
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const cache = new Map();
function rgba(color,alpha){return 'rgba('+hex(color).join(',')+','+Math.max(0,Math.min(1,alpha))+')';}
function mix(a, b, t) {
  t = Math.max(0, Math.min(1, t));
  const k = a + b + Math.round(t * 32);
  if (cache.has(k)) return cache.get(k);
  const A = hex(a), B = hex(b);
  const c = '#' + A.map((v, i) => Math.round(v + (B[i] - v) * Math.round(t * 32) / 32).toString(16).padStart(2, '0')).join('');
  cache.set(k, c);
  return c;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let dpr = 1, zoom = 1, cw = 1, ch = 1;
  const cam = { x: 0, y: 0, ready: false };
  let insets = { top: 0, bottom: 0 };
  const light = Object.fromEntries(ROOMS.map(r => [r.id, 0]));
  const known = Object.fromEntries(ROOMS.map(r => [r.id, 0]));
  let darkness = 1;
  const doorAnim = {}; // door id -> 0 (closed) .. 1 (open)
  const hullAlpha = new Map(); // transient transparency, keyed by tile
  const hullKey=(x,y)=>y*MAP_W+x;
  function updateHullAlpha(x,y,eng,dt,door=false){
    const key=hullKey(x,y),alpha=easeHullAlpha(hullAlpha.get(key),hullOccludes(x,y,eng,door?DOOR_H+4:WALL_H,door),dt);
    hullAlpha.set(key,alpha);return alpha;
  }
  let particles = [], floaters = [], rings = [], zaps = [], accents=[];
  let eggFlash = 0;
  let shake = 0;
  const droneVisuals = new WeakMap(); // transient, never saved
  const quietAtmosphere=!!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const roomFixtures=ROOMS.flatMap(roomFixtureLayout);
  const fixtureByFace=new Map(roomFixtures.map(f=>[f.x+','+f.y+','+f.side,f]));
  const atmosphereWear=Object.fromEntries(ROOMS.map(r=>[r.id,1]));
  const atmosphereReady=Object.fromEntries(ROOMS.map(r=>[r.id,false]));
  let atmosphereState={};
  function updateAtmosphere(state,dt){
    for(const r of ROOMS){
      const info=atmosphereCondition(state,r.id);atmosphereState[r.id]=info;
      const target=info.repaired?0:1;
      if(!atmosphereReady[r.id]){atmosphereWear[r.id]=target;atmosphereReady[r.id]=true;}
      else atmosphereWear[r.id]+=(target-atmosphereWear[r.id])*(1-Math.exp(-Math.max(0,dt)*1.7));
    }
  }

  function resize(newInsets) {
    if (newInsets) insets = newInsets;
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cw = canvas.width = Math.max(1, Math.round(r.width * dpr));
    ch = canvas.height = Math.max(1, Math.round(r.height * dpr));
    const z = Math.min(r.width / (TW * 8.5), r.height / (TH * 13));
    zoom = Math.max(0.85, Math.min(1.6, z)) * dpr;
  }

  function anchor() {
    const top = insets.top * dpr, bottom = insets.bottom * dpr;
    return { x: cw / 2, y: top + (ch - top - bottom) * 0.5 };
  }
  function worldToScreen(wx, wy) {
    const a = anchor();
    return { x: a.x + (wx - cam.x) * zoom, y: a.y + (wy - cam.y) * zoom };
  }
  function screenToWorld(sx, sy) {
    const a = anchor();
    return { x: (sx - a.x) / zoom + cam.x, y: (sy - a.y) / zoom + cam.y };
  }

  // ---------- primitives ----------
  function poly(pts, fill, stroke, lw = 1) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }
  const diamond = (x, y, w, h, fill, stroke, lw) => poly([[x, y - h / 2], [x + w / 2, y], [x, y + h / 2], [x - w / 2, y]], fill, stroke, lw);
  function ellipse(x, y, rx, ry, fill, stroke, lw = 1) {
    ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }
  function line(x1, y1, x2, y2, color, w = 1) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
  }
  /** Isometric box sitting on the floor at (x, y). w = footprint width in px. */
  function box(x, y, w, h, top, left, right, stroke) {
    const hw = w / 2, hh = w / 4;
    poly([[x - hw, y], [x, y + hh], [x, y + hh - h], [x - hw, y - h]], left, stroke);
    poly([[x, y + hh], [x + hw, y], [x + hw, y - h], [x, y + hh - h]], right, stroke);
    diamond(x, y - h, w, w / 2, top, stroke);
  }
  function glow(color, blur, fn) {
    ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = blur * zoom; fn(); ctx.restore();
  }

  // ---------- background ----------
  // Deep-space layers drift at different rates; keep distant art behind the map.
  const spaceRandom=(i,salt)=>{const n=Math.sin(i*127.1+salt*311.7)*43758.5453;return n-Math.floor(n);};
  const wrap=(v,max)=>((v%max)+max)%max;
  function spaceGlow(x,y,r,inner,outer='#00000000'){
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,inner);g.addColorStop(1,outer);ctx.fillStyle=g;
    ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  function drawPlanet(x,y,r,t,ringed=true){
    spaceGlow(x,y,r*1.45,ringed?'#537dac44':'#b18c8544');
    if(ringed){
      ctx.save();ctx.translate(x,y);ctx.rotate(-.30);
      for(let k=0;k<6;k++)ellipse(0,0,r*(1.28+k*.078),r*(.26+k*.018),null,k%2?'#b0b7bf44':'#697d9d55',r*.025);
      ctx.restore();
    }
    const body=ctx.createLinearGradient(x-r*.72,y-r*.85,x+r*.85,y+r*.76);
    body.addColorStop(0,ringed?'#b3c6ce':'#d2ae92');body.addColorStop(.35,ringed?'#6d97b2':'#9b827f');
    body.addColorStop(.7,ringed?'#34496e':'#52465d');body.addColorStop(1,'#141a30');
    ellipse(x,y,r,r,body);
    ctx.save();ctx.beginPath();ctx.ellipse(x,y,r,r,0,0,Math.PI*2);ctx.clip();
    // Banded weather with slow independent drift and curved cloud strata.
    for(let i=0;i<12;i++){
      const yy=y-r*.94+i*r*.17,wave=Math.sin(t*.000065+i*1.4)*r*.12;
      ctx.beginPath();ctx.moveTo(x-r,yy-wave);
      ctx.bezierCurveTo(x-r*.35,yy+r*.15+wave,x+r*.4,yy-r*.08-wave,x+r,yy+r*.15);
      ctx.strokeStyle=i%3===0?(ringed?'#d0ddd943':'#d6bda23d'):(ringed?'#354b7450':'#53445a50');
      ctx.lineWidth=r*(i%3===0?.045:.085);ctx.stroke();
    }
    const shade=ctx.createRadialGradient(x-r*.35,y-r*.43,r*.12,x+r*.25,y+r*.25,r*1.2);
    shade.addColorStop(0,'#ffffff00');shade.addColorStop(.53,'#101a3000');shade.addColorStop(1,'#070d22cf');
    ctx.fillStyle=shade;ctx.fillRect(x-r,y-r,r*2,r*2);ctx.restore();
    ellipse(x,y,r,r,null,ringed?'#a7c6db55':'#d1a89344',Math.max(1,r*.007));
    if(ringed){
      // Only the front arc of the ring overlays the planet.
      ctx.save();ctx.translate(x,y);ctx.rotate(-.30);
      for(let k=0;k<6;k++){
        ctx.beginPath();ctx.ellipse(0,0,r*(1.28+k*.078),r*(.26+k*.018),0,0,Math.PI);
        ctx.strokeStyle=k%2?'#aebbc078':'#7589a26e';ctx.lineWidth=r*.023;ctx.stroke();
      }ctx.restore();
    }
  }
  function drawBackground(t,scene='station',travelSpeed=0,geology=null){
    ctx.setTransform(1,0,0,1,0,0);
    const asteroid=scene==='asteroid',m=Math.min(cw,ch);
    const g=ctx.createLinearGradient(0,0,cw,ch);
    g.addColorStop(0,asteroid?(geology?.sky||'#161328'):'#0d1b32');g.addColorStop(.56,'#060b18');g.addColorStop(1,asteroid?(geology?.sky||'#21162e'):'#11172d');
    ctx.fillStyle=g;ctx.fillRect(0,0,cw,ch);
    // Soft nebula clouds: a few large gradients, not per-pixel noise.
    for(let i=0;i<8;i++){
      const x=cw*(.10+i*.125)+Math.sin(t*.00005+i)*m*.045-cam.x*dpr*.025;
      const y=ch*(.18+i*.074)+Math.sin(i*1.8)*m*.17-cam.y*dpr*.023;
      spaceGlow(x,y,m*(.25+spaceRandom(i,4)*.19),asteroid?(geology?rgba(geology.nebula,i%2?.16:.10):(i%2?'#67478529':'#b06e8e23')):(i%2?'#315f8b29':'#426f9225'));
    }
    for(let i=0;i<190;i++){
      const layer=i%3,drift=travelSpeed*t*(.018+layer*.010),factor=.025+layer*.045;
      const x=wrap(spaceRandom(i,2)*cw-cam.x*dpr*factor+ t*.0008*(layer+1)*dpr+drift,cw);
      const y=wrap(spaceRandom(i,3)*ch-cam.y*dpr*factor+t*.0003*(layer+1)*dpr,ch);
      const r=(.46+layer*.38)*dpr,twinkle=.58+.22*Math.sin(t*.0012+i*2.3);
      ctx.globalAlpha=(.27+layer*.26)*twinkle;
      if(travelSpeed>0&&layer===2)line(x-20*dpr*travelSpeed,y,x,y,'#b3d4ec',r);
      else ellipse(x,y,r,r,i%9===0?'#ffe2b9':i%5===0?'#b7cfff':'#e1edf7');
      if(i%29===0&&layer>0){
        ctx.globalAlpha*=.65;line(x-r*3,y,x+r*3,y,'#c8e7ff',.55*dpr);line(x,y-r*3,x,y+r*3,'#c8e7ff',.55*dpr);
      }
    }
    ctx.globalAlpha=1;
    const gx=cw*(asteroid?.19:.80)-cam.x*dpr*.035,gy=ch*(asteroid?.16:.23)-cam.y*dpr*.029;
    drawPlanet(gx,gy,m*(asteroid?.115:.28),t,!asteroid);
    if(asteroid){
      // Far silhouettes never enter the playable map or take input.
      for(let i=0;i<7;i++){
        const x=wrap(spaceRandom(i,7)*cw+t*.0014*dpr-cam.x*dpr*.055,cw),y=ch*(.07+spaceRandom(i,8)*.78);
        const r=m*(.009+spaceRandom(i,9)*.020);
        poly([[x-r,y],[x-r*.55,y-r*.66],[x+r*.4,y-r*.85],[x+r,y-r*.1],[x+r*.65,y+r*.53],[x-r*.27,y+r*.72]],'#2b2a3b','#464052',.7*dpr);
        poly([[x-r*.55,y-r*.66],[x+r*.4,y-r*.85],[x+r*.4,y-r*.12],[x-r*.27,y+r*.72]],'#494053');
      }
    }else{
      // A small orbiting moon and a subtle illuminated rim.
      const a=t*.000018;
      const x=gx+Math.cos(a)*m*.39,y=gy+Math.sin(a)*m*.15;
      const r=m*.035;
      const moon=ctx.createLinearGradient(x-r,y-r,x+r,y+r);moon.addColorStop(0,'#aeb8c2');moon.addColorStop(1,'#28364d');
      ellipse(x,y,r,r,moon,'#8b9cb255',.8*dpr);
      ellipse(x-r*.25,y+r*.18,r*.25,r*.18,'#52617288');
    }
  }

  const smooth01=k=>{k=Math.max(0,Math.min(1,k));return k*k*(3-2*k);};
  // Short screen-space journey. No game state is changed here.
  // Large KX-7 silhouette, shared across outbound and return establishing shots.
  function cinematicAsteroid(x,y,scale,t,geology=sectorArt(0)){
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
    const shape=[[-113,4],[-89,-48],[-28,-75],[42,-65],[99,-31],[123,14],[65,57],[-18,67],[-78,41]];
    const rock=eqMetal(-113,-75,236,142,geology.high,geology.low,geology.shadow);
    poly(shape,rock,'#342c43',1.5);
    poly([[-89,-48],[-28,-75],[42,-65],[18,-25],[-53,-12]],geology.high,geology.shadow,.9);
    poly([[18,-25],[42,-65],[99,-31],[123,14],[51,9]],geology.rim,geology.shadow,.8);
    poly([[-113,4],[-53,-12],[18,-25],[51,9],[65,57],[-18,67],[-78,41]],geology.low,geology.shadow,.9);
    poly([[-113,4],[-78,41],[-18,67],[-28,44],[-68,22]],geology.shadow);
    ctx.save();ctx.beginPath();shape.forEach((q,i)=>i?ctx.lineTo(...q):ctx.moveTo(...q));ctx.closePath();ctx.clip();
    for(let i=0;i<30;i++){
      const px=-110+spaceRandom(i,37)*220,py=-65+spaceRandom(i,38)*120,r=3+spaceRandom(i,39)*10;
      ellipse(px,py,r,r*.45,'#493d5570','#aa96b44d',.8);
      line(px-r*.55,py-r*.18,px,py-r*.38,'#c4adbe44',.75);
    }
    for(let i=0;i<7;i++){
      const px=-75+i*23,py=-25+Math.sin(i*2.1)*19;
      line(px-8,py+9,px+2,py-8,'#b991e6',1.5);
      poly([[px-3,py+5],[px-1,py-6],[px+4,py-10],[px+7,py+2]],'#ad84d4','#d5b2ef',.7);
    }
    ctx.restore();
    // Survey landing beacons are separate from the natural rock.
    diamond(-8,-4,30,15,'#29394888','#a6cbd3',.9);
    for(const d of [-1,1])ellipse(-8+d*14,-4,2,1.4,'#b5ffe1');
    ctx.restore();
  }
  function drawTravel(t,progress,destination,reduced=false,sector=0){
    const {p,phase,local,fade}=flightMoment(progress),out=destination==='asteroid';
    const q=smooth01(p),unit=Math.min(cw,ch)/390,clock=reduced?0:p*2400;
    const scene=p<.5?(out?'station':'asteroid'):destination;
    // Use film time, not wall-clock time, for reproducible and continuous star drift.
    const geology=sectorArt(sector);
    drawBackground(clock,scene,reduced?0:.62*Math.sin(p*Math.PI),geology);
    ctx.setTransform(1,0,0,1,0,0);
    const source=out?'station':'asteroid',dest=destination;
    const landmark=(type,x,y,k,alpha)=>{
      if(alpha<=0)return;ctx.save();ctx.globalAlpha=alpha;
      if(type==='station')introStation(x,y,unit*k,clock,true);
      else cinematicAsteroid(x,y,unit*k,clock,geology);
      ctx.restore();
    };
    const depart=1-smooth01(p/.48),arrive=smooth01((p-.52)/.48);
    landmark(source,cw*(.22-.08*q),ch*.49,.98-.43*q,depart);
    landmark(dest,cw*(.87-.12*arrive),ch*.45,.48+.66*arrive,arrive);
    // Continuous ship trajectory, with a readable silhouette throughout.
    const shipX=cw*(.24+.53*q),shipY=ch*(.57-.07*Math.sin(p*Math.PI));
    const bank=1.02+(reduced?0:.23*Math.sin(p*Math.PI*2));
    const scale=unit*(1.35+.36*Math.sin(p*Math.PI));
    ctx.save();ctx.translate(shipX,shipY);ctx.rotate(bank);ctx.scale(scale,scale);
    const burn=.25+.75*Math.sin(p*Math.PI);
    for(const dx of [-20,20]){
      const len=11+burn*34+(reduced?0:Math.sin(clock*.05+dx)*2);
      const g=ctx.createLinearGradient(dx,-10,dx,-10+len);
      g.addColorStop(0,'#ecffff');g.addColorStop(.25,'#76e3f5');g.addColorStop(1,'#3888c400');
      poly([[dx-4,-10],[dx+4,-10],[dx+2,-10+len*.65],[dx,-10+len],[dx-2,-10+len*.65]],g);
      poly([[dx-1.6,-10],[dx+1.6,-10],[dx,-10+len*.47]],'#e7ffff');
    }
    drawCapsule(0,0,true,clock,1,true);ctx.restore();
    // Diegetic flight telemetry; DOM title and Skip remain the primary controls.
    const margin=18*dpr,y=ch*.76,barW=Math.min(cw*.48,200*dpr);
    ctx.font='bold '+Math.round(9*dpr)+'px monospace';ctx.textAlign='center';ctx.fillStyle='#b4d8df';
    ctx.fillText(phase==='departure'?'DEPARTURE':phase==='cruise'?'IN TRANSIT':'FINAL APPROACH',cw/2,y);
    line(cw/2-barW/2,y+11*dpr,cw/2+barW/2,y+11*dpr,'#40566a',2*dpr);
    line(cw/2-barW/2,y+11*dpr,cw/2-barW/2+barW*p,y+11*dpr,'#90e5d6',2*dpr);
    const vignette=ctx.createRadialGradient(cw*.5,ch*.49,Math.min(cw,ch)*.13,cw*.5,ch*.49,Math.max(cw,ch)*.72);
    vignette.addColorStop(0,'#050a1400');vignette.addColorStop(1,'#040912b8');ctx.fillStyle=vignette;ctx.fillRect(0,0,cw,ch);
    // Conceal the background palette transition; no white flashes.
    const middle=.83*(1-smooth01(Math.abs(p-.5)/.105));
    if(fade>0||middle>0){ctx.fillStyle=rgba('#050913',Math.max(fade*.94,middle));ctx.fillRect(0,0,cw,ch);}
  }

  // ---------- opening cinematic: Emergency Arrival ----------
  // Separate private courier, not the KX-07 survey shuttle found later.
  // `idle` (0-1) overrides thrust for a parked courier (used by the Access Port berth).
  function introCourier(x,y,scale,angle,t,failed=false,idle=null,berth=null){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);
    const ink='#111e2b',alloy=eqMetal(-35,-69,70,91,'#e2dfd1','#8b9ea4','#43596a');
    const thrust=berth!==null?0:idle!==null?idle*(.85+.15*Math.sin(t*.02)):failed?(Math.sin(t*.021)>.6? .26:0):.9+.1*Math.sin(t*.039);
    if(thrust){
      const len=39*thrust;
      for(const xx of [-13,13]){
        const g=ctx.createLinearGradient(xx,14,xx,14+len);g.addColorStop(0,failed?'#ffe1ae':'#d9ffff');g.addColorStop(.32,failed?'#ed865e':'#60cee9');g.addColorStop(1,'#529ac500');
        poly([[xx-5,14],[xx+5,14],[xx+2,14+len*.8],[xx,14+len],[xx-2,14+len*.8]],g);
      }
    }
    // Swept wings, one pilot canopy, side-mounted tanks and a distinctive blue stripe.
    poly([[-13,-32],[-43,7],[-34,22],[-11,12],[11,12],[34,22],[43,7],[13,-32]],'#506775',ink,1.6);
    for(const d of [-1,1]){
      poly([[d*17,-24],[d*36,5],[d*31,12],[d*19,6]],alloy,ink,1);
      line(d*24,-8,d*34,7,'#b3c4c7',1.2);
      eqRect(d*13-7,-8,14,24,4,'#3a5261',ink,1.2);
      ellipse(d*13,15,5,2.7,'#101c29','#8da6ae',1);
      if(thrust)ellipse(d*13,15,2.8,1.4,failed?'#ffc078':'#c4ffff');
      ellipse(d*34,10,2,1.4,d<0?'#f19a79':'#83e8d5',ink,.6);
    }
    poly([[-15,10],[-19,-25],[-10,-52],[0,-67],[10,-52],[19,-25],[15,10],[0,20]],alloy,ink,1.6);
    poly([[-15,10],[0,20],[15,10],[16,0],[0,8],[-16,0]],'#304858',ink,1);
    poly([[-12,-32],[0,-50],[12,-32],[10,-18],[0,-13],[-10,-18]],eqMetal(-12,-50,24,34,'#a4dce7','#447e93','#122c42'),'#435d6b',1.3);
    line(-7,-34,-1,-43,'#d8f6f8',1.5);line(0,-49,0,-15,'#597b88',1.1);
    poly([[-17,-16],[0,-10],[17,-16],[15,-10],[0,-4],[-15,-10]],'#5195ae',ink,.8);
    eqRect(-5,-2,10,10,2,'#6f8792',ink);line(-3,2,3,2,'#273c4c',1);
    // Fastened access plates, radiator louvers, edge glints and a nose sensor.
    for(const d of [-1,1]){
      poly([[d*13,-45],[d*18,-29],[d*16,-19],[d*12,-28]],'#718a96',ink,.7);
      line(d*12,-50,d*17,-33,'#d5ddd4',.9);
      for(let j=0;j<3;j++)line(d*25,-4+j*3,d*30,1+j*3,'#253947',1);
      ellipse(d*9,8,1.2,1,'#a9bcc1','#354d5b',.5);
    }
    poly([[-3,-60],[0,-64],[3,-60],[0,-57]],'#385a70',ink,.65);
    line(-2,-59,2,-59,'#c1f1ee',.8);
    ctx.font='bold 6px monospace';ctx.textAlign='center';ctx.fillStyle='#d8e7e5';ctx.fillText('M-12',0,-6);
    if(berth!==null){
      const {stage,sensors}=berth;
      if(stage===0){
        poly([[18,-21],[29,-6],[24,8],[17,2]],'#262d36',ink,1);
        eqCable([[18,-15],[28,-8],[21,1]],'#b77955',1.8);
        eqDamage(-16,-26,9,20);eqDamage(11,-3,12,15);
        line(14,4,25,9,'#b97d60',1.5);
      }else{
        for(const d of [-1,1]){
          poly([[d*16,-26],[d*23,-12],[d*18,0],[d*14,-5]],'#c6cdc7',ink,.9);
          for(const y of [-19,-10])ellipse(d*17,y,1.25,1,'#405663','#b3c1c3',.6);
        }
      }
      if(stage>=2){
        for(const d of [-1,1]){
          eqRect(d*13-6,-7,12,22,3,'#748d98',ink,1);
          for(let i=0;i<3;i++)line(d*13-4,-3+i*4,d*13+4,-3+i*4,'#294b5b',1.1);
          ellipse(d*13,15,5.6,3,'#293e4c','#b7c6c9',1);
          glow('#79e0f2',5,()=>ellipse(d*13,15,2.7,1.4,'#a4edf4'));
        }
      }
      if(stage>=3){
        eqRect(-6,-5,12,11,2,'#38334f','#b3a1cd',1);
        glow('#bf93fa',7,()=>poly([[0,-5],[4,0],[0,5],[-4,0]],'#e5caff',ink,.6));
        for(const d of [-1,1]){
          line(d*6,-1,d*16,-5,'#ad88df',1.3);
          if(sensors>=1){eqRect(d*27-3,-2,6,11,1.5,'#7e96a1',ink);ellipse(d*27,0,1.5,1.3,'#b9f6ef');}
          if(sensors>=2){line(d*28,-2,d*33,-10,'#aebfc4',1.6);ellipse(d*33,-10,2.5,1.7,'#81cfdc',ink,.7);}
          if(sensors>=3){poly([[d*31,4],[d*40,-1],[d*40,8],[d*34,11]],'#95abb6',ink,.9);line(d*34,5,d*39,2,'#c8b0fa',1.5);}
        }
      }
    }
    if(failed&&berth===null){eqDamage(10,-2,10,14);line(14,4,25,9,'#dc906a',1.8);
      for(let i=0;i<7;i++){const k=(t*.0017+i*.137)%1;ctx.save();ctx.globalAlpha=(1-k)*.9;line(17+k*15,6+k*29,18+k*20,10+k*33,'#ffb76d',1.3);ctx.restore();}
    }
    ctx.restore();
  }
  function introStation(x,y,scale,t,online=false){
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
    // A derelict orbital platform: broad spine, pressure modules, bracing,
    // solar wings and a maintenance docking aperture beside the core.
    line(-114,0,112,0,'#273b4a',12);line(-108,-4,106,-4,'#637784',2.5);
    line(0,-64,0,52,'#3a4e5b',9);
    for(let i=-3;i<=3;i++)line(i*29-11,2,i*29+11,-12,'#81919a',1.7);
    for(const d of [-1,1]){
      ctx.save();ctx.translate(d*116,-8);
      poly([[-34,-20],[34,-20],[42,14],[-26,14]],'#22364b','#6d8292',1.3);
      for(let a=0;a<6;a++)for(let b=0;b<3;b++){
        const px=-31+a*10.6+b*2.5,py=-17+b*10.2;
        poly([[px,py],[px+9,py],[px+11,py+8],[px+2,py+8]],'#2f4864','#506b81',.5);
      }
      if(d===1&&!online)poly([[7,-20],[34,-20],[41,14],[29,11],[15,0]],'#080f1c');
      ctx.restore();
      box(d*62,1,49,25,'#80939d','#485d6c','#2b4051','#152633');
      for(let i=0;i<3;i++)line(d*62-11+i*10,-13,d*62-8+i*10,-3,'#243644',3);
    }
    box(0,5,82,44,'#81949e','#526875','#334a58','#152632');
    box(0,-28,35,19,'#9aabb0','#536977','#354b5b','#162633');
    for(const d of [-1,1]){
      eqRect(d*23-5,-32,10,28,2,'#566c79','#263946');line(d*23,-31,d*23,-9,'#a5b0b4',1.5);
    }
    // Layered pressure modules, panel seams, exterior pipes and radiator fins.
    for(const d of [-1,1]){
      box(d*35,-28,28,18,'#8199a3','#536e7a','#2e4658','#162736');
      for(let j=0;j<4;j++){
        const xx=d*62-14+j*8;
        eqRect(xx,-11,5,9,1.2,'#293d4c','#8ea5af',.65);
        if(online)line(xx+1,-8,xx+4,-8,'#8bdccc',.8);
      }
      eqCable([[d*20,-23],[d*34,-13],[d*54,-13],[d*58,-4]],'#9aa8a7',2);
      for(let j=0;j<5;j++)line(d*80,-7+j*3,d*92,-12+j*3,'#708a9a',1.3);
      line(d*99,-7,d*116,-8,'#91a6ad',2);
      ellipse(d*81,1,2,1.5,online?'#8ce6d5':'#965e4e');
    }
    for(let i=0;i<5;i++)eqRect(-29+i*13,-31,8,6,1.2,'#203747','#718c98',.7);
    // Docking port, dark aperture and weak emergency locator.
    ellipse(0,17,24,14,'#667b86','#1a2b39',2);
    ellipse(0,17,17,9,'#111c29','#96a7ac',1.4);
    ellipse(0,17,11,6,'#030711');
    for(const d of [-1,1]){
      line(d*19,10,d*13,13,'#ba925a',2.7);
      line(d*21,18,d*15,20,'#ba925a',2.7);
    }
    if(!online){eqDamage(19,-7,16,11);eqDamage(-51,-12,12,8);}
    const pulse=.35+.35*(.5+.5*Math.sin(t*.0035));
    ctx.save();ctx.globalAlpha=pulse;ellipse(0,5,3.5,2.1,online?'#9ff5dc':'#e88c6f');ctx.restore();
    line(0,-47,0,-74,'#839ca7',2);line(-8,-65,8,-65,'#839ca7',1.2);
    ctx.restore();
  }
  function introCockpit(t,u,stage,reduced){
    const w=stage.width,h=stage.height,m=Math.min(w,h);
    const jitter=reduced?0:Math.sin(t*.027)*m*.003*(1-u*.5);
    ctx.save();ctx.translate(jitter,0);
    // Window framing: outside stars remain visible, with a looming hull ahead.
    poly([[0,0],[w*.19,0],[w*.30,h*.47],[0,h*.59]],'#142332','#506676',2);
    poly([[w,0],[w*.81,0],[w*.70,h*.47],[w,h*.59]],'#142332','#506676',2);
    poly([[0,h*.54],[w*.25,h*.47],[w*.75,h*.47],[w,h*.54],[w,h],[0,h]],'#101c2a','#43596a',2);
    const top=h*.48,unit=m/390;
    ctx.save();ctx.translate(w*.5,top+unit*36);ctx.scale(unit,unit);
    eqRect(-112,-12,224,64,9,'#253748','#607585',1.8);
    eqRect(-105,-6,100,49,5,'#0a1825','#4d6373');
    eqRect(5,-6,100,49,5,'#0a1825','#4d6373');
    ctx.font='bold 8px monospace';ctx.textAlign='left';ctx.fillStyle='#ffab88';ctx.fillText('MAIN DRIVE',-98,5);
    ctx.font='bold 14px monospace';ctx.fillText('OFFLINE',-98,22);
    ctx.fillStyle='#987c70';ctx.font='7px monospace';ctx.fillText('BUS VOLTAGE  LOW',-98,35);
    ctx.fillStyle='#8cc7c6';ctx.font='bold 8px monospace';ctx.fillText('EMERGENCY BEACON',12,5);
    ctx.strokeStyle='#386b74';ctx.lineWidth=.8;
    for(const r of [9,16]){ctx.beginPath();ctx.arc(72,24,r,0,Math.PI*2);ctx.stroke();}
    const a=t*.003;line(72,24,72+16*Math.cos(a),24+16*Math.sin(a),'#8ce3ca',1.2);
    ellipse(78,17,2,2,'#ffb477');
    for(let i=0;i<6;i++)ellipse(-86+i*33,51,3,2.3,i===1||i===3?'#e38a68':'#617d85');
    // Mechanical switches and amber warning strip.
    for(let i=0;i<5;i++){
      eqRect(-97+i*18,42,11,6,1.3,'#243747','#536e7a',.6);
      line(-94+i*18,44,-89+i*18,44,i===0?'#ffb68b':'#7f9caa',.9);
    }
    ctx.fillStyle='#efab84';ctx.font='bold 7px monospace';ctx.textAlign='center';ctx.fillText('AUXILIARY POWER ONLY',0,-16);
    // Suited hands brace the yoke.
    line(-54,80,-39,64,'#172332',17);line(54,80,39,64,'#172332',17);
    line(-54,80,-39,64,'#d4d8cc',13);line(54,80,39,64,'#d4d8cc',13);
    line(-40,64,40,64,'#536a79',9);ellipse(-38,63,7,6,'#314a58','#9aabac',1);
    ellipse(38,63,7,6,'#314a58','#9aabac',1);ctx.restore();
    const g=ctx.createRadialGradient(w*.5,h*.35,m*.13,w*.5,h*.45,Math.max(w,h)*.65);
    g.addColorStop(0,'#df563400');g.addColorStop(1,'#d24e3526');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
    ctx.restore();
  }
  function drawIntro(t,id,u,reduced=false){
    u=Math.max(0,Math.min(1,u));
    const stage=cinematicStage(cw,ch),w=stage.width,h=stage.height,m=Math.min(w,h),unit=stage.unit;
    // Freeze incidental motion for reduced motion but retain the narrative path.
    const clock=reduced?0:t,motion=reduced?0:1;
    drawBackground(clock,'station',id==='flight'?.12*motion:0);
    ctx.setTransform(1,0,0,1,0,0);
    ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
    if(id==='title'){
      introStation(w*.71,h*.35,unit*.78,clock);
      introCourier(w*.33,h*.62,unit*1.12,.92,clock);
    }else if(id==='flight'){
      const k=smooth01(u);
      introCourier(w*(.29+.36*k),h*(.62-.16*k),unit*(1.35-.18*k),1.01+.10*Math.sin(u*Math.PI)*motion,clock);
      // Distant glints establish the depth of the orbital lane.
      for(let i=0;i<4;i++){const x=w*(.16+i*.23),y=h*(.24+spaceRandom(i,45)*.30);ellipse(x,y,1.3*dpr,1.3*dpr,'#b4d0e6');}
    }else if(id==='failure'){
      introStation(w*.60,h*.25,unit*.42,clock);
      introCockpit(clock,u,stage,reduced);
    }else if(id==='distress'){
      const k=smooth01(u),stationScale=unit*(.72+.35*k);
      introStation(w*.68,h*.38,stationScale,clock);
      introCourier(w*(.21+.13*k),h*(.66-.08*k),unit*.83,1.03+.12*Math.sin(u*5)*motion,clock,true);
      // Subtle locator rings on the port, no implication of a reply.
      const x=w*.68,y=h*.38+17*stationScale;
      for(let i=0;i<2;i++){
        const q=reduced?.4+i*.3:(u*2+i*.5)%1;
        ctx.save();ctx.globalAlpha=(1-q)*.32;ellipse(x,y,(10+q*32)*unit,(5+q*16)*unit,null,'#f0b477',1.2*dpr);ctx.restore();
      }
    }else if(id==='impact'){
      // Ship nose arrives at the actual port center at .55 (existing audio cue).
      const contact=.55,k=smooth01(Math.min(1,u/contact)),after=smooth01((u-contact)/(1-contact));
      const j=u>contact&&u<.78?Math.sin(t*.063)*m*.007*motion*(1-after):0;
      const stationScale=unit*(1.03+.20*k),stationX=w*.67+j,stationY=h*.37;
      const portX=stationX,portY=stationY+17*stationScale;
      const angle=1.0+.10*k,scale=unit*.92;
      introStation(stationX,stationY,stationScale,clock);
      const pos=courierApproach(portX,portY,scale,angle,(1-k)*w*.36);
      introCourier(pos.x,pos.y,scale,angle,clock,true,u>=contact?0:null);
      if(u>=contact&&u<.86){
        const p=(u-contact)/(.86-contact);
        ctx.save();ctx.globalAlpha=(1-p)*.72;
        for(let i=0;i<21;i++){
          const a=i*2.399,dist=m*p*(.045+spaceRandom(i,21)*.13),x=portX+Math.cos(a)*dist,y=portY+Math.sin(a)*dist;
          line(x,y,x+Math.cos(a)*m*.011,y+Math.sin(a)*m*.011,i%3===0?'#fff1cc':'#e9a46a',1.15*dpr);
        }
        ctx.restore();
        spaceGlow(portX,portY,m*.11,'#e6a36b35');
      }
      if(after>0){ctx.fillStyle=rgba('#03060c',after);ctx.fillRect(0,0,w,h);}
    }
    ctx.restore();
    // Keep narrative copy clear, with a gentle dark edge, never a full flash.
    const vignette=ctx.createRadialGradient(w*.5,h*.45,m*.15,w*.5,h*.45,Math.max(cw,ch)*.80);
    vignette.addColorStop(0,'#02061100');vignette.addColorStop(1,'#020611c2');ctx.fillStyle=vignette;ctx.fillRect(0,0,cw,ch);
  }

  // ---------- station ----------
  const roomLight = id => (id ? light[id] : 0);
  function tileLight(x, y) {
    const r = roomAt(x, y);
    if (r) return roomLight(r);
    let best = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) best = Math.max(best, roomLight(roomAt(x + dx, y + dy)));
    return best;
  }
  function tileKnown(x, y) {
    const r = roomAt(x, y);
    if (r) return known[r];
    let best = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = roomAt(x + dx, y + dy); if (n) best = Math.max(best, known[n]); }
    return best;
  }

  // ---------- hull art kit ----------
  // Every mark lives inside its existing tile. No map or collision changes.
  const DECK_STYLES = {
    core:     { steel:'#3d4d58', trim:'#bd814b', label:'REACTOR', code:'01' },
    cargo:    { steel:'#48524f', trim:'#c2a367', label:'CARGO',   code:'02' },
    workshop: { steel:'#46535f', trim:'#cb925d', label:'WORKSHOP',code:'03' },
    solar:    { steel:'#405e65', trim:'#75b4af', label:'SOLAR',   code:'04' },
    comms:    { steel:'#43566b', trim:'#7dabc8', label:'COMMS',   code:'05' },
    drones:   { steel:'#40565d', trim:'#83c2ab', label:'DRONES',  code:'06' },
    hangar:   { steel:'#4c535c', trim:'#d5ab6b', label:'LAUNCH',  code:'07' },
    port:     { steel:'#454c57', trim:'#cf8a63', label:'ACCESS',  code:'08' },
    hydro:    { steel:'#43524e', trim:'#7fd6a0', label:'HYDRO',   code:'09' },
    vault:    { steel:'#4d4e55', trim:'#d6b46b', label:'VAULT',   code:'10' },
    armory:   { steel:'#4e4950', trim:'#e0786b', label:'ARMORY',  code:'11' },
  };
  const defaultDeck={ steel:'#40515e', trim:'#bda16b', label:'ACCESS', code:'00' };
  const hashTile=(x,y)=>(((x+31)*73856093)^((y+17)*19349663))>>>0;
  const nearbyRoom=(x,y)=>roomAt(x,y)||roomAt(x+1,y)||roomAt(x,y+1)||roomAt(x-1,y)||roomAt(x,y-1);
  const detailColor=(a,b,amount)=>mix(a,b,amount);
  // Local tile coordinates: u/v follow the two isometric grid axes.
  function deckPoint(p,u,v,z=0){return [p.x+(u-v)*TW/2,p.y+(u+v)*TH/2-z];}
  function deckRect(p,u0,v0,u1,v1,fill,stroke,lw=1,z=0){
    poly([deckPoint(p,u0,v0,z),deckPoint(p,u1,v0,z),deckPoint(p,u1,v1,z),deckPoint(p,u0,v1,z)],fill,stroke,lw);
  }
  function deckLine(p,u0,v0,u1,v1,color,w=1,z=0){
    const a=deckPoint(p,u0,v0,z),b=deckPoint(p,u1,v1,z);
    line(a[0],a[1],b[0],b[1],color,w);
  }
  function deckBolt(p,u,v,color){
    const a=deckPoint(p,u,v);ellipse(a[0],a[1],1.25,.75,'#101b25',color,.65);
  }
  function deckStripe(p,u0,v0,u1,v1,color){
    deckRect(p,u0,v0,u1,v1,'#17242d');
    const alongU=(u1-u0)>(v1-v0);
    for(let i=0;i<5;i++){
      const f=i/5,step=.105;
      if(alongU){
        const a=u0+(u1-u0)*f,b=Math.min(u1,a+(u1-u0)*step);
        deckRect(p,a,v0,b,v1,color);
      }else{
        const a=v0+(v1-v0)*f,b=Math.min(v1,a+(v1-v0)*step);
        deckRect(p,u0,a,u1,b,color);
      }
    }
  }
  function artVisible(p,pad=100){
    const s=worldToScreen(p.x,p.y),m=pad*zoom;
    return s.x>=-m&&s.x<=cw+m&&s.y>=-m&&s.y<=ch+m;
  }
  function drawFloor(state,t){
    for(let sum=0;sum<MAP_W+MAP_H;sum++){
      for(let y=0;y<MAP_H;y++){
        const x=sum-y;
        if(x<0||x>=MAP_W)continue;
        const type=tileAt(x,y);
        if(type!==FLOOR&&type!==DOOR)continue;
        const p=project(x,y);
        if(!artVisible(p,80))continue;
        const L=tileLight(x,y),K=tileKnown(x,y),r=roomAt(x,y);
        const style=DECK_STYLES[r]||defaultDeck,h=hashTile(x,y);
        // Even a dark accessible room has readable, muted materials.
        const exposure=Math.min(1,.22+K*.25+L*.53);
        const roomHue=atmosphereState[r]?.color||'#a6d3df';
        const base=detailColor(detailColor('#101925',style.steel,exposure),roomHue,L*.075);
        const face=detailColor(base,'#8798a0',(h%5)*.012);
        const edge=detailColor('#0b131d','#687f89',exposure*.68);
        const seam=detailColor('#111923','#263741',exposure);
        const hi=detailColor('#23303b','#93a8aa',exposure*.55);
        const trim=detailColor('#413530',style.trim,exposure*.82);
        // The visible station edge has a solid deck slab beneath the tiles.
        if(tileAt(x+1,y)===0||tileAt(x,y+1)===0){
          const a=deckPoint(p,.5,-.5),b=deckPoint(p,.5,.5),c=deckPoint(p,-.5,.5);
          if(tileAt(x+1,y)===0)poly([a,b,[b[0],b[1]+8],[a[0],a[1]+8]],'#23313f','#121a26');
          if(tileAt(x,y+1)===0)poly([b,c,[c[0],c[1]+8],[b[0],b[1]+8]],'#1a2632','#121a26');
        }
        diamond(p.x,p.y,TW,TH,seam,'#0e1822',.8);
        deckRect(p,-.465,-.465,.465,.465,face,edge,.8);
        deckLine(p,-.44,-.44,.44,-.44,hi,.8);
        deckLine(p,-.44,-.44,-.44,.44,hi,.8);
        deckLine(p,.44,-.43,.44,.44,'#101a25',1);
        deckLine(p,-.43,.44,.44,.44,'#101a25',1);
        // Service grates are recessed, and every bolt is fixed in world space.
        const grate=type===FLOOR && (r==='core'?(h%5===0):r==='cargo'||r==='workshop'?(h%7===0):h%13===0);
        if(grate){
          deckRect(p,-.35,-.32,.35,.32,'#101c25',hi,.85);
          deckRect(p,-.30,-.27,.30,.27,'#172732');
          for(let i=-3;i<=3;i++)deckLine(p,i*.085,-.25,i*.085,.25,edge,1.2);
          deckLine(p,-.30,-.27,.30,-.27,hi,1);
          deckLine(p,-.30,.27,.30,.27,'#0b1721',1);
        }else if(type===FLOOR&&h%11===2){
          // Removable access hatch, recessed handle and four fasteners.
          deckRect(p,-.30,-.29,.30,.29,detailColor(face,'#0b1521',.22),seam,1.3);
          deckLine(p,-.26,-.24,.26,-.24,hi);
          deckLine(p,-.12,-.04,.12,-.04,'#0c1720',2.2);
          deckLine(p,-.12,.02,.12,.02,hi,.8);
          for(const u of [-.23,.23])for(const v of [-.21,.21])deckBolt(p,u,v,edge);
        }else if(type===FLOOR){
          // Panel segmentation; sparse scratches prevent uniform checkerboard.
          if(h%3===0)deckLine(p,-.43,.04,.43,.04,seam,.75);
          else if(h%3===1)deckLine(p,.03,-.43,.03,.43,seam,.75);
          for(const u of [-.36,.36])for(const v of [-.36,.36])deckBolt(p,u,v,edge);
          if(h%4===0){
            deckLine(p,-.24,.14,-.05,.10,hi,.6);
            deckLine(p,-.19,.22,.02,.17,'#16222d',.75);
          }
        }
        // Room-specific industrial paint, flush with the walking surface.
        const room=ROOMS.find(q=>q.id===r);
        if(room){
          if(r==='cargo'&&y===room.y+2)deckRect(p,-.46,.34,.46,.40,trim);
          if(r==='workshop'&&x===room.x+1)deckRect(p,.30,-.46,.38,.46,trim);
          if(r==='core'&&(x===room.x||x===room.x+room.w-1))
            deckStripe(p,x===room.x?-.43:.29,-.44,x===room.x?-.29:.43,.44,trim);
          if(r==='solar'||r==='comms'){
            if(y===room.y||y===room.y+room.h-1)deckRect(p,-.44,y===room.y?-.42:.35,.44,y===room.y?-.35:.42,trim);
          }
          if(r==='drones'&&x%2===0)deckRect(p,-.30,.30,.30,.39,trim);
          if(r==='hangar'&&y===room.y+room.h-1)deckStripe(p,-.45,.24,.45,.43,trim);
          // Small stencil at a consistent corner of each room.
          if(x===room.x&&y===room.y+room.h-1){
            ctx.save();ctx.translate(p.x,p.y);ctx.transform(.88,.44,-.88,.44,0,0);
            ctx.font='bold 8px monospace';ctx.textAlign='center';ctx.fillStyle=hi;
            ctx.fillText(style.code,0,1);ctx.restore();
          }
        }
        if(type===DOOR){
          const crossX=isFloorish(x-1,y)&&isFloorish(x+1,y);
          if(crossX){deckStripe(p,-.10,-.45,.10,.45,trim);deckLine(p,-.16,-.45,-.16,.45,hi);}
          else{deckStripe(p,-.45,-.10,.45,.10,trim);deckLine(p,-.45,-.16,.45,-.16,hi);}
        }
      }
    }
  }

  // Localized, flattened light pools are clipped to each room. The layer
  // is drawn on the deck BEFORE objects, hull and selection; it cannot
  // wash out the engineer, illuminate vacuum, or obscure a tap target.
  function deckLight(x,y,radius,color,strength){
    if(strength<.004)return;
    ctx.save();ctx.translate(x,y);ctx.scale(1,.5);
    const g=ctx.createRadialGradient(0,0,0,0,0,radius);
    g.addColorStop(0,rgba(color,strength));
    g.addColorStop(.46,rgba(color,strength*.40));
    g.addColorStop(1,rgba(color,0));
    ctx.fillStyle=g;ctx.fillRect(-radius,-radius,radius*2,radius*2);ctx.restore();
  }
  function roomClip(r){
    const pts=[[r.x-.5,r.y-.5],[r.x+r.w-.5,r.y-.5],[r.x+r.w-.5,r.y+r.h-.5],[r.x-.5,r.y+r.h-.5]].map(([x,y])=>project(x,y));
    ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.clip();
  }
  function drawDeckAtmosphere(state,t){
    for(const r of ROOMS){
      const info=atmosphereState[r.id],L=light[r.id],K=known[r.id],wear=atmosphereWear[r.id];
      if(!info||K<.025)continue;
      const center=project(r.x+(r.w-1)/2,r.y+(r.h-1)/2);
      if(!artVisible(center,Math.max(r.w,r.h)*TW))continue;
      const color=mix('#d58752',info.color,L);
      ctx.save();roomClip(r);
      for(const f of roomFixtures){
        if(f.room!==r.id)continue;
        const p=project(f.floorX,f.floorY),lamp=atmosphereLamp(L,f.slot,t,quietAtmosphere);
        if(artVisible(p,150))deckLight(p.x,p.y,85+L*25,color,K*lamp*(.13+L*.15));
      }
      // Connected inset cable channels run along the two rear deck edges.
      // Routes are restricted to this room's floor, never across doorways.
      const root=project(r.x-.31,r.y-.31);
      const ends=[[r.x+r.w-.69,r.y-.31],[r.x-.31,r.y+r.h-.69]];
      for(let i=0;i<ends.length;i++){
        const e=project(...ends[i]);
        line(root.x,root.y,e.x,e.y,'#15232e',4.2);
        line(root.x,root.y,e.x,e.y,mix('#5a4c3b',info.color,L*.8),1.2);
        if(L>.03){
          const k=quietAtmosphere?.5:((t*.00017+i*.37)%1);
          const a=Math.max(0,k-.09),b=Math.min(1,k+.09);
          ctx.save();ctx.globalAlpha=L*K*.85;
          line(root.x+(e.x-root.x)*a,root.y+(e.y-root.y)*a,root.x+(e.x-root.x)*b,root.y+(e.y-root.y)*b,info.color,2.2);
          ctx.restore();
        }
      }
      // Local machine bounce light only for genuine restored systems.
      const m=MACHINES.find(m=>m.id===ATMOSPHERE[r.id]?.system);
      if(info.repaired&&m&&L>.03){
        const p=project(m.x,m.y);
        if(artVisible(p,130)){
          const pulse=quietAtmosphere?1:.93+.07*Math.sin(t*.002+m.x);
          deckLight(p.x,p.y, r.id==='core'?106:67,info.color,.25*L*K*pulse);
        }
      }
      // Short, faded grime strokes around the service rail of damaged rooms.
      if(wear>.03){
        ctx.save();ctx.globalAlpha=wear*K*.24;
        const p=project(r.x+.3,r.y+.4);
        for(let i=0;i<4;i++)deckLine(p,-.34+i*.08,-.16,-.12+i*.07,.12,'#503b32',1.1);
        ctx.restore();
      }
      ctx.restore();
    }
  }
  // Wall light and instrument details use the same hull plane and inherit
  // its transparency. Vents are harmless localized vapor, not simulation.
  function drawWallFixture(plane,f,t,alpha){
    const info=atmosphereState[f.room],L=light[f.room],K=known[f.room],wear=atmosphereWear[f.room];
    if(!info||K<.025||alpha<.15)return;
    const lamp=atmosphereLamp(L,f.slot,t,quietAtmosphere),color=mix('#d69457',info.color,L);
    ctx.save();ctx.globalAlpha=alpha*alpha*K;
    plane.rect(.16,41,.84,50,'#20333f','#77909b',.85);
    plane.rect(.21,44,.79,47,'#0b1e2b','#526873',.65);
    ctx.globalAlpha=alpha*alpha*K*lamp;
    plane.line(.26,45.4,.74,45.4,color,3.6);
    plane.line(.28,46.2,.72,46.2,mix(color,'#ffffff',.34),.9);
    for(const u of [.20,.80]){const p=plane.at(u,49);ellipse(p[0],p[1],1.1,.9,'#a3b4b9');}
    // Compact telemetry panel: restrained scrolling waveform, power status.
    ctx.globalAlpha=alpha*alpha*K;
    plane.rect(.22,29,.78,39,'#102431','#78919c',.75);
    plane.rect(.27,31,.73,37,L>.05?'#183747':'#302a30');
    if(L>.05){
      ctx.globalAlpha=alpha*alpha*K*L;
      for(let j=0;j<4;j++){
        const u=.31+j*.105,v=quietAtmosphere?.5:.5+.5*Math.sin(t*.004+j*1.7+f.x);
        plane.rect(u,32,u+.054,33+v*3.1,color);
      }
      plane.line(.29,37,.71,37,color,.6);
    }else{
      ctx.globalAlpha=alpha*alpha*K*.55;plane.line(.32,32,.67,36,'#cc8a5d',.9);
    }
    // Small exhaust grille and soft drifting vapor while machinery is damaged.
    if(f.vent){
      ctx.globalAlpha=alpha*alpha*K;
      plane.rect(.27,12,.73,21,'#132530','#5d7783',.7);
      for(let z=14;z<20;z+=2)plane.line(.31,z,.69,z,'#637a87',.85);
      if(wear>.02&&!quietAtmosphere&&alpha>.32){
        const q=plane.at(.50,19);
        for(let i=0;i<3;i++){
          const k=(t*.00033+i/3+f.x*.071+f.y*.037)%1;
          const a=Math.sin(Math.PI*k)*wear*K*alpha*alpha*.13;
          if(a<.008)continue;
          const px=q[0]+Math.sin(k*3.4+i)*3.5,py=q[1]-k*23;
          ctx.globalAlpha=1;
          const g=ctx.createRadialGradient(px,py,0,px,py,4+k*5);
          g.addColorStop(0,rgba('#b8cbd4',a));g.addColorStop(1,rgba('#b8cbd4',0));
          ellipse(px,py,4+k*5,4+k*5,g);
        }
      }
    }
    ctx.restore();
  }

  function isFloorish(x,y){const t=tileAt(x,y);return t===FLOOR||t===DOOR;}
  // A vertical hull face is drawn as a plane; u is horizontal and z is
  // height. This keeps ribs, vents and conduits correctly in perspective.
  function hullPlane(a,b){
    const at=(u,z)=>[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u-z];
    return {
      at,
      rect(u0,z0,u1,z1,fill,stroke,lw=1){
        poly([at(u0,z0),at(u1,z0),at(u1,z1),at(u0,z1)],fill,stroke,lw);
      },
      line(u0,z0,u1,z1,color,w=1){
        const p=at(u0,z0),q=at(u1,z1);line(p[0],p[1],q[0],q[1],color,w);
      },
    };
  }
  function drawWall(x,y,alpha,t){
    const p=project(x,y);
    if(!artVisible(p,120))return;
    const h=WALL_H;
    const L=tileLight(x,y),K=tileKnown(x,y),style=DECK_STYLES[nearbyRoom(x,y)]||defaultDeck;
    const exposure=Math.min(1,.23+K*.28+L*.49),hash=hashTile(x,y);
    const top=mix('#172332','#7a929b',exposure*.85);
    const panel=mix('#14212f','#526771',exposure);
    const edge=mix('#25333d','#99acb3',exposure*.67);
    const dark=mix('#0c1420','#293b48',exposure);
    const trim=mix('#523d31',style.trim,exposure);
    ctx.save();ctx.globalAlpha=alpha;
    const left=deckPoint(p,-.5,.5),right=deckPoint(p,.5,-.5),front=deckPoint(p,.5,.5);
    for(const [a,b,shade,side] of [[left,front,.06,0],[front,right,.17,1]]){
      const plane=hullPlane(a,b);
      const base=mix(panel,'#0b1521',shade);
      plane.rect(0,0,1,h,base,'#101a25',1);
      // Continuous skirting and an armoured upper rail.
      // Reduce overlapping decorative layers as the hull turns transparent.
      ctx.globalAlpha=alpha*alpha;
      plane.rect(0,0,1,Math.min(4,h),dark);
      plane.line(0,Math.min(4,h),1,Math.min(4,h),edge,.75);
      plane.rect(0,h-5,1,h,top,'#17232d',.9);
      plane.line(.04,h-5,.96,h-5,edge,1.25);
      if(h>15){
        plane.rect(.10,5,.90,h-5,mix(base,'#0b1721',.20),dark,.9);
        plane.line(.12,h-6,.88,h-6,edge,.65);
        // Vertical pressure-hull ribs and narrow highlight on their bevels.
        for(const u of [.04,.47,.89]){
          plane.rect(u,4,u+.065,h-3,base,edge,.65);
          plane.line(u+.014,5,u+.014,h-4,edge,.65);
        }
        if((hash+side)%5===0){
          // Louvered ventilation bank.
          plane.rect(.20,8,.79,h-7,'#0a1620',edge,.85);
          for(let z=10;z<h-8;z+=3)plane.line(.24,z,.75,z,mix(dark,edge,.47),1.15);
        }else if((hash+side)%5===1){
          // Exposed paired utility conduits, mounted against the hull.
          for(const z of [9,13]){
            plane.line(.08,z,.92,z,'#0b1722',3.1);
            plane.line(.08,z+.55,.92,z+.55,z===9?trim:edge,1.35);
          }
          plane.rect(.19,7,.25,15,base,edge,.65);
          plane.rect(.74,7,.80,15,base,edge,.65);
        }else if((hash+side)%5===2){
          // Recessed instrument panel and amber warning plate.
          plane.rect(.27,9,.72,h-7,'#0d202c',edge,.8);
          plane.line(.32,h-10,.66,h-10,L>.15?'#73d7c8':'#87544d',1.8);
          plane.rect(.32,10,.46,13,trim);
        }else{
          // Broad metal panel with inset corners and fastener marks.
          plane.rect(.18,8,.42,h-8,base,dark,.7);
          plane.rect(.57,8,.82,h-8,base,dark,.7);
          plane.line(.18,h-8,.42,h-8,edge,.6);
          plane.line(.57,h-8,.82,h-8,edge,.6);
        }
        // Mid-height reinforcement rail and fasteners emphasize the taller hull.
        plane.rect(.04,26,.96,29,dark,edge,.65);
        for(const u of [.10,.90]){
          const bolt=plane.at(u,27.5);ellipse(bolt[0],bolt[1],1.4,1.15,edge,dark,.65);
        }
        // Subtle emergency amber becomes cool teal when this room is powered.
        if((hash+side)%3===0){
          const lightColor=mix('#9a6244','#78e4d4',L);
          plane.rect(.35,h-4,.66,h-1,dark);
          plane.line(.39,h-2.5,.62,h-2.5,lightColor,1.4);
        }
      }
      const fixture=fixtureByFace.get(x+','+y+','+side);
      if(fixture)drawWallFixture(plane,fixture,t,alpha);
      ctx.globalAlpha=alpha;
    }
    diamond(p.x,p.y-h,TW,TH,top,'#192631',1);
    ctx.globalAlpha=alpha*alpha;
    deckRect(p,-.41,-.41,.41,.41,mix(top,'#17212a',.27),edge,.7,h);
    deckLine(p,-.39,-.39,.39,-.39,edge,1,h);
    deckLine(p,-.39,-.39,-.39,.39,edge,1,h);
    deckRect(p,-.25,-.075,.25,.075,dark,edge,.65,h);
    // Keep a visible structural outline at the base when the wall fades.
    ctx.globalAlpha=Math.max(.28,alpha);
    deckLine(p,-.5,.5,.5,.5,edge,1.35);
    deckLine(p,.5,.5,.5,-.5,edge,1.35);
    ctx.restore();
  }

  function drawDoor(state,door,t,dt,alpha){
    const p=project(door.x,door.y);
    if(!artVisible(p,110))return;
    const open=isDoorOpen(state,door),a=doorAnim[door.id]??(open?1:0);
    // Slide the pressure leaves sideways into their track housings.
    doorAnim[door.id]=open?Math.min(1,a+dt*1.8):Math.max(0,a-dt*2);
    const k=doorAnim[door.id],L=tileLight(door.x,door.y);
    const alongX=isFloorish(door.x-1,door.y);
    const offsets=alongX?[[0,-.5],[0,.5]]:[[-.5,0],[.5,0]];
    const posts=offsets.map(([dx,dy])=>{const q=project(door.x+dx,door.y+dy);return [q.x,q.y];});
    // Orient the visible face left-to-right so details are never mirrored.
    posts.sort((a,b)=>a[0]-b[0]);
    const plane=hullPlane(posts[0],posts[1]);
    const steel=mix('#334451','#879ca6',.28+L*.65);
    const edge=mix('#3e5665','#b3c6c9',L*.65);
    const leaf=mix('#3c4d5a','#627784',L*.7);
    const recess='#17252f',amber='#c39555';
    const led=open?'#77e8c4':door.lock.type==='repair'?'#f5b75f':door.lock.type==='rank'?'#9fb8ff':'#e68079';
    const height=DOOR_H;
    ctx.save();ctx.globalAlpha=alpha;
    // Door sill, rails and recessed gasket.
    plane.rect(0,0,1,3,recess,edge,.7);
    plane.line(.10,2,.90,2,edge,.9);
    if(k<1){
      const slide=.5*(1-k);
      for(const [u0,u1,side] of [[.13,.13+slide*.74,0],[.87-slide*.74,.87,1]]){
        if(u1-u0<.003)continue;
        plane.rect(u0,3,u1,height-6,leaf,'#0d1923',1);
        ctx.globalAlpha=alpha*alpha;
        const inset=Math.min(.035,(u1-u0)*.18);
        plane.rect(u0+inset,7,u1-inset,height-10,mix(leaf,'#142331',.27),recess,.8);
        plane.line(u0+inset,height-10,u1-inset,height-10,edge,.7);
        plane.line(u0+inset,9,u1-inset,9,edge,.65);
        if(u1-u0>.18){
          const mid=(u0+u1)/2;
          plane.rect(mid-.065,26,mid+.065,37,recess);
          plane.line(mid-.036,31,mid+.036,31,amber,2);
          plane.rect(u0+inset,14,u1-inset,17,steel,recess,.75);
          plane.rect(u0+inset,44,u1-inset,47,steel,recess,.75);
        }
        ctx.globalAlpha=alpha;
      }
    }
    // Thick jambs are articulated, with pistons, safety stripes and a
    // physical header that remains visible even after the panels retract.
    for(const [u0,u1] of [[-.025,.16],[.84,1.025]]){
      plane.rect(u0,0,u1,height,steel,'#101b27',1.2);
      ctx.globalAlpha=alpha*alpha;
      plane.rect(u0+.025,4,u1-.025,height-5,recess,edge,.75);
      plane.line((u0+u1)/2,6,(u0+u1)/2,height-7,edge,2.4);
      plane.rect(u0,0,u1,5,steel,edge,.8);
      for(let z=7;z<15;z+=4)plane.rect(u0+.018,z,u1-.018,z+2,amber);
      plane.rect(u0,height-10,u1,height-4,steel,edge,.9);
      ctx.globalAlpha=alpha;
    }
    plane.rect(-.055,height-9,1.055,height+1,steel,'#13202a',1.5);
    ctx.globalAlpha=alpha*alpha;
    plane.rect(.14,height-6,.86,height-.5,recess,edge,.8);
    ctx.globalAlpha=Math.max(.36,alpha);
    plane.line(.22,height-3.2,.78,height-3.2,led,2);
    const ledP=plane.at(.5,height+2.7);
    ellipse(ledP[0],ledP[1],4.5,2.6,'#1a2934',edge,.8);
    ellipse(ledP[0],ledP[1],2.1,1.15,led);
    ctx.globalAlpha=Math.max(.3,alpha);
    plane.line(.04,1,.96,1,open?'#79d6c5':edge,1.35);
    ctx.restore();
  }

  // ---------- industrial equipment art kit ----------
  const equipmentInk='#15222c';
  function eqRect(x,y,w,h,r,fill,stroke=equipmentInk,lw=.85){
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lw;ctx.stroke();}
  }
  function eqMetal(x,y,w,h,a,b,c){
    const g=ctx.createLinearGradient(x,y,x+w,y+h);
    g.addColorStop(0,a);g.addColorStop(.47,b);g.addColorStop(1,c);return g;
  }
  function eqPalette(on){
    return on?{top:'#8b9da4',left:'#526873',right:'#344c59',edge:'#b4c5c5',accent:'#dd9858',light:'#8cf4d9'}
      :{top:'#58636d',left:'#3c4954',right:'#263642',edge:'#778691',accent:'#9b714e',light:'#e88070'};
  }
  function eqBase(w,h,on){
    const c=eqPalette(on);
    ellipse(0,5,w*.55,w*.22,'#020810a0');
    box(0,2,w+3,5,'#394d58','#23333e','#1b2933',equipmentInk);
    box(0,-3,w,h,c.top,c.left,c.right,equipmentInk);
    line(-w/2,-5,0,w/4-5,'#172832',1.7);line(0,w/4-5,w/2,-5,'#172832',1.7);
    for(const x of [-w*.37,w*.37])ellipse(x,-6,1.3,1.2,c.edge,equipmentInk,.65);
    line(-w*.29,w*.105-6,-w*.11,w*.195-6,c.accent,2.1);
    return c;
  }
  function eqScreen(x,y,w,h,on,t){
    eqRect(x,y,w,h,2,'#0e1c29','#708591',.9);
    eqRect(x+2,y+2,w-4,h-4,1,on?'#1b535d':'#252f3a',null);
    if(on){
      const k=Math.floor(t*.003)%3;
      for(let i=0;i<3;i++){
        const yy=y+3+(h-6)*i/2;
        line(x+3,yy,x+w-3-(i===k?Math.min(4,(w-6)/2):0),yy,i===0?'#a2ebd8':'#64aeaf',.75);
      }
    }else line(x+3,y+3,x+w-3,y+h-3,'#93665d',.8);
  }
  function eqVent(x,y,w,h,on){
    eqRect(x,y,w,h,1.5,'#182a35','#71838d',.8);
    for(let i=2;i<h-1;i+=2.7)line(x+2,y+i,x+w-2,y+i,on?'#687f88':'#414f59',.8);
  }
  function eqCable(points,color='#b8804e',width=1.7){
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      line(a[0],a[1],b[0],b[1],'#101b25',width+1.7);line(a[0],a[1],b[0],b[1],color,width);
    }
  }
  function eqDamage(x,y,w,h){
    poly([[x,y],[x+w*.65,y-2],[x+w,y+h*.65],[x+w*.22,y+h]],'#22272e99');
    line(x+w*.20,y,x+w*.46,y+h*.42,'#a98570',.8);
    line(x+w*.46,y+h*.42,x+w*.36,y+h*.72,'#1b2730',1.2);
    line(x+w*.46,y+h*.42,x+w*.8,y+h*.64,'#1b2730',1);
  }
  function drawDebris(d,t){
    const p=project(d.x,d.y),seed=hashTile(d.x,d.y),s=d.big?1.03:.79;
    if(!artVisible(p,60))return;
    ctx.save();ctx.translate(p.x,p.y);ctx.scale(s,s);
    ellipse(0,6,26,10,'#020812af');
    // Torn alloy with actual thickness, panel fasteners and bright exposed edges.
    poly([[-25,1],[-11,-7],[5,-2],[0,8],[-13,12],[-25,5]],'#23343f',equipmentInk,1);
    poly([[-25,1],[-13,-10],[-1,-7],[7,-3],[-5,3],[-13,9]],eqMetal(-24,-10,31,18,'#bac8c7','#758b96','#435c68'),equipmentInk,1);
    line(-22,0,-13,-7,'#d9e2db',.9);line(-12,7,4,-3,'#243943',1);
    for(const [x,y] of [[-18,-1],[-9,3]])ellipse(x,y,1.35,1,'#1d2c34','#a8b8b9',.7);
    // Stable variants: exposed electronics, torn tubing or a broken strut.
    if(seed%3===0||d.big){
      poly([[0,-6],[15,-15],[25,-8],[24,4],[9,10],[0,5]],'#20333c',equipmentInk);
      poly([[0,-6],[15,-15],[25,-8],[10,2]],'#436d65','#182b32',1);
      for(let i=0;i<3;i++){
        const x=4+i*5,y=-6-i*2;
        line(x,y,x+4,y+2,'#c8aa64',1);eqRect(x+1,y-1,3.1,3.1,.6,'#263b46',null);
      }
      line(10,2,24,-6,'#8f9e96',1);
    }else if(seed%3===1){
      eqCable([[3,5],[13,5],[20,-3],[15,-12]],'#a87b4c',4);
      eqCable([[5,6],[19,1],[25,-8]],'#778e9b',3);
      ellipse(15,-12,3.6,2.5,'#1b2831','#8fa6a9',1);
      ellipse(25,-8,3,2.1,'#273742','#a1aaa7',.8);
    }else{
      poly([[2,7],[12,-16],[24,-11],[22,4],[10,10]],'#435762',equipmentInk);
      poly([[12,-16],[17,-20],[28,-14],[24,-11]],'#91a1a3',equipmentInk);
      line(12,-14,7,4,'#c99261',2.5);line(17,-11,14,6,'#263e47',1.5);
    }
    if(d.big){
      poly([[-17,-5],[-18,-25],[-8,-29],[5,-19],[1,-8]],'#71818a',equipmentInk,1.1);
      poly([[-18,-25],[-8,-29],[5,-19],[-6,-18]],'#a1b0b0',equipmentInk);
      line(-15,-20,-7,-16,'#d5a16b',2.4);eqDamage(-11,-17,9,9);
    }
    eqCable([[-6,-5],[-2,-12],[7,-11],[11,-5]],'#c68b55',1.8);
    eqCable([[-6,-3],[-1,-9],[8,-6]],'#638c98',1.4);
    poly([[-19,10],[-14,8],[-10,10],[-14,13]],'#8a9699',equipmentInk,.7);
    const pulse=.5+.5*Math.sin(t*.004+d.x*3+d.y);
    glow('#ffc875',7+pulse*4,()=>ellipse(15,-10,1.15+pulse*.65,1.1,'#ffe5aa'));
    ctx.restore();
  }

  function drawReactor(state,t){
    const on=isRestored(state,'reactor'),p=project(9,9),pulse=.5+.5*Math.sin(t*.003);
    const lvl=on?level(state,'reactor'):0,tier=machineVisualTier(lvl);
    if(!artVisible(p,115))return;
    ctx.save();ctx.translate(p.x,p.y);
    const c=eqBase(51,9,on),ink=equipmentInk;
    const top=-reactorArtHeight(tier)+7,bottom=-9,span=bottom-top;
    const coreW=10+tier*1.4;
    const hue=['#65f6de','#78eadf','#8ce4ff','#b8fff4'][tier];
    const bright=['#c3fff0','#d5fff2','#d9faff','#f2ffff'][tier];
    // Back-mounted circulation pipes and independent expansion modules.
    if(tier>=1){
      for(const side of [-1,1]){
        eqCable([[side*18,bottom],[side*23,bottom-7],[side*23,top+9],[side*16,top+5]],'#182a37',5.5);
        eqCable([[side*18,bottom],[side*23,bottom-7],[side*23,top+9],[side*16,top+5]],'#8099a4',3);
        line(side*23,top+13,side*23,bottom-12,c.accent,1.1);
      }
    }
    ellipse(0,-4,24,11,'#1c303c',c.edge,1);
    // Pressure vessel, glass membrane and layered plasma column.
    eqRect(-coreW-4,top,2*coreW+8,span+4,5,'#162c3a',ink,1.35);
    const core=eqMetal(-coreW,top+3,2*coreW,span-3,on?bright:'#796367',on?'#2797ab':'#77444a',on?'#143f59':'#382b39');
    eqRect(-coreW,top+3,2*coreW,span-3,3.5,core,c.edge,1);
    ctx.save();ctx.beginPath();ctx.roundRect(-coreW+1,top+4,2*coreW-2,span-5,3);ctx.clip();
    if(on){
      // Plasma flows toward the cap. Higher tiers have multiple filaments.
      glow(hue,8+pulse*5+tier*2,()=>ellipse(0,top+span*.55,3.6+tier*.7+pulse*.6,span*.36,bright));
      for(let i=0;i<=tier;i++){
        const x=(i-tier/2)*3.6;
        ctx.beginPath();ctx.moveTo(x, bottom-2);
        ctx.bezierCurveTo(x+Math.sin(t*.005+i)*4,top+span*.7,x+Math.cos(t*.004+i)*4,top+span*.3,x,top+3);
        ctx.strokeStyle=i%2?'#a9f4f9':'#e0fff3';ctx.lineWidth=.8;ctx.stroke();
      }
      for(let i=0;i<3+tier;i++){
        const yy=top+4+((t*(.014+tier*.004)+i*span/(3+tier))%(span-6));
        line(-coreW+2,yy,coreW-2,yy,'#d5fff08c',.75);
      }
      line(-coreW+3,top+8,-coreW+3,bottom-4,'#c7fff26e',1.2);
    }
    ctx.restore();
    if(!on){eqDamage(-8,top+7,15,span-12);eqCable([[-7,-13],[-3,-8],[5,-10],[10,-5]],'#a7684b',1.2);}
    // Structural collars wrap the core: two stock rings, then progressively
    // more containment coils. Front half overlays the glass; rear half sits
    // behind the moving energy highlight.
    const rings=2+tier;
    for(let i=0;i<rings;i++){
      const yy=top+2+i*(span-2)/(rings-1);
      const r=coreW+4.8;
      ellipse(0,yy,r,5.7,'#354c59',ink,1.15);
      ellipse(0,yy-.8,r-2,3.9,on?'#23646f':'#343f49',c.edge,.75);
      if(i>0&&i<rings-1){
        ctx.beginPath();ctx.ellipse(0,yy-.8,r-1,4.5,0,0,Math.PI);
        ctx.strokeStyle='#9fb3bc';ctx.lineWidth=2.4;ctx.stroke();
        if(on){const theta=t*(.002+tier*.00055)+i*1.7;
          const ex=Math.cos(theta)*r,ey=yy+Math.sin(theta)*4.5;
          glow(hue,5,()=>ellipse(ex,ey,1.8,1.2,bright));}
      }
    }
    // Armoured uprights, fitted coolant manifolds and serial markings.
    for(const side of [-1,1]){
      const x=side*21,cy=top+3;
      eqRect(x-3.8,cy,7.6,bottom-cy+6,2.3,eqMetal(x-4,cy,8,bottom-cy+6,c.top,c.left,c.right),ink,1);
      line(x-1.8,cy+4,x-1.8,-8,c.edge,.9);
      eqRect(x-4.6,-18,9.2,5,1,c.accent,ink,.65);
      if(tier>=2){
        eqRect(x-5.2,cy+9,10.4,12,1.8,'#273c49',c.edge,.7);
        for(let j=0;j<4;j++)line(x-3,cy+11+j*2.2,x+3,cy+11+j*2.2,'#90abb2',.65);
        glow(hue,4,()=>eqRect(x-2.8,cy+21,5.6,1.5,.6,hue,null));
      }
      eqCable([[x,-7],[x,-3],[x*.67,2]],c.accent,2);
    }
    // Tier 3 receives a segmented crown with a contained induction ring.
    ellipse(0,top-2,coreW+3,5.5,c.top,ink,1.1);
    ellipse(0,top-3,coreW*.67,3.2,on?'#294755':'#293e49',c.edge,.8);
    if(tier>=3){
      ellipse(0,top-5,coreW+5,4.8,null,'#b5d9d9',1.8);
      for(let i=0;i<4;i++){
        const ang=i*Math.PI/2+t*.0018;
        glow(hue,5,()=>ellipse(Math.cos(ang)*(coreW+5),top-5+Math.sin(ang)*4.8,2,1.35,bright));
      }
    }
    eqRect(-10,-6,20,9,1.8,'#203845',c.edge,.8);
    for(let i=0;i<4;i++)eqRect(-7.5+i*4,-3,2.5,3,.6,on&&i<=tier?hue:'#3c505d',null);
    if(!on)statusLight(0,-1,false,t);
    if(on&&lvl>0){ctx.fillStyle='#d3e8e9';ctx.font='bold 6px monospace';ctx.textAlign='center';ctx.fillText('R'+String(lvl).padStart(2,'0'),0,9);}
    ctx.restore();
  }
  function statusLight(x,y,on,t){
    const c=on?'#76ebc8':'#e97c73';
    ctx.save();ctx.globalAlpha=on?1:.65+.35*Math.sin(t*.005);
    ellipse(x,y,3.2,2.8,'#162732','#748991',.7);
    glow(c,6,()=>ellipse(x,y,1.9,1.6,c));
    ctx.restore();
  }

  // Industrial recycler: the hopper is a storage gauge, and the crusher
  // follows the real production cycle. Nothing moves while full or offline.
  function drawRecycler(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    const lvl=on?level(state,'recycler'):0,tier=machineVisualTier(lvl);
    const cap=hopperCap(state),fill=on?processingPhase(state.hopper,cap):0;
    const running=on&&state.hopper<cap,phase=running?processingPhase(state.hopperTimer,recycleInterval(state)):0;
    const h=recyclerArtHeight(tier),top=-h+5,lip=top+15;
    if(!artVisible(p,105))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(49,15,on),ink=equipmentInk;
    // Braced motor housing, with two additional drive banks at high tiers.
    eqRect(-22,-24,44,25,3,eqMetal(-22,-24,44,25,c.top,c.left,c.right),ink,1.1);
    eqVent(-19,-17,12,13,on);
    if(tier>=1){
      for(const x of [-21,21]){
        eqRect(x-3.5,top+3,7,lip-top+15,1.6,c.left,c.edge);
        line(x-1,top+6,x-1,lip+10,c.edge,.9);
      }
      eqCable([[-22,-7],[-25,-14],[-25,top+10],[-19,top+5]],c.accent,2);
    }
    if(tier>=2){
      eqRect(13,lip+1,11,15,2,c.right,c.edge);
      for(let i=0;i<4;i++)line(15,lip+4+i*2.5,22,lip+4+i*2.5,c.edge,.8);
    }
    // Trapezoidal storage hopper gets deeper, not wider than its tile.
    const left=-22,right=22,back=top-3,front=lip-3;
    poly([[left,top+2],[-8,back],[right,top+6],[8,front]],'#879ca6',ink,1);
    poly([[left,top+2],[8,front],[7,-17],[-16,-25]],c.left,ink,1);
    poly([[8,front],[right,top+6],[18,-21],[7,-17]],c.right,ink,1);
    const mouth=[[-17,top+3],[-8,back+4],[17,top+6],[8,front-4]];
    poly(mouth,'#10232f',c.edge,.8);
    // Clip visible metal to the hopper opening. The apparent pile height
    // and gauge respond to inventory, never to fabricated visual resources.
    ctx.save();ctx.beginPath();mouth.forEach((q,i)=>i?ctx.lineTo(...q):ctx.moveTo(...q));ctx.closePath();ctx.clip();
    const pieces=Math.ceil(fill*12);
    for(let i=0;i<pieces;i++){
      const x=-14+(i%6)*5.2,y=top+10-Math.floor(i/6)*3.4+(i%3-1)*1.4;
      poly([[x,y],[x+3,y-3],[x+7,y-1],[x+4,y+3]],i%3===0?'#c6a376':i%3===1?'#9eafb3':'#667f8b','#253541',.6);
      line(x+1,y-1,x+3,y-2,'#d9c9ae',.55);
    }
    ctx.restore();
    line(-21,top+2,8,front,c.edge,1.7);line(8,front,21,top+6,c.edge,1.25);
    // Compression teeth and feed roller, visible through a shielded slot.
    const cy=-17,press=running?Math.sin(Math.PI*phase)**2:0;
    eqRect(-16,cy-5,32,14,2,'#162a36',c.edge,.8);
    for(let i=0;i<5;i++)eqRect(-13+i*5.4,cy-3+press*3,3.7,5,1,c.top,ink,.65);
    for(let i=0;i<5;i++)eqRect(-13+i*5.4,cy+5-press*1.6,3.7,3,1,c.left,ink,.65);
    const rollerX=tier>=2?[-9,9]:[0];
    for(const x of rollerX){
      ctx.save();ctx.translate(x,-7);ctx.scale(1,.78);ctx.rotate(running?phase*Math.PI*2:0);
      for(let i=0;i<6;i++){ctx.rotate(Math.PI/3);eqRect(-1.4,-6.3,2.8,3.6,.7,c.edge,null);}
      ellipse(0,0,4.7,4.7,c.top,ink,.85);ellipse(0,0,1.8,1.8,c.right);ctx.restore();
    }
    // Added conveyor assembly, with synchronized feed marks and guards.
    if(tier>=1){
      eqRect(-22,-5,44,8,2,'#233944',ink);
      eqRect(-19,-4,38,4,1,'#111e2a','#6e8794',.6);
      ctx.save();ctx.beginPath();ctx.rect(-18,-4,36,4);ctx.clip();
      for(let i=0;i<8;i++){
        const x=-21+i*5+(running?phase*5:0);line(x,-4,x+2,0,c.edge,1);
      }
      ctx.restore();
      for(const x of [-20,20])ellipse(x,-2,2.4,2.1,c.top,ink,.65);
    }
    if(tier>=3){
      // Closed-loop optical sorting head; scanning follows the crusher.
      eqCable([[18,top+9],[24,top+9],[24,top-4],[7,top-4]],c.edge,2);
      eqRect(3,top-7,10,6,1.4,c.top,ink,.8);
      eqRect(5,top-3,6,1.7,.6,'#8ef4df',null);
      if(running){
        const k=Math.sin(Math.PI*phase);
        ctx.save();ctx.globalAlpha=.13+.19*k;
        poly([[6,top-1],[10,top-1],[16,top+10],[-8,top+10]],'#7aefdc');
        ctx.restore();
      }
    }
    if(running&&phase>.68&&phase<.92){
      const k=(phase-.68)/.24;
      for(let i=0;i<2+tier;i++){
        const x=(i-(1+tier)/2)*4,y=cy-2-k*(4+i%2*3);
        line(x,y,x+(i%2?2:-2),y-2,'#ffce8a',.8);
      }
    }
    // A capacity meter and per-cycle output lamps on the side panel.
    eqRect(16,top+12,6,17,1.1,'#172c37',c.edge,.65);
    if(fill>0)eqRect(17,top+13+15*(1-fill),4,15*fill,.5,fill>=1?'#e8b76a':'#7fdcca',null);
    if(on){
      const yieldNow=recycleYield(state);
      for(let i=0;i<yieldNow;i++)ellipse(-15+i*4,5,1.2,1,fill>=1?'#dbac67':'#88e5d2');
      ctx.font='bold 6px monospace';ctx.textAlign='right';ctx.fillStyle='#c8dce0';ctx.fillText('R'+String(lvl).padStart(2,'0'),22,9);
    }
    statusLight(20,-11,on,t);
    if(!on)eqDamage(-10,top+6,12,8);
    ctx.restore();
    if(on&&state.hopper>0)badge(p.x,p.y-h-11,`⬡ ${state.hopper}`,state.hopper>=cap?'#ffcf7a':'#ffe6b8');
  }

  // A printer gantry becomes a multi-tool production cell at higher tiers.
  // All tools follow the same queued part's normalized production phase.
  function drawFabricator(state,m,t){
    const on=isRestored(state,m.id),busy=on&&state.craft.queue>0,p=project(m.x,m.y);
    const lvl=on?level(state,'fab'):0,tier=machineVisualTier(lvl),h=fabricatorArtHeight(tier);
    const prog=busy?processingPhase(state.craft.progress,craftTime(state)):0;
    const roof=-h+4,bed=-15;
    if(!artVisible(p,115))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(49,13,on),ink=equipmentInk;
    // Back frame and modular material feed tubes.
    for(const x of [-18,18]){
      eqRect(x-3.2,roof,6.4,bed-roof,1.6,eqMetal(x-4,roof,8,bed-roof,c.top,c.left,c.right),ink);
      line(x-1,roof+4,x-1,bed-3,c.edge,1);
      if(tier>=1){
        eqRect(x-4.4,roof+7,8.8,11,1.3,c.right,c.edge);
        eqCable([[x,roof+18],[x,bed-5],[x*.73,bed-2]],c.accent,1.5);
      }
    }
    if(tier>=2){
      eqRect(-12,roof-3,24,7,1.5,c.right,c.edge);
      for(let i=0;i<5;i++)line(-9+i*4,roof-2,-9+i*4,roof+3,'#75959e',.8);
    }
    eqRect(-23,roof-1,46,7,2,c.top,ink,1.1);
    line(-20,roof+2,20,roof+2,c.edge,1.2);
    eqRect(-19,roof+4,38,2,.7,'#253f4e',null);
    // Heated bed and indexed clamping jaws, all inside the existing footprint.
    diamond(0,bed,38,18,'#142a36',c.edge,1.1);
    diamond(0,bed,29,12,'#344d58','#8ca5aa',.75);
    for(const x of [-1,0,1])line(x*7-5,bed-2,x*7+5,bed+3,'#1c3545',.75);
    if(tier>=1)for(const side of [-1,1]){
      poly([[side*12,bed-3],[side*16,bed-1],[side*13,bed+2],[side*9,bed]],c.top,ink,.65);
      ellipse(side*14,bed-1,1,1,'#8fe0c8');
    }
    // Part grows as the actual work timer advances. One part, even with two heads.
    if(busy){
      const w=8+14*prog,th=3+4*prog,y=bed-1-th;
      poly([[-w/2,y],[0,y-3],[w/2,y],[w/2,y+th],[0,y+th+3],[-w/2,y+th]],'#4a6674',ink,.8);
      diamond(0,y,w,6,'#b2c4c6','#385663',.8);
      if(prog>.3)line(-w*.24,y,0,y+1,'#d8ebe7',.8);
      if(prog>.7)ellipse(w*.22,y,1.5,1,'#223a47',c.edge,.6);
    }
    // Gantry carriage and articulated nozzle. Secondary head is visibly
    // separate and services the same build, rather than promising extra output.
    function arm(sx,ex,ey,accent){
      eqRect(sx-4,roof-1,8,8,1.6,accent,ink);
      const elbow=[sx*.55+ex*.45,roof+13];
      line(sx,roof+6,elbow[0],elbow[1],ink,5.5);
      line(sx,roof+6,elbow[0],elbow[1],c.edge,3);
      ellipse(elbow[0],elbow[1],3,3,accent,ink,.75);
      line(elbow[0],elbow[1],ex,ey-4,ink,4.5);
      line(elbow[0],elbow[1],ex,ey-4,c.top,2.7);
      eqRect(ex-3,ey-7,6,7,1,c.right,c.edge);
      eqRect(ex-1.2,ey-1,2.4,3,.6,accent,ink,.55);
    }
    const scan=Math.sin(prog*Math.PI*4),travel=busy?scan*7:0;
    const toolY=busy?bed-6-4*prog:bed-14;
    if(tier>=2){
      const ex=busy?6+scan*2:13;
      arm(13,ex,toolY-1,'#8faeba');
      if(busy)glow('#9ed4f6',5,()=>line(ex,toolY+1,ex,bed-3,'#b6eaff',1.15));
    }
    const ex=tier>=2?(busy?-5+travel*.35:-12):(busy?travel:3);
    arm(tier>=2?-13:ex*1.1,ex,toolY,c.accent);
    if(busy){
      glow('#8de9ff',8+tier*2,()=>{line(ex,toolY+1,ex,bed-3,'#c8ffff',1.6);ellipse(ex,bed-3,2.2,1.4,'#e4ffff');});
      for(let i=0;i<3+tier;i++){
        const k=(prog*7+i*.31)%1,d=(i%2?1:-1);
        line(ex+d*k*5,bed-3-k*6,ex+d*k*8,bed-5-k*8,'#ffd39a',.8);
      }
    }
    if(tier>=3){
      // Top rail has a separate inspection scanner, active only on a job.
      const q=busy?-12+24*prog:0;
      eqRect(q-3,roof-5,6,5,1.2,'#779ca8',ink);
      if(busy)glow('#92f1d9',4,()=>ellipse(q,roof-5,1.6,1.1,'#b8ffec'));
      for(const x of [-20,20])eqRect(x-2,roof-5,4,4,.7,'#c3ad77',ink);
    }
    if(!on){eqDamage(-11,-14,15,9);eqCable([[-14,-19],[-9,-13],[-4,-16]],'#956c49',1.5);}
    eqScreen(-20,-11,12,9,on,t);statusLight(17,-9,on,t);
    if(on){ctx.font='bold 6px monospace';ctx.textAlign='right';ctx.fillStyle='#c8dce0';ctx.fillText('F'+String(lvl).padStart(2,'0'),21,9);}
    ctx.restore();
    if(busy){
      const y=p.y-h-13;
      ctx.save();ctx.beginPath();ctx.arc(p.x,y,9,0,Math.PI*2);ctx.strokeStyle='#0b1824';ctx.lineWidth=4;ctx.stroke();
      ctx.beginPath();ctx.arc(p.x,y,9,-Math.PI/2,-Math.PI/2+prog*Math.PI*2);ctx.strokeStyle='#8ff5e1';ctx.lineWidth=3;ctx.stroke();
      ctx.font='bold 9px system-ui';ctx.textAlign='center';ctx.fillStyle='#dffcf6';ctx.fillText(String(state.craft.queue),p.x,y+3);ctx.restore();
    }
  }

  function drawLocker(state,m,t){
    const open=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,80))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(29,39,open);
    eqRect(-12,-40,23,36,2,'#152630',c.edge,1.1);
    if(open){
      for(const y of [-29,-17,-6])line(-10,y,9,y,'#647a84',1.3);
      eqRect(-5,-17,9,6,1,'#b5a080','#51493c',.8);
      poly([[-12,-40],[-24,-44],[-24,-8],[-12,-4]],c.left,c.edge,1);line(-21,-40,-21,-13,c.accent,1.7);
    }else{
      eqRect(-12,-40,23,35,2,eqMetal(-12,-40,23,35,'#9a9fa3','#6c818b','#40525d'),c.edge,1);
      eqVent(-8,-35,14,9,false);eqRect(3,-23,4,12,1,'#243642',c.edge);
      line(5,-21,5,-13,'#cbd3ce',1.3);line(-10,-10,0,-10,c.accent,2);
      statusLight(-6,-20,false,t);eqDamage(-8,-17,8,7);
    }ctx.restore();
  }
  function drawSolarConsole(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,80))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(35,14,on);
    eqRect(-11,-31,22,17,3,c.left,c.edge);
    poly([[-16,-26],[-12,-40],[11,-40],[17,-26]],c.top,equipmentInk,1.1);
    poly([[-11,-29],[-8,-37],[8,-37],[12,-29]],on?'#214b59':'#25313d',equipmentInk);
    if(on){
      for(let i=0;i<3;i++)line(-8,-35+i*2.3,7,-35+i*2.3,'#7acdc9',.85);
      line(-6,-31,0,-34,'#d6f8e6',1.2);line(0,-34,6,-30,'#d6f8e6',1.2);
    }else eqDamage(-6,-36,12,7);
    for(let i=0;i<3;i++)ellipse(-6+i*6,-23,1.6,1.4,i===0?c.light:c.accent,equipmentInk,.6);
    eqVent(-10,-12,16,7,on);statusLight(12,-10,on,t);ctx.restore();
  }
  // Exterior arrays derive their roots from the actual room hulls. Each
  // array is drawn just after its mounting wall, not as a floating prop.
  const solarWings = ['comms','solar'].map(id=>{
    const room=ROOMS.find(r=>r.id===id);
    return {wallX:room.x+room.w,y:room.y+Math.floor(room.h/2),id};
  });
  const solarDeployment = Object.create(null);
  function drawSolarWing(state,t,wing,dt){
    const on=isRestored(state,'solar');
    const target=on?1:0, previous=solarDeployment[wing.id]??target;
    const deployment=solarDeployment[wing.id]=previous+(target-previous)*Math.min(1,Math.max(0,dt)*2.4);
    const root=wing.wallX+.5,y=wing.y;
    const center=project(root+1.75,y);
    if(!artVisible(center,180))return;
    const p=(x,v,z=0)=>{const q=project(root+x,y+v);return [q.x,q.y-z];};
    const face=(x0,v0,x1,v1,z,fill,stroke,lw=1)=>
      poly([p(x0,v0,z),p(x1,v0,z),p(x1,v1,z),p(x0,v1,z)],fill,stroke,lw);
    const beam=(a,b,fill,w=1)=>line(a[0],a[1],b[0],b[1],fill,w);
    const steel='#536d7a',edge='#a8bac0',ink='#142331',amber='#d19a59';
    // A steel saddle overlaps the base of the outboard wall face.
    face(-.23,-.37,.20,.37,7,'#657c88',ink,1);
    poly([p(.20,-.37,7),p(.20,.37,7),p(.20,.37,0),p(.20,-.37,0)],'#3d515f',ink,1);
    beam(p(-.21,-.35,7.4),p(.17,-.35,7.4),edge,.9);
    for(const v of [-.26,.26]){
      const q=p(.10,v,7.6);ellipse(q[0],q[1],1.6,1.05,'#273b48',edge,.7);
      const r=p(.21,v,3);ellipse(r[0],r[1],1.5,1.6,'#202f3b',edge,.65);
    }
    // Cantilever box truss: upper/lower rails, triangulated braces and
    // visible power cable. Runs continuously from the saddle to the hinge.
    const start=.13,end=1.21;
    for(const v of [-.15,.15]){
      beam(p(start,v,2),p(end,v,5),ink,4);
      beam(p(start,v,2),p(end,v,5),steel,2);
      beam(p(start,v,7),p(end,v,11),ink,4);
      beam(p(start,v,7),p(end,v,11),edge,1.8);
      for(let i=0;i<3;i++){
        const a=start+(end-start)*i/3,b=start+(end-start)*(i+1)/3;
        const lo=x=>2+3*(x-start)/(end-start),hi=x=>7+4*(x-start)/(end-start);
        beam(p(a,v,lo(a)),p(b,v,hi(b)),steel,2);
        beam(p(a,v,hi(a)),p(a,v,lo(a)),edge,1.1);
      }
    }
    beam(p(start,-.16,7),p(start,.16,7),edge,2);
    beam(p(end,-.16,11),p(end,.16,11),edge,2);
    beam(p(.14,.04,5),p(.63,.04,7),ink,3.4);
    beam(p(.63,.04,7),p(end,.04,9),ink,3.4);
    beam(p(.14,.04,5),p(.63,.04,7),amber,1.6);
    beam(p(.63,.04,7),p(end,.04,9),amber,1.6);
    // Rotary collar and load-bearing crossbar. The leaves are hinged to
    // the central spine, so even folded/damaged arrays stay attached.
    const hinge=p(1.26,0,9);
    ellipse(hinge[0],hinge[1],8,5,'#263c4b',ink,1.3);
    ellipse(hinge[0],hinge[1]-1.5,6.5,3.5,'#91a5ad',ink,.9);
    ellipse(hinge[0],hinge[1]-1.5,2.7,1.7,on?'#8cf1db':'#ca8961',ink,.7);
    face(1.20,-.13,3.18,.13,10,'#748c98',ink,1.1);
    beam(p(1.24,-.08,11),p(3.13,-.08,11),edge,1);
    // Deployed rectangular photovoltaic leaves, or partly folded panels
    // with the SAME physical root. Local plane is raised as it folds.
    const extent=.96+.69*smooth01(deployment);
    const rise=13*(1-smooth01(deployment));
    const panelPoint=(x,v,z=0)=>p(x,v,10+rise*Math.max(0,Math.abs(v)-.13)/extent+z);
    const panel=(x0,v0,x1,v1,fill,stroke,lw=.7,z=0)=>poly(
      [panelPoint(x0,v0,z),panelPoint(x1,v0,z),panelPoint(x1,v1,z),panelPoint(x0,v1,z)],fill,stroke,lw);
    for(const dir of [-1,1]){
      for(let segment=0;segment<2;segment++){
        const x0=1.27+segment*.95,x1=x0+.91;
        const v0=dir*.15,v1=dir*(extent+.15);
        const lo=Math.min(v0,v1),hi=Math.max(v0,v1);
        // Thick perimeter extrusion and individual replaceable modules.
        poly([panelPoint(x1,lo),panelPoint(x1,hi),panelPoint(x1,hi,-3),panelPoint(x1,lo,-3)],'#233746',ink,.9);
        panel(x0,lo,x1,hi,'#526e80',ink,1.1);
        panel(x0+.055,lo+.055,x1-.055,hi-.055,'#152b43','#a3b5bc',.65,.35);
        const nx=4,ny=5,dx=(x1-x0-.16)/nx,dy=(hi-lo-.16)/ny;
        for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
          const xx=x0+.08+i*dx,vv=lo+.08+j*dy;
          const damaged=!on&&segment===1&&i===3&&j===2&&dir===1;
          const sweep=on?Math.max(0,1-Math.abs(i+j*.56-(t*.0015%10))*0.55):0;
          const base=damaged?'#28313e':on?mix('#1c355b','#5288b3',.10+sweep*.48):'#273c55';
          panel(xx,vv,xx+dx-.018,vv+dy-.021,base,'#101e32',.45,.7);
          if(!damaged)beam(panelPoint(xx+.025,vv+dy*.46,.9),panelPoint(xx+dx-.037,vv+dy*.46,.9),on?'#8baabb88':'#637d8e55',.45);
          else{
            beam(panelPoint(xx+.02,vv+.02,1),panelPoint(xx+dx*.6,vv+dy*.5,1),'#ad9485',.8);
            beam(panelPoint(xx+dx*.6,vv+dy*.5,1),panelPoint(xx+dx*.4,vv+dy-.02,1),'#ad9485',.8);
          }
        }
        beam(panelPoint(x0+.05,lo+.03,.9),panelPoint(x1-.05,lo+.03,.9),edge,.8);
        beam(panelPoint(x0+.05,hi-.03,.9),panelPoint(x1-.05,hi-.03,.9),'#243b50',1);
        for(const xx of [x0+.06,x1-.06]){
          const q=panelPoint(xx,dir*.18,1);ellipse(q[0],q[1],1.6,1.1,amber,ink,.65);
        }
      }
    }
    // A service spine stays visible between the leaves and ends in a cap.
    face(1.24,-.105,3.20,.105,12,'#8ea4af',ink,.8);
    beam(p(1.31,0,12.8),p(3.12,0,12.8),amber,1.3);
    const cap=p(3.18,0,12.7);
    ellipse(cap[0],cap[1],3.8,2.4,'#344b5b',edge,.8);
    ellipse(cap[0],cap[1],1.5,1.1,on?'#9bf3e0':'#bc785e');
  }

  function drawComms(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);if(!artVisible(p,110))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(37,12,on);
    eqRect(-5,-36,10,25,2,c.left,c.edge);line(-2,-34,-2,-15,c.edge,1);
    eqCable([[5,-29],[12,-22],[11,-12]],c.accent,1.5);
    const turn=on?Math.sin(t*.00065):.65;
    ctx.save();ctx.translate(0,-41);ctx.rotate(-.48+turn*.18);
    const w=22*(.80+.20*Math.abs(Math.cos(turn)));
    ellipse(0,3,w,12,'#384d5a',equipmentInk,1.5);
    ellipse(0,0,w,11.8,eqMetal(-w,-10,w*2,22,on?'#e1e7db':'#879496',on?'#9fb4bb':'#647780','#465d6b'),equipmentInk,1.1);
    ellipse(0,0,w-4,8.2,'#405a68',c.edge,.8);
    for(const x of [-1,1])line(x*(w-4),1,x*5,-3,c.top,1.2);
    line(0,3,0,-15,'#263e48',3);line(0,3,0,-15,c.edge,1.4);
    ellipse(0,-15,3.4,2.6,c.accent,equipmentInk,.8);
    if(on)glow('#83f3dc',8,()=>ellipse(0,-16,1.5,1.5,'#b9fff0'));else eqDamage(4,-5,10,6);
    ctx.restore();eqScreen(-15,-11,14,9,on,t);statusLight(13,-8,on,t);
    if(on){
      const k=(t*.0008)%1;ctx.save();ctx.globalAlpha=1-k;
      ellipse(0,-58,10+k*34,5+k*17,null,'#8ff5e1',1.2);ctx.restore();
    }ctx.restore();
  }

  // One maintenance drone chassis, shared by dormant and active units.
  function droneChassis(t,i,active,working,carry,grip=0,extension=0,tier=0){
    const ink=equipmentInk,ivory=active?'#dddccc':'#77848a',trim=active?'#e39a56':'#906949';
    const lamp=working?'#ffd17c':active?'#82f3d7':'#bb635f';
    if(!active)tier=0;
    const rotorR=8+tier*.8,rotorX=14+tier*1.3;
    // Twin ducted rotors, steel booms and the compact central chassis.
    for(const side of [-1,1]){
      line(side*5,-3,side*rotorX,-4,ink,5+tier);line(side*5,-3,side*rotorX,-4,'#788e99',2.6+tier*.5);
      ellipse(side*rotorX,-4,rotorR,5.1+tier*.4,'#304752',ink,1.1);
      ellipse(side*rotorX,-5,rotorR-1.8,3.7+tier*.35,'#152936','#9cafb0',.8);
      if(tier>=1){
        ellipse(side*rotorX,-5,rotorR-.6,4.6+tier*.35,null,'#d8d9ca',1.35);
        line(side*(rotorX-3),0,side*(rotorX+3),0,trim,1.6);
      }
      if(active){
        ctx.save();ctx.translate(side*rotorX,-5);ctx.scale(1,.55);ctx.rotate(t*(.035+tier*.008)*side+i);
        line(-rotorR+3,0,rotorR-3,0,'#b5d7df',1.4);line(0,-rotorR+3,0,rotorR-3,'#91b5c4',1.1);ctx.restore();
        ellipse(side*rotorX,-5,rotorR-2.5,3+tier*.3,'#b7dce422');
      }else{line(side*14-4,-6,side*14+4,-4,'#7d8f96',1.1);}
      ellipse(side*rotorX,-5,1.5,1.1,trim);
      if(tier>=2){eqRect(side*rotorX-4,-1,8,4,1.2,'#4c6474',ink,.7);glow(lamp,4,()=>ellipse(side*rotorX,2,2.2,1.1,lamp));}
    }
    poly([[-10,-4],[-7,-10],[7,-10],[11,-4],[10,4],[0,8],[-10,4]],eqMetal(-10,-10,21,18,'#f3e8d1',ivory,'#536c78'),ink,1.2);
    poly([[-10,0],[0,4],[10,0],[10,4],[0,8],[-10,4]],'#3c5360',ink,.8);
    poly([[-8,-5],[-4,-8],[4,-8],[8,-5],[6,-3],[-6,-3]],trim,ink,.7);
    eqRect(-7,-3,14,6,2,'#172e3b','#91a5ad',.7);
    glow(lamp,active?6:3,()=>eqRect(-4,-1.5,8,2.8,1.3,lamp,null));
    ellipse(-7,2,1.2,1.1,ivory);ellipse(7,2,1.2,1.1,ivory);
    line(5,-9,7,-14,'#9fb4b8',1.2);ellipse(7,-14,1.4,1.3,lamp,ink,.6);
    if(tier>=2)for(const side of [-1,1]){
      poly([[side*8,-8],[side*12,-4],[side*11,3],[side*8,4]],'#819aa6',ink,.75);
      eqRect(side*9-2,-3,4,3,.8,lamp,null);
    }
    if(tier>=3){
      eqRect(-4,-14,8,5,1.4,'#465e6c',ink,.7);
      glow(lamp,5,()=>eqRect(-2.5,-13,5,2,1,lamp,null));
      line(-6,-10,-9,-15,'#b3c5ca',1.3);
    }
    // Gripper fingers carry a real little metal bundle, not a floating dot.
    if(working||carry||extension>0){
      const len=5+extension*12,open=3+4*(1-grip);
      for(const side of [-1,1]){
        line(side*4,6,side*4,6+len,'#263b47',4);
        line(side*4,8,side*4,5+len,'#a2b7be',2);
        line(side*4,6+len,side*open,8+len,'#a4b9bd',2.2);
        line(side*open,8+len,side*(open-2),11+len,'#d3ded8',1.7);
      }
    }
  }
  function drawDormantDrones(t){
    for(const [i,[x,y]] of [[8.5,15.2],[11,15]].entries()){
      const p=project(x,y);if(!artVisible(p,60))continue;
      ellipse(p.x,p.y+3,20,8,'#03091399');
      ctx.save();ctx.translate(p.x,p.y-6);ctx.scale(.85,.85);
      droneChassis(t,i,false,false,0);
      ctx.restore();
    }
  }

  function badge(x, y, text, color) {
    ctx.font = 'bold 11px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = '#0a1424e6'; ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - 9, w, 18, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // Salvage engineer: layered ivory/orange EVA suit, articulated gait,
  // and tools driven by the existing work timer. No game rules here.
  function drawEngineer(eng, t, state) {
    const p=project(eng.x,eng.y), work=eng.work;
    const rig=eng.walkRig;
    const heading=rig?.heading ?? eng.heading ?? (eng.back?(eng.facing>0?-Math.PI/2:Math.PI):eng.facing>0?0:Math.PI/2);
    const forward={x:Math.cos(heading),y:Math.sin(heading)};
    const sideAxis={x:-forward.y,y:forward.x};
    const axis=v=>{const q=project(v.x,v.y),n=Math.hypot(q.x,q.y)||1;return {x:q.x/n,y:q.y/n};};
    const F=axis(forward),S=axis(sideAxis);
    const gait=rig?.weight ?? 0,phase=rig?.phase ?? 0;
    const f=F.x,back=smooth01((.20-F.y)/.40);
    const scale=1.19;
    const feet=rig?.feet ?? [-1,1].map(side=>({x:eng.x+sideAxis.x*side*.135,y:eng.y+sideAxis.y*side*.135,heading,lift:0}));
    const target=work?targetPos(work.target,state):null;
    const aim=target?project(target.x,target.y):null;
    const dir=aim?(Math.sign(aim.x-p.x)||eng.facing):(f>=0?1:-1);
    const progress=work?Math.min(1,work.t/work.dur):0;
    const activity=work?Math.min(1,progress*9,(1-progress)*10):0;
    const m=work&&MACHINES.find(m=>m.id===work.target.id);
    const tool=!work?'none':work.target.type==='node'?'pickaxe':work.target.type==='debris'||
      (m?.kind==='locker'&&!isRestored(state,m.id))?'wrench':
      work.target.type==='door'||(m&&(!isRestored(state,m.id)||['pad','dock','fabricator','lab'].includes(m.kind)))?'torch':'hand';
    const mining=tool==='pickaxe';
    const strikePhase=mining?(Math.min(.999999,progress)*2)%1:0;
    const windup=mining?(strikePhase<.48?smooth01(strikePhase/.48):1-smooth01((strikePhase-.48)/.19)):0;
    // A subtle rise through mid-stance and weight shift over the planted
    // foot. Only the pelvis and upper body bob, never the contact points.
    const bob=(1-Math.cos(phase*2))*.72*gait+Math.sin(t*.0023)*.32*(1-gait);
    const weightShift=Math.sin(phase)*.72*gait;
    const bodyX=F.x*1.35*gait+S.x*weightShift;
    const bodyY=-3.2-bob+F.y*.65*gait+S.y*weightShift*.55;
    const ink='#172332', ivory='#ece7d7', shadow='#a3b1b5', orange='#e58e42', dark='#314959';
    function rr(x,y,w,h,r,fill,stroke=ink,lw=1) {
      ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();
      if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lw;ctx.stroke();}
    }
    function grad(x,y,w,h,colors){
      const g=ctx.createLinearGradient(x,y,x+w,y+h);
      colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));return g;
    }
    function limb(ax,ay,bx,by,cx,cy,w,color){
      ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
      ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.lineTo(cx,cy);
      ctx.strokeStyle=ink;ctx.lineWidth=w+2.2;ctx.stroke();
      ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();ctx.lineCap='butt';
    }
    ctx.save();ctx.translate(p.x,p.y);
    ellipse(0,3,16,6.6,'#02080fa0');
    ellipse(0,3,19,8,null,'#78d9d565',.9);
    // Draw a contact shadow at each world-space boot, independent of lift.
    for(const foot of feet){
      const q=project(foot.x,foot.y);
      ellipse(q.x-p.x,q.y-p.y+1,5.6,2.5,foot.lift>2?'#02080f50':'#02080fa8');
    }
    ctx.scale(scale,scale);
    // Project the actual planted/swinging feet from the map. They do not
    // inherit the upper-body translation, rotation or breathing animation.
    const legs=feet.map((foot,i)=>{
      const q=project(foot.x,foot.y),side=i===0?-1:1;
      const x=(q.x-p.x)/scale,y=(q.y-p.y-foot.lift)/scale;
      const footF=axis({x:Math.cos(foot.heading),y:Math.sin(foot.heading)});
      const footS=axis({x:-Math.sin(foot.heading),y:Math.cos(foot.heading)});
      const hx=bodyX+S.x*side*5.1,hy=-16+bodyY+S.y*side*2.8;
      // Solve the two-segment knee in screen space. The knee always bends
      // forward along the heading; stretch is capped by the natural stride.
      const dx=x-hx,dy=y-2-hy,dist=Math.max(.001,Math.hypot(dx,dy));
      const perpendicular={x:-dy/dist,y:dx/dist};
      const sign=perpendicular.x*F.x+perpendicular.y*F.y>=0?1:-1;
      const bend=Math.min(2.3+3.4*smooth01(foot.lift/5.4),Math.sqrt(Math.max(0,12.8*12.8-dist*dist*.25)));
      const kx=hx+dx*.5+perpendicular.x*bend*sign,ky=hy+dy*.5+perpendicular.y*bend*sign;
      return {side,x,y,hx,hy,kx,ky,F:footF,S:footS,groundY:(q.y-p.y)/scale,foot};
    }).sort((a,b)=>a.groundY-b.groundY);
    for(const l of legs){
      const near=l.side*S.y>=0,c=near?ivory:shadow;
      limb(l.hx,l.hy,l.kx,l.ky,l.x,l.y-2,6.4,c);
      // Suit knee cap and shin seam track the articulated joint.
      ellipse(l.kx,l.ky,3.1,2.45,orange,ink,.85);
      line(l.kx*.28+l.x*.72,l.ky*.28+(l.y-2)*.72,l.x,l.y-2,'#758c94',1.1);
      const footPoint=(along,side,z=0)=>[l.x+l.F.x*along+l.S.x*side,l.y+l.F.y*along+l.S.y*side-z];
      // Directional magnetic boot: rear heel, long toe and grounded sole.
      const shoe=[footPoint(-3.3,-3.2),footPoint(5.5,-2.8),footPoint(6.3,.9),footPoint(3.9,3.2),footPoint(-3.3,3.1)];
      poly(shoe,'#233947',ink,1.1);
      const upper=[footPoint(-2.8,-2.7,2.2),footPoint(4.5,-2.2,2.2),footPoint(5.2,1,2.2),footPoint(3.1,2.6,2.2),footPoint(-2.9,2.6,2.2)];
      poly(upper,near?'#526b77':'#405665',ink,.65);
      const u=footPoint(4.2,-1.8,2.5),v=footPoint(4.2,1.8,2.5);
      line(u[0],u[1],v[0],v[1],'#a3b4b9',.8);
    }
    // Upper body is a separate rig, with counter-swinging shoulders/arms.
    // Rotating the torso does not rotate the feet around the character root.
    ctx.translate(bodyX,bodyY);
    if(work)ctx.rotate(mining?dir*(.05-.12*windup)*activity:dir*activity*.06);
    const nearSide=S.y>=0?1:-1;
    function drawWalkArm(side,near){
      const boot=feet[side===-1?0:1];
      const along=(boot.x-eng.x)*forward.x+(boot.y-eng.y)*forward.y;
      const swing=Math.max(-7.2,Math.min(7.2,-along*14))*gait;
      const sx=S.x*side*9.6,sy=-30+S.y*side*3.6;
      const ex=sx+F.x*swing*.57,ey=sy+8+F.y*swing*.40;
      const hx=sx+F.x*swing,hy=sy+15+F.y*swing*.80-Math.abs(swing)*.10;
      limb(sx,sy,ex,ey,hx,hy,near?5.9:5.2,near?ivory:shadow);
      ellipse(sx,sy,3.1,2.25,orange,ink,.65);
      ellipse(hx,hy,3.1,3.25,dark,ink,.9);
    }
    if(!work)drawWalkArm(-nearSide,false);
    else if(!mining){
      const far=-dir;
      limb(far*8,-30,far*12,-24,far*11,-16,5.4,shadow);
      ellipse(far*11,-16,3,3,dark,ink);
    }
    // Layered backpack, safety-orange canisters, harness and chest armor.
    rr(-12-f*2,-36,24,23,5,'#536d7b');
    rr(-14-f*2,-31,5,14,2,orange);
    rr(9-f*2,-31,5,14,2,'#b56537');
    rr(-10,-35,20,22,6,grad(-10,-35,20,22,['#fff4df',ivory,'#aab9b7']));
    rr(-10,-17,20,4,1.4,dark);
    rr(-2.5,-17,5,4,1,'#c4a26b');
    ctx.save();ctx.globalAlpha=1-back;
    rr(-5+3.7*f,-31,10,8,2,'#223d4b');
    line(-3+3.7*f,-28,3+3.7*f,-28,'#84ebd9',1.2);
    ellipse(-2+3.7*f,-25.5,1.2,1.2,'#ffc377');
    rr(-10,-32,4,5,1,orange,null);rr(6,-32,4,5,1,orange,null);
    ctx.restore();
    ctx.save();ctx.globalAlpha=back;
    ctx.translate(-2.5*f,0);
    rr(-10,-35,20,21,4,'#506b78');
    for(const x of [-5,5]){
      rr(x-3.5,-33,7,16,3,grad(x-3.5,-33,7,16,['#f8bd75','#d5803e','#88482e']));
      line(x-2,-22,x+2,-22,'#51443b',1.4);
    }
    rr(-2.5,-31,5,7,1,'#183440');
    ellipse(0,-27,1.4,1.4,'#94f5df');
    ctx.restore();
    // Reflective smoked-teal helmet, orange rim and antenna.
    const helmet=ctx.createRadialGradient(-5,-50,1,0,-43,15);
    helmet.addColorStop(0,'#fff7e4');helmet.addColorStop(.57,'#e5dfcb');helmet.addColorStop(1,'#899da8');
    ellipse(0,-43,13.2,12.5,helmet,ink,1.5);
    rr(-9,-34.6,18,3.8,1.7,'#445d6c');
    ctx.save();ctx.globalAlpha=1-back;
    const vx=f*5.1,visorW=9.8-Math.abs(f)*1.8;
    ellipse(vx,-43.8,visorW,7.6,grad(vx-9,-50,18,13,['#87e7ec','#29798b','#122d44']),'#b77c41',1.5);
    line(vx-5.7,-46.6,vx-1.2,-48.8,'#e3ffffcc',1.7);
    line(vx+1,-38.8,vx+6,-40.5,'#ecae68',.9);
    ctx.restore();
    ctx.save();ctx.globalAlpha=back;
    const rear=-3.4*f;
    line(-9,-45,9,-45,orange,2.5);rr(rear-4,-48,8,5,1.2,'#596f7a');
    ctx.restore();
    rr(-13,-45,3,6,1,orange);rr(10,-45,3,6,1,orange);
    line(-8,-53,-10,-60,'#a3b5bf',1.2);
    ellipse(-10,-60,1.8,1.8,'#a4f9df',ink,.8);
    // The near hand reaches toward the target. Wrench swings and torch flame
    // are tied to normalized work progress and stop on cancellation.
    if(!work){drawWalkArm(nearSide,true);ctx.restore();return;}
    const motion=Math.sin(progress*Math.PI*5)*activity;
    const handX=mining?dir*(13+5*(1-windup)):dir*(11+6*activity);
    const aimY=aim?Math.sign(aim.y-p.y):1;
    const handY=mining?-17-20*windup+aimY*3*(1-windup):-20+aimY*3*activity+(tool==='wrench'?-5*motion:motion*1.7);
    limb(dir*9,-30,dir*(work?12:11),mining?-25-windup*8:-24,handX,handY,6,ivory);
    if(mining){
      // Second glove grips the handle below the leading hand.
      const gx=handX-dir*5,gy=handY+5;
      limb(-dir*6,-28,dir*3,-18,gx,gy,5.3,shadow);ellipse(gx,gy,3,3,dark,ink,.9);
    }
    rr(dir*9-3,-30,6,4.2,1.2,orange);
    ellipse(handX,handY,3.5,3.5,dark,ink,1.1);
    if(work&&tool!=='hand'){
      ctx.save();ctx.translate(handX,handY);
      ctx.rotate(mining?dir*(.46-1.92*windup):tool==='wrench'?(-.58+motion*.65)*dir:aimY*.2*dir);
      ctx.scale(dir,1);
      if(mining){
        // Long insulated shaft and curved steel pick head, distinct from wrench.
        line(-9,0,24,0,ink,4.2);line(-9,0,24,0,'#b98753',2.6);
        line(-8,0,2,0,'#354754',3.5);
        poly([[20,-3],[25,-11],[30,-12],[28,-7],[26,-1],[29,8],[26,12],[23,5],[20,2]],'#c6d7df',ink,.9);
        line(24,-9,27,-10,'#eef8f8',1.1);line(24,3,27,8,'#8297a4',.9);
        rr(19,-3,5,6,1,'#df9656',ink,.8);
      }else if(tool==='wrench'){
        line(0,0,11,0,ink,4.7);line(0,0,11,0,'#d6e3e7',2.8);
        poly([[9,-2],[11,-5],[15,-5],[15,-2],[12,-2],[12,2],[15,2],[15,5],[11,5],[9,2]],'#c4d6dd',ink,.8);
        ellipse(1,0,1.8,1.8,dark);
        if(Math.sin(progress*Math.PI*5)>.82&&activity>.35){
          line(15,-2,20,-5,'#ffd38c',1.4);line(15,1,21,2,'#f4a95b',1.1);line(14,3,17,7,'#fff2c3',1);
        }
      }else{
        rr(-1,-3.5,9,7,2,'#e5a25b');rr(7,-2.3,5,4.6,1,'#8da7b3');
        line(2,2,1,5,dark,3);
        if(activity>.12){
          const flicker=.8+.2*Math.sin(t*.065);
          glow('#62dff5',9,()=>{
            poly([[11,-2],[19+3*flicker,0],[11,2]],'#58cde8');
            poly([[11,-1],[17+2*flicker,0],[11,1]],'#efffff');
          });
          for(let i=0;i<6;i++){
            const age=(work.t*3.9+i*.173)%1;
            const x=18+age*(4+i*1.2),y=(i-2.5)*age*3.2+age*age*4;
            ctx.globalAlpha=(1-age)*activity;
            line(x,y,x+2.5,y+(i-2.5)*.6,i%2?'#ffe3a5':'#8cecff',1.1);
          }
          ctx.globalAlpha=1;
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawDock(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,105))return;
    const capacity=on?maxDrones(state):3,thrusters=on?level(state,'drones'):0,tier=machineVisualTier(thrusters);
    const berths=dockBerthLayout(capacity);
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(53,8,on),ink=equipmentInk;
    // Rear expansion rail and bolted risers are installed only when purchased.
    if(capacity>3){
      eqRect(-25,-33,50,19,3,'#314853',ink,1);
      line(-24,-33,24,-33,c.edge,1.5);
      for(const x of [-24,24]){eqRect(x-2,-32,4,28,1.4,c.left,ink);line(x,-29,x,-8,c.edge,.75);}
      eqCable([[-22,-30],[-22,-18],[22,-18],[22,-30]],c.accent,1.8);
      for(let i=0;i<3;i++){
        const x=-16+i*16;
        if(i>=capacity-3){eqRect(x-6,-30,12,9,1.3,'#243746','#526977',.6);line(x-4,-26,x+4,-26,'#6d818a',.8);}
      }
    }
    // Visible sockets: each represents a real capacity slot, not a drone
    // physically present. Lit indicates commissioned, not current charging.
    for(const berth of [...berths].sort((a,b)=>a.y-b.y)){
      const {x,y,index}=berth,filled=on&&index<state.droneCount;
      ellipse(x,y+1,7.6,4.7,'#192b38',ink,1);
      ellipse(x,y,7.1,4.0,eqMetal(x-7,y-4,14,8,c.top,c.left,c.right),c.edge,.8);
      ellipse(x,y-.4,4.5,2.6,filled?'#285b60':'#182c39',filled?'#7ee4d4':'#748a95',.8);
      line(x-5.5,y-1,x-7,y-5,c.top,2);line(x+5.5,y-1,x+7,y-5,c.top,2);
      for(const u of [-2,2])ellipse(x+u,y+1,1,1,filled?'#b1f9df':on?'#d6a064':'#665d56');
      const lamp=filled?'#85f4d8':on?'#d6a064':'#b26f68';
      if(filled)glow(lamp,4,()=>ellipse(x,y+4.4,1.6,1.1,lamp));
      else ellipse(x,y+4.4,1.6,1.1,lamp);
      if(tier>=1){line(x-5,y-5,x-3,y-7,c.edge,1.1);line(x+5,y-5,x+3,y-7,c.edge,1.1);}
    }
    // Controller rises above the cradles rather than hiding them.
    const consoleY=capacity>3?-48:-33;
    eqRect(-23,consoleY,17,13,2,c.left,c.edge);eqScreen(-21,consoleY+2,13,8,on,t);
    eqCable([[-15,consoleY+13],[-15,consoleY+18],[-24,-8]],c.accent,1.6);
    if(tier>=1){
      for(const x of [10,20]){eqRect(x-3,consoleY+3,6,12,1.5,c.top,ink);eqRect(x-1.5,consoleY+5,3,7,1,on?'#78d9c9':'#4a606a',null);}
    }
    if(tier>=2){
      eqRect(-5,consoleY+1,11,14,1.5,'#304957',c.edge);
      for(let i=0;i<3;i++)line(-3,consoleY+4+i*3,4,consoleY+4+i*3,'#7cb9bd',.8);
    }
    if(tier>=3){
      const k=(t*.0016)%1;
      line(-4,consoleY-1,23,consoleY-1,'#263e4b',3);
      glow('#a6f9f0',6,()=>ellipse(-3+25*k,consoleY-1,2,1.4,'#cafff5'));
    }
    statusLight(23,-5,on,t);
    if(!on)eqDamage(9,-10,12,8);
    else{
      ctx.font='bold 7px monospace';ctx.textAlign='center';ctx.fillStyle='#bde9e4';
      ctx.fillText('D '+state.droneCount+'/'+capacity,0,12);
    }
    ctx.restore();
  }

  /** Hovering salvage unit: visuals follow the existing work and cargo state. */
  function droneCargo(x,y,scale,angle=0){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);
    poly([[-7,1],[-3,-5],[4,-6],[8,-1],[4,5],[-5,5]],'#a5adb0',equipmentInk,.9);
    poly([[-5,-2],[1,-7],[7,-3],[3,0]],'#c3a277',equipmentInk,.7);
    line(-4,2,3,4,'#506b76',1.4);line(-1,-4,4,-2,'#d7b17a',1);
    ctx.restore();
  }
  function drawDrone(d,t,i,state,dt){
    const p=project(d.x,d.y),working=d.work>0,carry=d.carry>0;
    let v=droneVisuals.get(d);
    if(!v){v={grip:0,extension:0,hover:31,lastCarry:false,lift:1,origin:null};droneVisuals.set(d,v);}
    const k=working?droneWorkProgress(state,d):0;
    const target=working&&d.job?targetPos(d.job,state):null;
    if(target)v.origin=project(target.x,target.y);
    if(carry&&!v.lastCarry)v.lift=v.origin?0:1;
    if(!carry&&!working){v.origin=null;v.lift=1;}
    v.lastCarry=carry;
    v.lift=Math.min(1,v.lift+dt*3.6);
    const descent=working?smooth01(k/.3):0;
    const desiredHover=31-12*descent;
    v.hover+=(desiredHover-v.hover)*(1-Math.exp(-dt*12));
    const desiredExtension=working?smooth01(k/.35):carry?(1-v.lift)*.7:0;
    const desiredGrip=carry?1:working?smooth01((k-.53)/.32):0;
    v.extension+=(desiredExtension-v.extension)*(1-Math.exp(-dt*18));
    v.grip+=(desiredGrip-v.grip)*(1-Math.exp(-dt*18));
    if(!artVisible(p,90))return;
    const hover=v.hover+Math.sin(t*.004+i*2)*(working?.75:2.7);
    ellipse(p.x,p.y+2,16,6,'#02091388');
    if(working&&target){
      const q=project(target.x,target.y),endY=q.y-5,topY=p.y-hover+9;
      ctx.save();ctx.globalAlpha=.12+.10*Math.sin(t*.025);
      poly([[p.x-3,topY],[p.x+3,topY],[q.x+8,endY],[q.x-8,endY]],'#66dcea');
      ctx.globalAlpha=.65;
      ellipse(q.x,endY+3,8+2*Math.sin(k*Math.PI*4),3,null,'#b5faff',.9);
      if(k>.55){const scan=(t*.006)%1;line(q.x-6,endY-5+scan*7,q.x+6,endY-5+scan*7,'#c1fff4',1);}
      ctx.restore();
    }
    ctx.save();ctx.translate(p.x,p.y-hover);
    droneChassis(t,i,true,working,carry,v.grip,v.extension,machineVisualTier(level(state,'drones')));ctx.restore();
    if(carry){
      // Only show lifted cargo after the rules award it. Interpolate from
      // the last work position into the closed gripper, then carry it home.
      const attach={x:p.x,y:p.y-hover+14+v.extension*12};
      const from=v.origin||attach,e=smooth01(v.lift);
      droneCargo(from.x+(attach.x-from.x)*e,from.y-4+(attach.y-from.y+4)*e,.80,Math.sin(t*.003+i)*.08);
      if(v.lift>=1)v.origin=null;
    }
  }

  function drawBeacon(pos, t) {
    if (!pos) return;
    const p = project(pos.x, pos.y);
    const bob = Math.sin(t * 0.006) * 4;
    const y = p.y - 70 + bob;
    glow('#ffc861', 14, () => poly([[p.x - 9, y - 8], [p.x + 9, y - 8], [p.x, y + 4]], '#ffcf6e', '#5a3a0a', 1));
    ctx.globalAlpha = 0.35 + 0.25 * Math.sin(t * 0.006);
    ellipse(p.x, p.y + 2, 26, 12, null, '#ffcf6e', 2);
    ctx.globalAlpha = 1;
  }

  function drawRoute(eng, t) {
    if (!eng.path.length) return;
    for (let i = 0; i < eng.path.length; i++) {
      const tile = eng.path[i];
      const p = project(tile.x, tile.y);
      const last = i === eng.path.length - 1;
      ctx.globalAlpha = last ? 0.9 : 0.35 + 0.2 * Math.sin(t * 0.01 - i);
      if (last) ellipse(p.x, p.y, 13, 6.5, null, '#86ffe6', 1.5);
      else ellipse(p.x, p.y, 2.5, 1.4, '#86ffe6');
    }
    ctx.globalAlpha = 1;
  }

  function drawSelection(target, t, state) {
    const pos = targetPos(target, state);
    if (!pos) return;
    const p = project(pos.x, pos.y);
    const s = 1 + 0.05 * Math.sin(t * 0.008);
    diamond(p.x, p.y, TW * 0.95 * s, TH * 0.95 * s, null, '#9ff7e7', 1.8);
  }

  // ---------- effects ----------
  function boundedPush(list,item,limit){
    if(list.length>=limit)list.splice(0,list.length-limit+1);
    list.push(item);
  }
  function spark(x,y,color='#ffd58a',kind='spark'){
    const quiet=quietAtmosphere,life=kind==='weld'?.26+Math.random()*.18:.42+Math.random()*.27;
    const speed=quiet?.28:1;
    boundedPush(particles,{x,y,vx:(Math.random()-.5)*100*speed,vy:(-22-Math.random()*78)*speed,
      life,max:life,color,kind,angle:Math.random()*Math.PI*2,spin:(Math.random()-.5)*10*speed,size:1.5+Math.random()*2.5},FX_LIMITS.particles);
  }
  function burst(pos,color='#ffd58a',n=14,kind='spark'){
    if(!pos)return;const p=project(pos.x,pos.y);
    for(let i=0;i<(quietAtmosphere?Math.ceil(n*.35):n);i++)spark(p.x,p.y-14,color,kind);
  }
  function floater(pos,text,color,resource=null,amount=0){
    if(!pos)return;const p=project(pos.x,pos.y);
    // Combine real, same-resource gains near the same location within a short
    // time window. Keep haul and banked crystals distinct, and never invent gains.
    const old=resource&&floaters.find(f=>f.resource===resource&&f.t<.42&&Math.hypot(f.x-p.x,f.originY-p.y)<22);
    if(old){old.amount+=amount;old.text=formatGain(resource,old.amount);old.t=Math.min(old.t,.14);return;}
    const stack=Math.min(3,floaters.filter(f=>f.t<.65&&Math.hypot(f.x-p.x,f.originY-p.y)<40).length);
    boundedPush(floaters,{x:p.x,y:p.y-42-stack*18,originY:p.y,text,color,resource,amount,t:0},FX_LIMITS.floaters);
  }
  function formatGain(resource,amount){
    const labels={scrap:'SCRAP',parts:'PARTS',crystals:'CRYSTALS',haul:'HAUL',power:'POWER'};
    return '+'+amount+' '+(labels[resource]||resource.toUpperCase());
  }
  function gain(pos,resource,amount){
    if(!pos||!Number.isFinite(amount)||amount<=0)return;
    const color=feedbackPalette[resource==='haul'?'crystals':resource]||feedbackPalette.repair;
    floater(pos,formatGain(resource,amount),color,resource,amount);
    burst(pos,color,resource==='haul'||resource==='crystals'?8:6,resource==='haul'||resource==='crystals'?'crystal':resource==='parts'||resource==='scrap'?'metal':'spark');
  }
  function ring(pos,color='#7fffe0'){if(!pos)return;const p=project(pos.x,pos.y);boundedPush(rings,{x:p.x,y:p.y,t:0,color},FX_LIMITS.rings);}
  function accent(pos,kind,color){
    if(!pos)return;const p=project(pos.x,pos.y);
    boundedPush(accents,{x:p.x,y:p.y,t:0,kind,color},FX_LIMITS.accents);
  }
  function miningImpact(pos){burst(pos,feedbackPalette.crystals,12,'crystal');accent(pos,'impact',feedbackPalette.crystals);addShake(1.4);}
  function repairComplete(pos,color=feedbackPalette.repair){burst(pos,color,18,'weld');ring(pos,color);accent(pos,'restore',color);}
  function addShake(a){if(!quietAtmosphere)shake=Math.max(shake,Math.min(3.5,a));}
  function zap(from,to){boundedPush(zaps,{from,to,t:0},FX_LIMITS.zaps);accent(to,'hit','#aeeeff');}
  function hitEgg(){eggFlash=.4;}
  function clearEffects(){particles=[];floaters=[];rings=[];zaps=[];accents=[];eggFlash=0;shake=0;lumen.pulse=0;}

  function updateEffects(dt){
    for(const p of particles){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=(quietAtmosphere?25:180)*dt;p.angle+=p.spin*dt;}
    particles=particles.filter(p=>p.life>0);
    for(const f of floaters)f.t+=dt;
    floaters=floaters.filter(f=>f.t<1.85);
    for(const r of rings)r.t+=dt;
    for(const z of zaps)z.t+=dt;
    for(const a of accents)a.t+=dt;
    accents=accents.filter(a=>a.t<(a.kind==='restore'?.85:a.kind==='hopper'?.35:.38));
    zaps=zaps.filter(z=>z.t<.16);
    eggFlash=Math.max(0,eggFlash-dt);
    rings=rings.filter(r=>r.t<.9);
    shake=Math.max(0,shake-dt*30);
  }
  // Work progress belongs to the actual confirmed action and its timer.
  function drawWorkFeedback(eng,state){
    if(!eng.work)return;
    const p=targetPos(eng.work.target,state);if(!p)return;
    const q=project(p.x,p.y);if(!artVisible(q,80))return;
    const k=processingPhase(eng.work.t,eng.work.dur);
    const color=eng.work.target.type==='node'?feedbackPalette.crystals:feedbackPalette.repair;
    ctx.save();ctx.translate(q.x,q.y+4);ctx.scale(1,.5);
    ellipse(0,0,25,25,null,'#152736',3);
    ctx.beginPath();ctx.arc(0,0,25,-Math.PI/2,-Math.PI/2+Math.PI*2*k);ctx.strokeStyle=color;ctx.lineWidth=3.2;ctx.stroke();
    ctx.restore();
  }
  function drawEffects(state) {
    for (const z of zaps) {
      const a=project(z.from.x,z.from.y),b=project(z.to.x,z.to.y);
      const pad=MACHINES.find(m=>m.kind==='pad'&&m.x===z.from.x&&m.y===z.from.y);
      const tier=machineVisualTier(level(state,'arc')),heavy=!!pad&&(state.turretLevels[pad.id]||1)>1;
      const x1=a.x,y1=a.y-turretEmitterHeight(tier,heavy),x2=b.x,y2=b.y-6;
      const color=heavy?'#ffcf84':tier>=2?'#b6d7ff':'#7ff3ff';
      ctx.save();ctx.globalAlpha=Math.max(0,1-z.t/.16);
      // One strike from a real zap event. Extra arcs terminate on the same target.
      const pts=[[x1,y1]];
      for(let i=1;i<7;i++){
        const k=i/7;pts.push([x1+(x2-x1)*k+Math.sin(i*12.1+z.t*70)*(5+tier*1.7),y1+(y2-y1)*k+Math.cos(i*9.7+z.t*50)*(4+tier)]);
      }
      pts.push([x2,y2]);
      glow(color,10+tier*2,()=>{
        ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(...p):ctx.moveTo(...p));
        ctx.strokeStyle=color;ctx.lineWidth=3+tier*.8+(heavy?1:0);ctx.stroke();
        ctx.strokeStyle='#f0ffff';ctx.lineWidth=1.2+tier*.25;ctx.stroke();
      });
      if(tier>=1){
        for(let i=1;i<=tier;i++){
          const q=pts[1+i];line(q[0],q[1],q[0]+Math.sin(i*4+z.t*60)*9,q[1]-5-i*2,color,.9);
        }
      }
      ellipse(x2,y2,3+tier,2+tier*.5,'#f4ffff',color,.8);
      ctx.restore();
    }
    ctx.globalAlpha=1;
    for(const r of rings){
      if(!artVisible(r,95))continue;
      const k=r.t/.9;ctx.globalAlpha=(1-k)*.7;
      const radius=quietAtmosphere?26:12+k*55;
      ellipse(r.x,r.y,radius,radius*.5,null,r.color,1.8);
    }
    for(const a of accents){
      if(!artVisible(a,90))continue;
      const duration=a.kind==='restore'?.85:a.kind==='hopper'?.35:.38,k=a.t/duration;
      ctx.save();ctx.globalAlpha=(1-k)*.72;
      if(a.kind==='restore'){
        // Expanding alignment brackets and a gentle upward commissioning sweep.
        const w=quietAtmosphere?23:20+k*12,y=a.y-12-(quietAtmosphere?12:k*38);
        line(a.x-w,y,a.x-w+8,y,a.color,1.5);line(a.x+w-8,y,a.x+w,y,a.color,1.5);
        for(const d of [-1,1])line(a.x+d*w,y,a.x+d*w,y+7,a.color,1.5);
        ellipse(a.x,a.y+1,24+k*10,12+k*5,null,a.color,1.3);
      }else if(a.kind==='hopper'){
        // Production cycle completion, not an inventory gain.
        ellipse(a.x,a.y-8,6,3,null,a.color,1.6);
      }else{
        const r=quietAtmosphere?8:5+k*16,cy=a.y-(a.kind==='impact'?17:7);
        for(let i=0;i<5;i++){const ang=i*Math.PI*2/5;
          line(a.x+Math.cos(ang)*r*.55,cy+Math.sin(ang)*r*.55,a.x+Math.cos(ang)*r,cy+Math.sin(ang)*r,a.color,1.2);}
        ellipse(a.x,cy,2.6*(1-k)+.7,1.5,a.color);
      }
      ctx.restore();
    }
    for(const p of particles){
      if(!artVisible(p,15))continue;
      ctx.save();ctx.globalAlpha=Math.max(0,p.life/p.max);ctx.translate(p.x,p.y);ctx.rotate(p.angle);
      if(p.kind==='crystal'){
        poly([[0,-p.size], [p.size*.58,0],[0,p.size*.8],[-p.size*.55,0]],p.color,'#dcd3f4',.5);
      }else if(p.kind==='metal'){
        poly([[-p.size*.6,-1.2],[p.size*.7,-1.5],[p.size*.4,1.4],[-p.size*.5,1.2]],p.color,'#877a68',.5);
      }else{
        line(-p.size*.75,0,p.size*.75,0,p.color,p.kind==='weld'?1.35:1.1);
      }
      ctx.restore();
    }
    ctx.globalAlpha=1;
  }

  // Screen-space reward tags remain crisp regardless of the camera zoom.
  // Clamp to the visible play area, but do not drag offscreen rewards onto it.
  function drawRewardTags(){
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.textAlign='center';
    const size=11*dpr,top=insets.top*dpr+13*dpr,bottom=ch-insets.bottom*dpr-13*dpr;
    ctx.font='bold '+size+'px system-ui, sans-serif';
    for(const f of floaters){
      const q=worldToScreen(f.x,f.y);
      if(q.x<0||q.x>cw||q.y<top-25*dpr||q.y>bottom+25*dpr||bottom<top)continue;
      const y=Math.max(top,Math.min(bottom,q.y-(quietAtmosphere?0:Math.min(f.t,1)*19*dpr)));
      const width=ctx.measureText(f.text).width+18*dpr,x=Math.max(width/2+4*dpr,Math.min(cw-width/2-4*dpr,q.x));
      ctx.globalAlpha=f.t<1.25?1:Math.max(0,1-(f.t-1.25)/.6);
      eqRect(x-width/2,y-9*dpr,width,19*dpr,5*dpr,'#0c1928ed',f.color,.75*dpr);
      ctx.fillStyle=f.color;ctx.fillText(f.text,x,y+3.8*dpr);
    }
    ctx.restore();
  }

  function drawOffscreenArrow(pos, t) {
    if (!pos) return;
    const p = project(pos.x, pos.y);
    const s = worldToScreen(p.x, p.y - 20);
    const m = 34 * dpr;
    const top = insets.top * dpr + m, bottom = ch - insets.bottom * dpr - m;
    if (s.x > m && s.x < cw - m && s.y > top && s.y < bottom) return;
    const a = anchor();
    const ang = Math.atan2(s.y - a.y, s.x - a.x);
    const x = Math.max(m, Math.min(cw - m, s.x)), y = Math.max(top, Math.min(bottom, s.y));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    const pulse = 1 + 0.12 * Math.sin(t * 0.008);
    ctx.scale(dpr * pulse, dpr * pulse);
    glow('#ffc861', 10, () => poly([[14, 0], [-8, -10], [-3, 0], [-8, 10]], '#ffcf6e', '#5a3a0a', 1));
    ctx.restore();
  }

  // ---------- frame ----------
  function draw(f) {
    const { state, eng, t, dt } = f;
    // Lighting targets
    for (const r of ROOMS) {
      const target = roomLit(state, r.id) ? 1 : 0;
      light[r.id] += (target - light[r.id]) * Math.min(1, dt * 2.2);
      const k = roomAccessible(state, r.id) ? 1 : 0;
      known[r.id] += (k - known[r.id]) * Math.min(1, dt * 2);
    }
    updateAtmosphere(state,dt);
    const dTarget = powerCap(state) > 0 ? 0 : 1;
    darkness += (dTarget - darkness) * Math.min(1, dt * 1.5);

    const pp = project(eng.x, eng.y - 0.0);
    const goal = { x: pp.x, y: pp.y - 20 };
    if (!cam.ready) { cam.x = goal.x; cam.y = goal.y; cam.ready = true; }
    const k = 1 - Math.exp(-dt * 5);
    cam.x += (goal.x - cam.x) * k; cam.y += (goal.y - cam.y) * k;

    updateEffects(dt);
    drawBackground(state.scene==='asteroid'&&quietAtmosphere?0:t,state.scene,0,state.scene==='asteroid'?sectorArt(level(state,'sector')):null);
    if (state.scene === 'asteroid') { drawAsteroidScene(f, pp); return; }

    const a = anchor();
    const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
    ctx.setTransform(zoom, 0, 0, zoom, a.x - cam.x * zoom + sx * dpr, a.y - cam.y * zoom + sy * dpr);

    drawFloor(state, t);
    drawDeckAtmosphere(state,t);
    if (state.flags.mites) for (const b of activeBreaches(state)) drawBreach(b, t, Boolean(state.swarm && state.swarm.breaches.includes(b.id)));
    if (f.selection) drawSelection(f.selection, t, state);
    drawRoute(eng, t);

    const list = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const type = tileAt(x, y);
      if (type === WALL) {const alpha=updateHullAlpha(x,y,eng,dt);list.push({d:x+y,fn:()=>drawWall(x,y,alpha,t)});}
      else if (type === DOOR) {const door=doorAt(x,y),alpha=updateHullAlpha(x,y,eng,dt,true);list.push({d:x+y+.02,fn:()=>drawDoor(state,door,t,dt,alpha)});}
    }
    for (const d of liveDebris(state)) list.push({ d: d.x + d.y, fn: () => drawDebris(d, t) });
    (state.drones || []).forEach((dr, i) => list.push({ d: dr.x + dr.y + 0.6, fn: () => drawDrone(dr, t, i, state, dt) }));
    const drawers = { reactor: () => drawReactor(state, t), recycler: m => drawRecycler(state, m, t), fabricator: m => drawFabricator(state, m, t), locker: m => drawLocker(state, m, t), solar: m => drawSolarConsole(state, m, t), comms: m => drawComms(state, m, t), dock: m => drawDock(state, m, t), shuttle: m => drawShuttle(state, m, t), lab: m => drawLab(state, m, t), pad: m => drawPad(state, m, t), courier: m => drawCourierBerth(state, m, t), garden: m => drawGarden(state, m, t), magnet: m => drawMagnet(state, m, t), projector: m => drawProjector(state, m, t) };
    for (const m of MACHINES) if (machineActive(state, m)) list.push({ d: m.x + m.y, fn: () => drawers[m.kind](m) });
    if (state.swarm) for (const mite of state.swarm.mites) {
      const mp = mitePos(state.swarm, mite);
      list.push({ d: mp.x + mp.y + 0.03, fn: () => drawMite(mp, mite, t, state.swarm) });
    }
    for(const wing of solarWings)list.push({d:wing.wallX+wing.y+.03,fn:()=>drawSolarWing(state,t,wing,dt)});
    if (!isRestored(state, 'dock')) list.push({ d: 23.5, fn: () => drawDormantDrones(t) });
    if (state.flags.egg) list.push({ d: 21, fn: () => {
      const ep = project(EGG_SPOT.x, EGG_SPOT.y);
      const waiting = SPECIES.filter(sp => sp.id in state.eggs);
      if (waiting.length) {
        const sp = waiting.find(x => x.id === 'lumen') || waiting[0];
        drawEgg(ep, t, true); if (sp.id !== 'lumen') tintEgg(ep, t, sp.accent, true); drawEggCracks(ep, t, state.eggs[sp.id]);
        if (waiting.length > 1) badge(ep.x + 24, ep.y - 8, `+${waiting.length - 1}`, '#d7b8ff');
      } else drawHatchedCradle(ep, t);
      if (state.flags.mites) drawShield(state, t);
    } });
    list.push({ d: eng.x + eng.y + 0.05, fn: () => drawEngineer(eng, t, state) });
    if (state.companion) { followLumen(eng, dt); list.push({ d: lumen.x + lumen.y + 0.04, fn: () => drawCompanion(t,state) }); }
    list.sort((p, q) => p.d - q.d);
    for (const item of list) item.fn();
    // Threat markers draw above the hull so enemies behind full-height walls stay readable (1.0).
    if (state.swarm) for (const mite of state.swarm.mites) {
      const mp = project(...Object.values(mitePos(state.swarm, mite)));
      if (!artVisible(mp, 40)) continue;
      const br = mite.type === 'brute', y = mp.y - (br ? 46 : 28);
      ctx.save(); ctx.globalAlpha = 0.85;
      poly([[mp.x - (br ? 5 : 3.5), y - (br ? 6 : 4)], [mp.x + (br ? 5 : 3.5), y - (br ? 6 : 4)], [mp.x, y]], br ? '#ff9a7a' : '#ff6b88', '#2a0d18', 0.8);
      ctx.restore();
    }

    drawWorkFeedback(eng,state);
    drawEffects(state);
    if (f.beacon) drawBeacon(targetPos(f.beacon, state), t);

    // Darkness with a helmet-lamp hole around the engineer
    if (darkness > 0.01) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const s = worldToScreen(pp.x, pp.y - 16);
      const r = 220 * zoom;
      const g = ctx.createRadialGradient(s.x, s.y, r * 0.25, s.x, s.y, r);
      g.addColorStop(0, 'rgba(2,4,12,0)');
      g.addColorStop(1, `rgba(2,4,12,${0.82 * darkness})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    }
    drawRewardTags();
    if (f.beacon) drawOffscreenArrow(targetPos(f.beacon, state), t);
  }

  // ---------- hit testing ----------
  /** Returns { target } for an interactable, { tile } for floor, or null. */
  function pick(clientX, clientY, state) {
    const r = canvas.getBoundingClientRect();
    const w = screenToWorld((clientX - r.left) * dpr, (clientY - r.top) * dpr);
    const candidates = [];
    const test = (pos, target, up = 48, half = 26) => {
      const p = project(pos.x, pos.y);
      if (Math.abs(w.x - p.x) < half && w.y > p.y - up && w.y < p.y + 14) candidates.push({ target, d: pos.x + pos.y });
    };
    if (state.scene === 'asteroid') {
      for (const n of AST.nodes) if (!state.expedition?.mined.includes(n.id)) test(n, { type: 'node', id: n.id }, 43);
      test(AST.egg, { type: 'egg', id: 'egg' }, 50);
      test(AST.pod, { type: 'pod', id: 'pod' }, 56, 30);
    } else {
    for (const d of liveDebris(state)) test(d, { type: 'debris', id: d.id }, d.big ? 40 : 30);
    for (const m of MACHINES) if (machineActive(state, m)) test(m, { type: 'machine', id: m.id }, m.kind === 'reactor' ? reactorArtHeight(machineVisualTier(isRestored(state,'reactor')?level(state,'reactor'):0))+3 : m.kind === 'recycler' ? recyclerArtHeight(machineVisualTier(isRestored(state,m.id)?level(state,'recycler'):0))+3 : m.kind === 'fabricator' ? fabricatorArtHeight(machineVisualTier(isRestored(state,m.id)?level(state,'fab'):0))+3 : m.kind === 'comms' ? 64 : m.kind === 'pad' ? (isRestored(state,m.id)?turretEmitterHeight(machineVisualTier(level(state,'arc')),(state.turretLevels[m.id]||1)>1)+15:44) : m.kind === 'courier' ? 76 : 52);
    if (state.flags.egg) test(EGG_SPOT, { type: 'nest', id: 'nest' }, 50);
    for (const d of DOORS) if (!isDoorOpen(state,d)) {
      const alpha=hullAlpha.get(hullKey(d.x,d.y))??1;
      // Transparent upper panels shouldn't intercept clicks on machines or
      // floor behind them. The door's lower frame remains selectable.
      test(d,{type:'door',id:d.id},alpha<.55?18:DOOR_H+5,22);
    }
    }
    if (candidates.length) {
      candidates.sort((a, b) => b.d - a.d);
      return { target: candidates[0].target };
    }
    const tile = unproject(w.x, w.y);
    return { tile: { x: Math.round(tile.x), y: Math.round(tile.y) } };
  }

  // ---------- Hangar machines ----------
  function drawShuttle(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,110))return;
    deckRect(p,-.48,-.48,.48,.48,'#24343e','#81929a',1);
    deckStripe(p,-.45,.28,.45,.44,'#d5a467');deckStripe(p,-.45,-.44,.45,-.28,'#d5a467');
    if(state.scene==='asteroid')return;
    drawCapsule(p.x,p.y,on,t,1);
  }
  /** KX-class survey craft: same silhouette in the hangar and on asteroid KX-7. */
  function drawCapsule(x,y,on,t,scale,flight=false){
    if(!flight&&!artVisible({x,y},115))return;
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
    const ink=equipmentInk,light=on?'#79efd9':'#dc7869';
    const hull=eqMetal(-25,-56,50,53,on?'#fff4dc':'#c1c3b8',on?'#dfdfcf':'#8c9b9b',on?'#8299a0':'#4d6571');
    const side=eqMetal(-27,-39,54,36,'#718997','#405c6b','#233847');
    if(!flight)ellipse(0,5,30,11,'#020810b3');
    // Landing gear, shock absorbers and magnetic feet.
    if(!flight)for(const [lx,ly,attachX] of [[-24,2,-15],[24,2,15],[0,9,0]]){
      line(attachX,-14,lx*.86,ly-4,ink,5);line(attachX,-14,lx*.86,ly-4,'#a8babd',2.6);
      line(lx*.86,ly-4,lx,ly,'#7d949e',2.5);ellipse(lx,ly,5.7,2.3,'#283d49','#92a3a8',.8);
    }
    // Swept winglets and twin engine nacelles.
    poly([[-10,-29],[-24,-31],[-29,-11],[-22,-4],[-7,-13]],side,ink,1.2);
    poly([[10,-29],[24,-31],[29,-11],[22,-4],[7,-13]],side,ink,1.2);
    for(const dir of [-1,1]){
      const xx=dir*20;
      eqRect(xx-5.3,-32,10.6,22,3.6,hull,ink,1.1);
      eqRect(xx-4,-29,8,4,1.3,'#ce8a4d',ink,.7);eqVent(xx-3.7,-22,7.4,8,on);
      ellipse(xx,-10,5,3,'#243b46','#a4b4b5',.8);
      if(on)glow('#65ddec',7,()=>ellipse(xx,-9,2.7,1.3,'#b2ffff'));else eqDamage(xx-3,-16,6,7);
      ellipse(xx,-30,1.4,1.4,dir<0?'#ef9383':'#81e8cc',ink,.6);
    }
    // Faceted pressure cabin and armored side skirts.
    poly([[-15,-15],[-20,-32],[-13,-47],[0,-57],[13,-47],[20,-32],[15,-15],[0,-8]],hull,ink,1.35);
    poly([[-15,-15],[0,-8],[15,-15],[19,-26],[11,-20],[0,-15],[-11,-20],[-19,-26]],side,ink,1);
    poly([[-20,-32],[-13,-47],[-5,-52],[-10,-37],[-9,-22],[-15,-15]],'#9aabad99');
    line(-12,-44,-17,-33,'#fff0d6',1.1);line(13,-43,17,-33,'#e5b278',1);
    // Two-seat panoramic cockpit with structural mullion and reflections.
    const glass=eqMetal(-12,-48,24,14,on?'#95e8ed':'#73868d',on?'#347a8d':'#364d5a','#102b41');
    poly([[-12,-44],[0,-51],[12,-44],[11,-35],[0,-32],[-11,-35]],glass,'#b67c4e',1.35);
    line(0,-50,0,-33,'#1c4354',1.2);line(-9,-43,-3,-46,'#d0f8f1bb',1.3);line(3,-46,8,-43,'#c1ebed88',.85);
    poly([[-14,-32],[-9,-29],[0,-26],[9,-29],[14,-32],[13,-28],[0,-22],[-13,-28]],'#d58b49',ink,.65);
    eqRect(-6,-21,12,9,2,'#526e79','#a9bab9',.8);line(-3,-18,3,-18,'#172c39',1.2);
    ctx.font='bold 5px monospace';ctx.textAlign='center';ctx.fillStyle='#273d47';ctx.fillText('KX-07',0,-25);
    line(-8,-50,-11,-58,'#9eb1b6',1.2);ellipse(-11,-58,1.5,1.5,light,ink,.7);
    if(on){
      ctx.save();ctx.globalAlpha=.65+.35*Math.sin(t*.003);
      glow('#72f4d8',8,()=>ellipse(0,-11,2.5,1.5,'#a7ffe0'));ctx.restore();
      ellipse(-14,-17,1.6,1.3,'#f9c589');ellipse(14,-17,1.6,1.3,'#f9c589');
    }else{
      eqDamage(5,-30,9,12);eqCable([[-15,-17],[-10,-13],[-6,-15]],'#a76a4d',1.4);
      line(-25,-19,-20,-16,'#232f35',1.4);
    }
    statusLight(9,-19,on,t);ctx.restore();
  }
  function drawLab(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,90))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(43,14,on);
    // Display, sample tray, microscope and instrument storage.
    eqRect(3,-36,17,23,3,c.left,c.edge);eqScreen(5,-34,13,14,on,t);
    diamond(-9,-15,17,9,'#243c49',c.edge,.8);
    if(on&&state.crystals>0)glow('#c08bff',10,()=>drawCrystal(-9,-17,.40,'#b98cff'));
    else {eqRect(-14,-21,5,7,2,'#506a74',c.edge);ellipse(-11.5,-21,2.5,1.4,c.accent);}
    eqRect(-17,-11,23,12,2,c.right,c.edge);
    for(const y of [-7,-2])line(-13,y,-1,y,c.edge,1);
    eqRect(-16,-30,5,11,1,c.top,c.edge);line(-14,-29,-6,-33,c.edge,3);
    ellipse(-5,-33,3,2,c.accent,equipmentInk,.7);statusLight(11,-8,on,t);
    if(!on)eqDamage(8,-30,7,6);ctx.restore();
  }

  // ---------- Defense ----------
  function drawPad(state,m,t){
    const p=project(m.x,m.y),built=isRestored(state,m.id);
    if(!artVisible(p,105))return;
    ctx.save();ctx.translate(p.x,p.y);
    if(!built){
      const pulse=.5+.5*Math.sin(t*.005+m.x);
      diamond(0,0,TW*.80,TH*.80,'#27323a','#cda368',1.2);
      diamond(0,0,TW*.59,TH*.59,'#172631','#6c8290',1);
      for(const x of [-15,15])ellipse(x,0,2.1,1.4,'#d3ac71','#24323d',.7);
      ctx.save();ctx.globalAlpha=.3+pulse*.5;diamond(0,0,TW*.42,TH*.42,null,'#ffcf6e',1.1);ctx.restore();
      ctx.restore();return;
    }
    const heavy=(state.turretLevels[m.id]||1)>1,tier=machineVisualTier(level(state,'arc'));
    const c=eqBase(heavy?42:35,9,true),ink=equipmentInk,cy=-turretEmitterHeight(tier,heavy);
    const charge=heavy?'#ffcf84':tier>=2?'#b6d7ff':'#7ff3ff';
    const shot=zaps.find(z=>z.from.x===m.x&&z.from.y===m.y),flash=shot?Math.max(0,1-shot.t/.16):0;
    // Fixed, anchored capacitor assembly and armored pedestal.
    if(heavy||tier>=1){
      for(const d of [-1,1]){
        poly([[d*8,-8],[d*21,-2],[d*17,6],[d*7,0]],c.top,ink,1);
        eqCable([[d*17,-3],[d*19,-12],[d*12,cy+9]],c.accent,1.7);
      }
    }
    eqRect(-7,cy+6,14,-cy-10,2.5,eqMetal(-7,cy+6,14,-cy-10,c.top,c.left,c.right),ink,1);
    ellipse(0,cy+7,13+tier,5,c.top,ink,1);
    for(const d of [-1,1]){
      const x=d*(heavy?13:10),w=heavy?8:6;
      eqRect(x-w/2,cy-4,w,18+tier*2,2,c.right,c.edge);
      eqRect(x-w/2+.8,cy-3,w-1.6,5,1,c.accent,ink,.6);
      if(tier>=1){
        for(let j=0;j<tier;j++)eqRect(x-w/2+1.2,cy+4+j*4,w-2.4,2,1,charge,null);
      }
      if(heavy){eqRect(x-w/2,cy+13,w,5,1,c.top,ink);line(x,cy+19,x,-6,c.edge,1.3);}
      // Electrode arms converge at the single actual emitter.
      line(x,cy+1,d*5,cy-3,ink,4.2);line(x,cy+1,d*5,cy-3,c.edge,2.3);
    }
    const r=6+tier*.8+(heavy?1:0),g=ctx.createRadialGradient(0,cy,1,0,cy,r+3);
    g.addColorStop(0,heavy?'#fff5d6':'#f1ffff');g.addColorStop(1,heavy?'#aa6e34':'#386c98');
    glow(charge,7+tier*2+flash*10,()=>ellipse(0,cy,r,r+1,g,ink,1));
    for(let j=0;j<2+tier;j++){
      const yy=cy-r*.65+j*(r*1.3)/(1+tier);
      ellipse(0,yy,r+1.5,2.5,null,'#243b4a',.9);
    }
    if(tier>=2){
      const ang=t*.004+m.x;
      ellipse(0,cy,r+5,5,null,'#9dbcca',1);
      glow(charge,4,()=>ellipse(Math.cos(ang)*(r+5),cy+Math.sin(ang)*5,1.7,1.2,charge));
    }
    if(tier>=3){
      for(const d of [-1,1]){
        line(d*14,cy+3,d*17,cy-10,c.edge,2.2);
        line(d*17,cy-10,d*6,cy-12,c.top,2);
        ellipse(d*6,cy-12,2,1.6,charge,ink,.7);
      }
    }
    if(flash>0)glow(charge,10,()=>ellipse(0,cy,r*flash+2,r*flash+2,'#eaffff'));
    statusLight(0,-5,true,t);ctx.restore();
  }
  function drawMite(pos,mite,t,swarm){
    const q=project(pos.x,pos.y);if(!artVisible(q,65))return;
    // Enemy variants (1.0) share the mite's chitin: skitters slim and quick, brutes heavy and horned.
    const kind=mite.type||'mite',sk=kind==='skitter',br=kind==='brute';
    // Derive screen heading from the existing route; don't alter mite movement.
    const path=swarm.paths[mite.route||0],idx=Math.min(path.length-2,Math.max(0,Math.floor(mite.d)));
    const next=path[idx+1]||pos,prev=path[idx]||pos;
    const a=project(prev.x,prev.y),b=project(next.x,next.y);
    const heading=Math.atan2(b.y-a.y,b.x-a.x)-Math.PI/2;
    const phase=t*(sk?.048:br?.014:.025)+mite.id*1.71;
    const hit=zaps.find(z=>Math.hypot(z.to.x-pos.x,z.to.y-pos.y)<.22);
    const recoil=hit&&!quietAtmosphere?Math.max(0,1-hit.t/.16)*.9:0;
    ellipse(q.x,q.y+2,br?22:sk?10:13,br?8:4,'#0505109c');
    const sc=br?1.85:sk?.92:1.12;
    ctx.save();ctx.translate(q.x,q.y-(br?8:5)-recoil);ctx.rotate(heading);ctx.scale(sc*(sk?.82:1),sc*(sk?1.18:1)-recoil*.09);
    // Six jointed legs, alternating contact groups, with pointed feet.
    for(const side of [-1,1]){
      for(let i=0;i<3;i++){
        const y=-7+i*6,swing=Math.sin(phase+i*Math.PI+side*Math.PI/2)*2.9;
        const ax=side*5,kx=side*(10+(i===1?2:0)),ky=y-1+swing*.35;
        line(ax,y,kx,ky,'#180f27',3);
        line(kx,ky,side*15,y+4+swing,'#24152f',2.5);
        line(ax,y,kx,ky,'#79558d',1.2);
        line(kx,ky,side*15,y+4+swing,'#51385f',1);
        ellipse(kx,ky,1.25,1.25,'#a17cb2');
      }
    }
    // Armored violet chitin plates with an iridescent dorsal seam.
    const shell=br?eqMetal(-8,-12,16,23,'#8f6d9e','#4a3358','#1f1529'):sk?eqMetal(-8,-12,16,23,'#c7a9d6','#7a5a8c','#3a2a4a'):eqMetal(-8,-12,16,23,'#ad8cc0','#634675','#2d203e');
    if(br)for(const side of [-1,1]){poly([[side*4,-12],[side*11,-9],[side*10,0],[side*5,-3]],'#5a3f6a','#1a1028',.9);poly([[side*3,7],[side*6,15],[side*2,10]],'#d9c2a8','#2a1a30',.7);}
    ellipse(0,-5,8.3,10.8,shell,'#1a1028',1.1);
    for(const y of [-9,-5,-1]){
      line(-6,y,0,y+2,'#30243e',1);line(0,y+2,6,y,'#30243e',1);
      line(-4,y-1,0,y,'#c1a0cc88',.7);
    }
    line(0,-14,0,1,hit?'#e4e6f9':'#bb87dc',hit?1.7:1);
    ellipse(0,5,6.3,6.2,'#65436f','#20152d',1.1);
    // Mandibles and luminous red sensory eyes signal danger at phone scale.
    for(const side of [-1,1]){
      poly([[side*3,8],[side*7,13],[side*4,13],[side*1,9]],'#b88c9e','#261a32',.75);
      glow('#ff5278',5,()=>ellipse(side*3,6,1.65,1.5,'#ff7891'));
    }
    ctx.restore();
    if(mite.hp<mite.max||br){
      const k=Math.max(0,Math.min(1,mite.hp/mite.max)),w=br?30:20,y=br?q.y-38:q.y-24;
      eqRect(q.x-w/2,y,w,3.7,1.3,'#100f1d','#675269',.6);
      if(k>0)eqRect(q.x-w/2+1,y+.7,(w-2)*k,2.2,.8,'#ff7490',null);
    }
  }
  function drawBreach(b,t,active){
    const p=project(b.x,b.y);if(!artVisible(p,95))return;
    const pulse=.5+.5*Math.sin(t*(active?.012:.004));
    const g=ctx.createRadialGradient(p.x,p.y,2,p.x,p.y,36);
    g.addColorStop(0,'rgba(160,80,255,'+(.20+pulse*.22)+')');g.addColorStop(1,'rgba(160,80,255,0)');
    ctx.fillStyle=g;ctx.fillRect(p.x-40,p.y-35,80,70);
    // Fractured deck seam, peeled-back metal and organic violet residue.
    poly([[p.x-25,p.y],[p.x-12,p.y-10],[p.x+3,p.y-8],[p.x+22,p.y-3],[p.x+15,p.y+8],[p.x-5,p.y+11]],'#11141f','#584764',1);
    poly([[p.x-18,p.y],[p.x-7,p.y-6],[p.x+10,p.y-5],[p.x+17,p.y+1],[p.x+5,p.y+7],[p.x-11,p.y+6]],'#050510','#8a56a2',1);
    for(const [dx,dy] of [[-23,-5],[22,-7],[-14,10],[18,8]]){
      line(p.x+dx*.55,p.y+dy*.55,p.x+dx,p.y+dy,'#b27bc58c',1.4);
      line(p.x+dx,p.y+dy,p.x+dx*1.16,p.y+dy+3,'#20202d',1.2);
    }
    for(let i=0;i<5;i++){const k=(t*.0013+i*.2)%1;
      ellipse(p.x+(i-2)*4,p.y-k*12,1.2,1,'rgba(190,125,245,'+((1-k)*(.25+pulse*.4))+')');
    }
  }
  function drawShield(state,t){
    const p=project(EGG_SPOT.x,EGG_SPOT.y),k=Math.max(0,Math.min(1,state.eggShield/shieldMax(state))),hit=eggFlash>0;
    ctx.save();ctx.globalAlpha=.28+.30*k+(hit?.30:0);
    const color=hit?'#ff6b88':k<.4?'#ffbc85':'#9ff7ff';
    ellipse(p.x,p.y-14,26,30,hit?'#ff4d6d22':'#7ff3ff12',color,hit?2.4:1.4);
    // Surface scan arcs stay inside the shield silhouette.
    const a=(t*.0008)%(Math.PI*2);
    ctx.beginPath();ctx.ellipse(p.x,p.y-14,23,27,0,a,a+1.35);ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.stroke();
    ellipse(p.x,p.y+2,25,9,null,color,.85);ctx.restore();
    if(state.swarm||k<1)badge(p.x,p.y-54,`⛨ ${Math.max(0,Math.ceil(state.eggShield))}/${shieldMax(state)}`,k>.4?'#9ff7ff':'#ff8f8b');
  }

  // ---------- M-12 courier berth (milestone 0.8) ----------
  // Reuses the opening cinematic's courier art so the wreck is recognisably the same ship.
  function drawCourierBerth(state,m,t){
    const p=project(m.x,m.y),stage=state.courierStage,ready=stage>=COURIER_STAGES.length;
    if(!artVisible(p,135))return;
    const sectors=level(state,'sector'),sensors=ready?courierSensorTier(sectors):0;
    // Berth service platform and fading crash scar. Never thrust indoors.
    ctx.save();ctx.globalAlpha=ready?.28:.65;
    ellipse(p.x,p.y+2,42,18,'#0b0d12aa');
    line(p.x+12,p.y+6,p.x+47,p.y+23,'#1b1a1d',5);ctx.restore();
    deckRect(p,-.46,-.46,.46,.46,'#283946','#728c98',.9);
    for(const d of [-1,1]){
      const q=deckPoint(p,d*.34,.33);
      ellipse(q[0],q[1],5.5,2.5,'#3d515e','#8399a4',.8);
      line(q[0],q[1]-1,q[0]+d*4,q[1]-10,stage?'#9caeb6':'#736d68',2.3);
    }
    if(stage<2){
      // External repair stands and service cable at the damaged engine.
      eqRect(p.x-24,p.y-12,6,13,1.2,'#b3834f','#273744');
      eqRect(p.x+18,p.y-9,6,10,1.2,'#b3834f','#273744');
      eqCable([[p.x+22,p.y+2],[p.x+29,p.y+6],[p.x+34,p.y-1]],'#d09757',1.8);
    }
    introCourier(p.x,p.y-25,.70,-.42,t,false,0,{stage,sensors});
    if(ready){
      const color='#d7b8ff';
      for(const x of [-19,19])glow(color,5,()=>ellipse(p.x+x,p.y+4,1.8,1.2,color));
    }
    badge(p.x,p.y+22,ready?`M-12 · SECTOR ${sectors+1}`:`M-12 · ${stage}/${COURIER_STAGES.length}`,ready?'#d7b8ff':'#ffcf6e');
  }

  // ---------- Lumen, the hatchling ----------
  // Shares the egg's pearlescent violet membrane palette. Position is presentation-only:
  // it trails the engineer (gameplay uses the engineer's tile for Lumen's pulse range).
  const lumen = { x: 0, y: 0, ready: false, pulse: 0 };
  function followLumen(eng, dt) {
    const side = eng.facing || 1;
    const tx = eng.x - 0.45 - 0.25 * side, ty = eng.y - 0.45 + 0.25 * side;
    if (!lumen.ready) { lumen.x = tx; lumen.y = ty; lumen.ready = true; }
    const k = 1 - Math.exp(-dt * 3.2);
    lumen.x += (tx - lumen.x) * k; lumen.y += (ty - lumen.y) * k;
    lumen.pulse = Math.max(0, lumen.pulse - dt);
  }
  function lumenPulse() { lumen.pulse = 0.6; }
  // ---------- 1.0 expansion art (minimal; to be restyled) ----------
  const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(',');
  function drawHazard(h,state,t){
    const p=project(h.x,h.y);if(!artVisible(p,90))return;
    const time=state.expedition?state.expedition.time||0:t/1000;
    if(h.type==='rad'){
      const pulse=.5+.5*Math.sin(t*.004+h.x*1.7+h.y);
      const g=ctx.createRadialGradient(p.x,p.y,2,p.x,p.y,30);
      g.addColorStop(0,'rgba(196,255,110,'+(.42+pulse*.2)+')');g.addColorStop(.6,'rgba(150,220,70,.22)');g.addColorStop(1,'rgba(150,220,70,0)');
      ctx.fillStyle=g;ctx.fillRect(p.x-32,p.y-18,64,36);
      ellipse(p.x,p.y,22,10,'rgba(120,180,50,.35)','#d6ff8a',1);
      ctx.save();ctx.globalAlpha=.55;ellipse(p.x,p.y,10+pulse*10,4.5+pulse*4.5,null,'#eaffb0',.8);ctx.restore();
      for(let i=0;i<3;i++){const k=(t*.0009+i/3+h.x*.13)%1;ellipse(p.x+(i-1)*8,p.y-k*22,1.3,1.3,'rgba(220,255,150,'+(1-k)*.8+')');}
      return;
    }
    const active=ventActive(h,time),warn=ventWarning(h,time);
    // Crater rim
    ellipse(p.x,p.y+1,17,8,'#2a2230','#6b5a66',1.2);
    ellipse(p.x,p.y,10,4.6,'#120c12','#3b2f38',1);
    const heat=active?1:warn;
    if(heat>0){
      glow('#ff9a3c',10+14*heat,()=>ellipse(p.x,p.y,8,3.6,'rgba(255,150,60,'+(.35+heat*.6)+')'));
    }
    if(active){
      // Scalding plume: stacked translucent puffs rising from the vent
      for(let i=0;i<7;i++){
        const k=((t*.0022)+i/7)%1,r=6+k*16;
        ctx.save();ctx.globalAlpha=(1-k)*.55;
        ellipse(p.x+Math.sin(i*2.1+t*.003)*4*k,p.y-8-k*58,r,r*.8,i%2?'#ffd2a0':'#f3e6da');
        ctx.restore();
      }
      if(Math.random()<.4)spark(p.x+(Math.random()-.5)*8,p.y-6,'#ffb35c');
    }
  }
  function drawGarden(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,90))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(46,12,on);
    // Two stepped hydroponic trays with crystal sprouts and grow lamps on posts.
    for(const [y,w] of [[-14,34],[-22,24]])eqRect(-w/2,y,w,7,2,c.right,c.edge);
    for(const y of [-14,-22])line(-12,y+3,12,y+3,'#3f6a5a',1);
    const grown=on?Math.min(6,Math.ceil(6*state.garden/Math.max(1,gardenCap(state)))):0;
    const spots=[[-11,-15],[-4,-16],[4,-15],[11,-16],[-6,-23],[5,-23]];
    for(let i=0;i<spots.length;i++){
      const [x,y]=spots[i];
      if(i<grown)glow('#c08bff',6,()=>drawCrystal(x,y,.22,'#b98cff'));
      else ellipse(x,y+1,2.2,1,'#2c4a3e');
    }
    for(const x of [-19,19]){line(x,-6,x,-34,c.edge,2.4);eqRect(x-5,-37,10,3.5,1.2,on?'#ffe2a0':'#4c5560',c.edge,.7);}
    if(on){ctx.save();ctx.globalAlpha=.18+.06*Math.sin(t*.003);ellipse(0,-20,26,10,'#ffd98a');ctx.restore();}
    statusLight(16,-8,on,t);if(!on)eqDamage(-6,-24,8,6);ctx.restore();
    if(on&&state.garden>0)badge(p.x,p.y-52,`✦ ${state.garden}`,'#d7b8ff');
  }
  function drawMagnet(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,100))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(44,12,on);
    // Upright coil drum with copper windings, braced by side struts.
    for(const x of [-15,15])line(x,-8,x*.55,-40,c.edge,3);
    const drum=eqMetal(-13,-46,26,36,'#a9b6bd','#5e7480','#2c3a44');
    eqRect(-13,-46,26,36,6,drum,c.edge,1);
    for(let i=0;i<6;i++)line(-12,-41+i*5.6,12,-41+i*5.6,on?'#d08a52':'#7d5a44',2);
    ellipse(0,-46,13,4,'#7f909a',c.edge,.9);
    if(on){
      const k=(t*.0012)%1;
      ctx.save();ctx.globalAlpha=(1-k)*.6;
      ellipse(0,-28,16+k*30,8+k*15,null,'#8fd8ff',1.4);ctx.restore();
    }
    statusLight(17,-10,on,t);if(!on)eqDamage(-8,-30,8,7);ctx.restore();
  }
  function drawProjector(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,100))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(40,12,on);
    // Tapered emitter pylon with a hard-light lens; when on, a hex lattice shimmers above it.
    poly([[-9,-10],[9,-10],[5,-40],[-5,-40]],c.left,c.edge,1);
    eqRect(-7,-46,14,7,2,c.top,c.edge);
    glow(on?'#7ff3ff':'#33424c',on?14:0,()=>ellipse(0,-50,6,4,on?'#dfffff':'#3a4a54',c.edge,.8));
    if(on){
      ctx.save();ctx.globalAlpha=.35+.15*Math.sin(t*.004);
      for(let i=0;i<6;i++){const a=i*Math.PI/3+t*.0005;poly([[0,-66],[Math.cos(a)*11,-66+Math.sin(a)*5],[Math.cos(a+Math.PI/3)*11,-66+Math.sin(a+Math.PI/3)*5]],null,'#9ff7ff',.8);}
      ctx.restore();
    }
    statusLight(13,-9,on,t);if(!on)eqDamage(-4,-30,8,7);ctx.restore();
  }
  function mixHex(a, b, k) {
    const A = hexRgb(a).split(',').map(Number), B = hexRgb(b).split(',').map(Number);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('');
  }
  function tintEgg(p, t, accent, onStation) {
    const y = onStation ? p.y - 18 : p.y - 30;
    ctx.save(); ctx.globalAlpha = 0.32 + 0.1 * Math.sin(t * 0.004);
    ctx.globalCompositeOperation = 'color';
    ellipse(p.x, y, 12, 16, accent);
    ctx.restore();
  }
  // 1.0 species: Lumen's art (by ChatGPT) with a species accent halo and core. Placeholder until
  // species-specific art lands; keeps the egg membrane palette per AGENTS.md.
  function drawCompanion(t,state){
    drawLumen(t,state);
    const sp=SPECIES.find(x=>x.id===state.companion);
    if(!sp||sp.id==='lumen')return;
    const p=project(lumen.x,lumen.y),y=p.y-38+Math.sin(t*.0032)*4;
    ctx.save();ctx.globalAlpha=.55;glow(sp.accent,14,()=>ellipse(p.x,y,7,7,null,sp.accent,2));
    ctx.globalAlpha=.5;ellipse(p.x,y+2,3.5,3.5,sp.accent);ctx.restore();
  }
  function drawLumen(t,state) {
    const p = project(lumen.x, lumen.y);
    if (!artVisible(p, 80)) return;
    const tier=machineVisualTier(level(state,'lumen')),scale=lumenArtScale(tier);
    const hover=38+tier*2+Math.sin(t*.0032)*(4+tier*.3),flap=Math.sin(t*(.012-tier*.001));
    const breathe = 0.5 + 0.5 * Math.sin(t * 0.0035);
    ellipse(p.x,p.y+2,9*scale,3.6*scale,'#0505109c');
    // Pulse ring at floor level (range indicator during a swarm zap)
    if (lumen.pulse > 0) {
      const k = 1 - lumen.pulse / 0.6;
      ctx.save(); ctx.globalAlpha = (1 - k) * 0.8;
      const origin=project(state.player.x,state.player.y),radius=lumenRange(state)*Math.SQRT2*TW/2*(.12+.88*k);
      ellipse(origin.x,origin.y,radius,radius/2,'#bd82f60c','#d7b8ff',1.5+tier*.4);
      ctx.restore();
    }
    ctx.save(); ctx.translate(p.x, p.y - hover);ctx.scale(scale,scale);
    // Halo
    const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, 30);
    halo.addColorStop(0, 'rgba(189,130,246,' + (0.30 + breathe * 0.18 + lumen.pulse * 0.5) + ')'); halo.addColorStop(1, 'rgba(189,130,246,0)');
    ctx.fillStyle = halo; ctx.fillRect(-32, -32, 64, 64);
    // Trailing tendrils
    const tendrils=[[-3,15,0],[0,19,1.3],[3,14,2.4]];
    if(tier>=2)tendrils.push([-6,11,2.1],[6,11,3.3]);
    for (const [dx, baseLen, ph] of tendrils) {
      const len=baseLen+tier*1.5;
      const sway = Math.sin(t * 0.006 + ph) * 3;
      ctx.beginPath(); ctx.moveTo(dx, 5);
      ctx.quadraticCurveTo(dx + sway, 5 + len * 0.55, dx - sway * 0.6, 5 + len);
      ctx.strokeStyle = '#9d79c6aa'; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.stroke();
      ellipse(dx - sway * 0.6, 5 + len, 1.1, 1.1, '#f2deffcc');
    }
    // Translucent wing-fins
    for (const side of [-1, 1]) {
      ctx.save(); ctx.scale(side, 1); ctx.rotate(-0.25 - flap * 0.28);
      ctx.beginPath(); ctx.moveTo(4, -2);
      ctx.bezierCurveTo(12, -14, 24, -10, 21, -1); ctx.bezierCurveTo(18, 5, 9, 5, 4, 2); ctx.closePath();
      const wing = ctx.createLinearGradient(4, -8, 22, 2);
      wing.addColorStop(0, '#e9d8ffcc'); wing.addColorStop(1, '#916cae33');
      ctx.fillStyle = wing; ctx.fill(); ctx.strokeStyle = '#cdb1e8aa'; ctx.lineWidth = 0.8; ctx.stroke();
      line(6,-1,18,-5,'#faf0ff66',.6);
      if(tier>=1){line(7,-2,15,-8,'#f0d9ffb0',.7);ellipse(16,-7,1.1,1,'#e6caff');}
      if(tier>=2){
        ctx.beginPath();ctx.moveTo(5,3);ctx.bezierCurveTo(10,4,18,8,15,13);ctx.bezierCurveTo(11,14,7,9,5,3);ctx.closePath();
        ctx.fillStyle='#b9a0e275';ctx.fill();ctx.strokeStyle='#e5c9ff9a';ctx.lineWidth=.7;ctx.stroke();
      }
      ctx.restore();
    }
    // Pearlescent body (same membrane ramp as the egg)
    const body = ctx.createRadialGradient(-3, -5, 1, 0, 0, 11);
    body.addColorStop(0, '#faf0ff'); body.addColorStop(0.38, '#cdb1e8'); body.addColorStop(0.78, '#916cae'); body.addColorStop(1, '#513b79');
    ctx.beginPath(); ctx.ellipse(0, 0, 8.5, 9.5, 0, 0, Math.PI * 2); ctx.fillStyle = body; ctx.fill();
    ctx.strokeStyle = '#4b3568'; ctx.lineWidth = 1.1; ctx.stroke();
    const core = ctx.createRadialGradient(0, 2, 0.5, 0, 2, 6);
    core.addColorStop(0, 'rgba(255,238,255,' + (0.5 + breathe * 0.35) + ')'); core.addColorStop(1, 'rgba(219,171,255,0)');
    ellipse(0, 2, 6, 6, core);
    // Increasingly distinct living markings and crown filaments.
    if(tier>=1){
      for(const side of [-1,1])for(let i=0;i<tier;i++)ellipse(side*(5.2-i*.6),2+i*1.9,1.1,.75,'#e9c8ff');
      poly([[0,-9],[2.2,-6],[0,-4],[-2.2,-6]],'#f2d5ff','#a487c4',.55);
    }
    if(tier>=3){
      for(const d of [-1,1]){
        ctx.beginPath();ctx.moveTo(d*3,-7);ctx.quadraticCurveTo(d*8,-12,d*6,-17);
        ctx.strokeStyle='#d7b8f6';ctx.lineWidth=1.1;ctx.stroke();
        glow('#d6afff',4,()=>ellipse(d*6,-17,1.6,1.4,'#fae8ff'));
      }
    }
    // Eyes: soft teal-white, the station's friendly accent colour
    for (const side of [-1, 1]) glow('#9ff7ff', 6, () => ellipse(side * 3, -2, 1.7, 2.1, '#e8ffff'));
    ellipse(-3.2, -6, 2, 1.3, '#fff9ff88');
    ctx.restore();
  }
  /** Glowing fissures that spread across the shell with each feeding. */
  function drawEggCracks(p, t, warmth) {
    if (!warmth) return;
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.006);
    ctx.save(); ctx.translate(p.x, p.y - 4);
    const crack = (pts) => {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (const q of pts.slice(1)) ctx.lineTo(q[0], q[1]);
      ctx.strokeStyle = '#fff2ff'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
      glow('#e2b8ff', 6 + pulse * 6, () => ctx.stroke());
    };
    crack([[-2, -27], [1, -22], [-1, -18], [3, -13]]);
    if (warmth >= 2) { crack([[3, -13], [7, -10], [6, -5]]); crack([[-1, -18], [-6, -15], [-8, -9]]); }
    ctx.restore();
  }
  function drawHatchedCradle(p, t) {
    drawEggPedestal(p, true);
    ctx.save(); ctx.translate(p.x, p.y - 4);
    // Open shell halves, membrane-coloured, still faintly luminous
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(side * 6, -4); ctx.rotate(side * 0.5);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(side * -1, -10, side * 7, -14, side * 8, -4); ctx.closePath();
      ctx.fillStyle = '#cdb1e8'; ctx.fill(); ctx.strokeStyle = '#4b3568'; ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 0.35 + 0.25 * Math.sin(t * 0.003);
    ellipse(0, -3, 9, 3.5, '#d7b8ff');
    ctx.restore();
  }

  // ---------- KX-7 expedition environment ----------
  // All surface details are deterministic and decorative. Tile centers,
  // blocking objects and hit testing stay exactly where they were.
  const rockHash=(x,y)=>(((x+29)*73856093)^((y+19)*19349663))>>>0;
  function rockTone(x,y,g){
    // Broad bands of mineral composition, not independent random tile colors.
    const slow=.5+.5*Math.sin(x*.57+y*.72+g.relief*.9);
    return mix(g.low,g.high,slow*.54+(rockHash(x,y)%9)/95);
  }
  function asteroidCliff(p,x,y,g){
    const a=deckPoint(p,.5,-.5),b=deckPoint(p,.5,.5),c=deckPoint(p,-.5,.5);
    for(const [v,w,edge,shade] of [[a,b,astTileAt(x+1,y)!==FLOOR,0],[b,c,astTileAt(x,y+1)!==FLOOR,1]]){
      if(!edge)continue;
      const h=rockHash(x,y),depth=g.cliff+h%10;
      const at=(f,z)=>[v[0]+(w[0]-v[0])*f,v[1]+(w[1]-v[1])*f+z];
      const face=mix(g.shadow,g.low,shade?.22:.08),rim=mix(g.rim,g.low,.25);
      const bottom=[at(0,depth-5),at(.32,depth+3),at(.63,depth-1),at(1,depth-5)];
      poly([v,w,...bottom.slice().reverse()],face,g.shadow,.8);
      poly([v,w,at(1,6),at(.68,8),at(.33,5),at(0,8)],rim);
      // Layered exposed strata, jagged basalt columns, and narrow mineral bands.
      for(let j=0;j<3+g.relief;j++){
        const z=8+j*(depth-15)/(3+g.relief);
        const pts=[at(.03,z),at(.29,z+2),at(.57,z-1),at(.96,z+2)];
        poly([...pts,...pts.map(q=>[q[0],q[1]+2.4]).reverse()],mix(face,g.rim,j%2?.34:.15));
      }
      poly([at(.09,9),at(.32,6),at(.50,13),at(.40,depth+1),at(.18,depth-1)],mix(face,g.rim,.26));
      poly([at(.57,7),at(.84,6),at(.96,depth-5),at(.69,depth-1)],g.shadow);
      if(g.relief>=1)for(const u of [.22,.53,.82]){
        const q=at(u,7),r=at(u-.05,depth-5);line(...q,...r,mix(g.shadow,g.low,.12),1.2);
      }
      if(h%3===0||g.relief>=2){
        const q=at(.18,depth*.5),r=at(.52,depth*.63),e=at(.78,depth*.44);
        line(...q,...r,mix(g.rim,g.vein,.68),1.3);line(...r,...e,mix(g.rim,g.vein,.68),1);
      }
    }
  }
  function drawAsteroidGround(g){
    // Continuous rock shelf. The collision map stays exactly as it was.
    for(let sum=0;sum<AST_W+AST_H;sum++)for(let y=0;y<AST_H;y++){
      const x=sum-y;if(astTileAt(x,y)!==FLOOR)continue;
      const p=project(x,y);if(!artVisible(p,100))continue;
      asteroidCliff(p,x,y,g);
      const color=rockTone(x,y,g);
      diamond(p.x,p.y,TW+.4,TH+.4,color,color,.6);
    }
    for(let sum=0;sum<AST_W+AST_H;sum++)for(let y=0;y<AST_H;y++){
      const x=sum-y;if(astTileAt(x,y)!==FLOOR)continue;
      const p=project(x,y);if(!artVisible(p,65))continue;
      const h=rockHash(x,y),c=rockTone(x,y,g),u=((h%11)-5)*.024,v=(((h>>>5)%11)-5)*.024;
      poly([deckPoint(p,-.37+u,-.22+v),deckPoint(p,.03+u,-.38+v),deckPoint(p,.38+u,-.14+v),
        deckPoint(p,.26+u,.24+v),deckPoint(p,-.20+u,.30+v)],mix(c,g.shadow,.14+(h%4)*.035));
      // Impact basins on the surface, polygonal cooling fractures deeper in.
      if(h%5===0&&g.relief<2){
        const xx=p.x+(h%13)-6,yy=p.y+((h>>>6)%7)-3,rx=8+(h%5),ry=rx*.43;
        ellipse(xx,yy,rx+3,ry+1.5,mix(c,g.high,.3));
        ellipse(xx,yy-.6,rx,ry,mix(c,g.shadow,.48));
        ellipse(xx,yy+.8,rx*.64,ry*.55,mix(c,g.low,.32));
        line(xx-rx*.72,yy-ry,xx+rx*.38,yy-ry*.95,mix(c,g.high,.7),.9);
      }else if(g.relief>=1||h%4===0){
        // Thin continuous-looking fissures are flat paint, not new mineables.
        const q=[deckPoint(p,-.48,-.12),deckPoint(p,-.20,.08),deckPoint(p,.08,-.03),deckPoint(p,.48,.12)];
        for(let i=1;i<q.length;i++){
          line(...q[i-1],...q[i],mix(c,g.shadow,.68),g.relief>=2?2.3:1.4);
          line(q[i-1][0],q[i-1][1]+.8,q[i][0],q[i][1]+.8,mix(c,g.vein,g.relief>=2?.57:.32),.8);
        }
        if(g.relief>=2){const end=deckPoint(p,.13,.44);line(...q[2],...end,mix(c,g.shadow,.65),1.6);}
        if(g.relief===3&&h%3===0)line(...q[1],...q[2],mix(c,g.vein,.83),1.1);
      }
      // Flat sediment flakes, kept muted so purple resource nodes stand out.
      for(let i=0;i<4;i++){
        const q=deckPoint(p,(((h>>>(i*3))%13)-6)*.045,(((h>>>(i*3+9))%13)-6)*.045);
        ellipse(q[0],q[1],1.1+(i===1?.5:0),.65,mix(c,i%2?g.shadow:g.high,.45));
      }
    }
  }
  function drawAsteroidBoulder(b,g){
    const p=project(b.x,b.y),h=rockHash(b.x,b.y);
    if(!artVisible(p,100))return;
    const height=27+h%11+g.relief*5,w=20+h%6;
    const shadow=g.shadow,rim=g.rim,base=g.low,highlight=g.high;
    ellipse(p.x+2,p.y+4,w+3,10,'#151322aa');
    const A=[p.x-w,p.y-1],B=[p.x-w*.65,p.y-height*.76],C=[p.x-3,p.y-height],
      D=[p.x+w*.68,p.y-height*.68],E=[p.x+w,p.y-2],F=[p.x+4,p.y+10],G=[p.x-7,p.y-height*.42];
    poly([A,B,C,D,E,F],base,shadow,1.2);
    poly([B,C,D,G],highlight,rim,.7);
    poly([A,B,G,F],rim,shadow,.8);
    poly([G,D,E,F],mix(shadow,base,.35),shadow,.8);
    poly([C,D,[p.x+2,p.y-height*.73],G],mix(highlight,base,.35));
    line(B[0]+2,B[1]+1,C[0],C[1]+2,mix(highlight,'#d6cbd7',.35),.9);
    line(...G,F[0],F[1]-1,shadow,1);
    if(g.relief===1||g.relief===3){
      // Columnar jointing on the existing obstacle, no taller blockers added.
      for(let j=0;j<3;j++){const xx=p.x-12+j*9;line(xx,p.y-height*.58,xx+3,p.y-1,mix(shadow,rim,.30),1.1);}
    }
    if(g.relief>=2){
      // Exposed geode cavity. All inlays are dull, embedded faces: they are not
      // collectible outcrops and never receive a halo, icon or hit target.
      const cy=p.y-height*.32;
      poly([[p.x-13,cy-4],[p.x-6,cy-14],[p.x+7,cy-12],[p.x+13,cy-2],[p.x+5,cy+7],[p.x-8,cy+5]],shadow,rim,1);
      for(let j=0;j<4;j++){
        const xx=p.x-9+j*6,yy=cy+3-(j%2)*3;
        poly([[xx-2,yy],[xx-1,yy-9-j%2*3],[xx+3,yy-5],[xx+4,yy]],mix(rim,g.vein,.40),shadow,.65);
      }
    }else if(h%3===0){
      line(p.x-w*.5,p.y-height*.6,p.x-4,p.y-height*.42,g.vein,1.2);
      line(p.x-4,p.y-height*.42,p.x+5,p.y-height*.5,rim,.9);
    }
    for(const d of [-1,1])poly([[p.x+d*(w-2),p.y+3],[p.x+d*w,p.y-5],[p.x+d*(w+3),p.y+1]],rim,shadow,.65);
  }
  // One clipped lighting layer below every entity and input indicator. Mineral
  // pools disappear after mining; the suit light helps the route read at night.
  function drawAsteroidLight(state,eng,t,g){
    ctx.save();ctx.beginPath();
    for(let y=0;y<AST_H;y++)for(let x=0;x<AST_W;x++){
      if(astTileAt(x,y)!==FLOOR)continue;
      const p=project(x,y);
      if(!artVisible(p,160))continue;
      ctx.moveTo(p.x,p.y-TH/2);ctx.lineTo(p.x+TW/2,p.y);ctx.lineTo(p.x,p.y+TH/2);ctx.lineTo(p.x-TW/2,p.y);ctx.closePath();
    }
    ctx.clip();
    const mined=state.expedition?.mined||[];
    for(const n of AST.nodes){
      if(mined.includes(n.id))continue;
      const p=project(n.x,n.y);if(!artVisible(p,100))continue;
      const k=quietAtmosphere?1:.9+.1*Math.sin(t*.002+n.x);
      deckLight(p.x,p.y,48+g.relief*7,g.crystal,(.19+g.relief*.028)*k);
    }
    const pod=project(AST.pod.x,AST.pod.y);if(artVisible(pod,120))deckLight(pod.x,pod.y,86,'#b3e8e0',.25);
    if(AST.egg&&!(state.expedition&&state.expedition.eggTaken)){const e=project(AST.egg.x,AST.egg.y);if(artVisible(e,100))deckLight(e.x,e.y,66,'#d6afff',.27);}
    const q=project(eng.x,eng.y);
    deckLight(q.x,q.y,90,'#e1f0eb',.20);
    ctx.restore();
  }
  function drawCrystal(x,y,s,color='#a77bff'){
    ctx.save();ctx.translate(x,y);ctx.scale(s,s);
    // Asymmetrical mineral cluster, with a dark matrix and individual facets.
    ellipse(0,1,20,8,'#241c37aa');
    poly([[-21,0],[-13,-7],[5,-6],[20,-1],[12,7],[-7,9]],'#443651','#241b33',1);
    const shards=[[-13,1,7,24,-.33],[10,2,8,30,.31],[-5,2,10,34,-.13],[3,3,12,44,.10],[14,5,6,17,.45]];
    for(const [sx,sy,w,h,rot] of shards){
      ctx.save();ctx.translate(sx,sy);ctx.rotate(rot);
      const pts=[[-w*.45,0],[-w*.58,-h*.70],[-w*.12,-h],[w*.42,-h*.81],[w*.5,-h*.15],[w*.12,2]];
      poly(pts,mix(color,'#34244e',.25),'#36234f',1);
      poly([pts[1],pts[2],[-w*.04,-h*.73],[0,-1],pts[0]],mix(color,'#f1e7ff',.29));
      poly([pts[2],pts[3],pts[4],pts[5],[-w*.04,-h*.73]],mix(color,'#35254e',.32));
      poly([pts[2],pts[3],[-w*.04,-h*.73]],mix(color,'#fff5ff',.62));
      line(-w*.04,-h*.73,0,-1,'#d9c4ffbb',.85);
      line(pts[1][0]+1,pts[1][1]+1,pts[2][0],pts[2][1]+1,'#f1e6ffbb',.8);
      ctx.restore();
    }
    ctx.restore();
  }
  function drawMineralNode(n,state,t,g,sector){
    const p=project(n.x,n.y);if(!artVisible(p,90))return;
    const mined=state.expedition?.mined.includes(n.id);
    ellipse(p.x,p.y+3,23,9,'#211a2b99');
    if(mined){
      // A cracked dark matrix with small inert crystal remnants.
      poly([[p.x-17,p.y],[p.x-8,p.y-5],[p.x+12,p.y-6],[p.x+18,p.y+1],[p.x+5,p.y+7]],'#44364f','#2c2637',1);
      for(const [x,y] of [[-8,-2],[4,1],[10,-4]])poly([[p.x+x-2,p.y+y],[p.x+x,p.y+y-4],[p.x+x+3,p.y+y+1]],'#8c70a9','#3e3154',.6);
      return;
    }
    const k=quietAtmosphere?.5:.5+.5*Math.sin(t*.003+n.x),scale=mineralArtScale(sector,n.x,n.y);
    glow(g.crystal,8+k*5,()=>drawCrystal(p.x,p.y,scale,g.crystal));
    // A tiny migrating facet glint, without an intrusive icon.
    const u=quietAtmosphere?.2:(t*.0013+n.y*.19)%1;
    if(u<.4){
      const alpha=Math.sin(u/.4*Math.PI);
      ctx.save();ctx.globalAlpha=alpha;
      line(p.x+1,p.y-35,p.x+1,p.y-29,'#f9ebff',.9);
      line(p.x-2,p.y-32,p.x+4,p.y-32,'#f9ebff',.9);
      ctx.restore();
    }
  }
  function drawEggPedestal(p,onStation,empty=false){
    ctx.save();ctx.translate(p.x,p.y);
    if(onStation){
      // Salvaged protective cradle, integrated with the existing egg shield.
      ellipse(0,3,22,8,'#050b1399');
      box(0,1,36,5,'#566a76','#354955','#273944',equipmentInk);
      ellipse(0,-3,15,6,'#162b38','#91b2b8',1);
      for(const x of [-12,12]){eqRect(x-2,-6,4,7,1.2,'#c39056');ellipse(x,-6,1.6,1,'#9de8d6');}
    }else{
      // Unknown ancient stone technology with inset luminous grooves.
      ellipse(0,6,25,11,'#1b1629aa');
      box(0,1,43,6,'#7f6d8c','#4a405d','#392e4b','#292134');
      box(0,-4,34,9,'#91809b','#675473','#4b3d60','#33283f');
      diamond(0,-14,30,15,'#40344e','#bc94d4',.9);
      ellipse(0,-14,11,5,'#231c36','#a17fc5',.8);
      if(!empty){line(-15,-8,-6,-3,'#a57cd0',1.4);line(6,-3,15,-8,'#a57cd0',1.4);}
      else {line(-10,-11,-2,-13,'#695879',.9);line(3,-14,9,-12,'#695879',.9);}
    }
    ctx.restore();
  }
  function drawEgg(p,t,onStation=false){
    const pulse=.5+.5*Math.sin(t*.0035);
    drawEggPedestal(p,onStation);
    const baseY=onStation?p.y-4:p.y-14,cy=baseY-13;
    const halo=ctx.createRadialGradient(p.x,cy,1,p.x,cy,39);
    halo.addColorStop(0,'rgba(189,130,246,'+(.21+pulse*.17)+')');halo.addColorStop(1,'rgba(189,130,246,0)');
    ctx.fillStyle=halo;ctx.fillRect(p.x-42,cy-42,84,84);
    ctx.save();ctx.translate(p.x,baseY);
    // Tapered organic shell, pearlescent membrane and a soft internal pulse.
    const membrane=ctx.createRadialGradient(-5,-23,1,0,-12,18);
    membrane.addColorStop(0,'#faf0ff');membrane.addColorStop(.38,'#cdb1e8');
    membrane.addColorStop(.78,'#916cae');membrane.addColorStop(1,'#513b79');
    ctx.beginPath();ctx.moveTo(0,-31);
    ctx.bezierCurveTo(-7,-31,-13,-19,-12,-9);ctx.bezierCurveTo(-11,2,11,2,12,-9);
    ctx.bezierCurveTo(13,-19,7,-31,0,-31);ctx.closePath();
    ctx.fillStyle=membrane;ctx.fill();ctx.strokeStyle='#4b3568';ctx.lineWidth=1.2;ctx.stroke();
    ctx.save();ctx.clip();
    // Curving vein networks convey a living organism, not a cracked stone.
    for(const side of [-1,1]){
      ctx.beginPath();ctx.moveTo(side*1,-28);ctx.quadraticCurveTo(side*9,-20,side*6,-10);
      ctx.quadraticCurveTo(side*2,-5,side*1,-2);
      ctx.strokeStyle='#6c4d90aa';ctx.lineWidth=1.1;ctx.stroke();
      line(side*6,-15,side*10,-12,'#9d79c6',.75);
      line(side*6,-21,side*3,-17,'#9d79c6',.75);
    }
    const inner=ctx.createRadialGradient(1,-13,1,1,-13,10);
    inner.addColorStop(0,'rgba(255,238,255,'+(.42+pulse*.30)+')');inner.addColorStop(1,'rgba(219,171,255,0)');
    ellipse(1,-13,10,10,inner);
    ellipse(-4,-23,3,4,'#fff9ff55');
    for(let i=0;i<4;i++)ellipse((i%2?1:-1)*(3+i*.8),-8-i*4,.85,.85,'#f2deff99');
    ctx.restore();ctx.restore();
  }
  function drawLandingZone(p,t){
    // A dusty, reinforced landing circle with directional guides and real pod lights.
    diamond(p.x,p.y,TW*.92,TH*.92,'#28343b','#92a8a4',.8);
    ellipse(p.x,p.y+2,25,10,'#152c36','#c2b18b',1);
    for(const d of [-1,1]){
      deckLine(p,d*.35,-.18,d*.35,.18,'#d7bf8d',1.7);
      deckLine(p,-.18,d*.35,.18,d*.35,'#d7bf8d',1.7);
    }
    ellipse(p.x,p.y+2,19,7.2,null,'#65928e',.9);
    for(const [dx,dy] of [[-24,0],[24,0],[0,11]]){
      ellipse(p.x+dx,p.y+dy,3.8,1.8,'#3c3945','#c2a68d',.65);
      const k=quietAtmosphere?.8:.7+.3*Math.sin(t*.003);
      ctx.save();ctx.globalAlpha=k;
      ellipse(p.x+dx,p.y+dy-.5,1.8,1,'#ffd39a');ctx.restore();
    }
  }

  function drawAsteroidScene(f, pp) {
    const { state, eng, t } = f;
    const a = anchor();
    const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
    ctx.setTransform(zoom, 0, 0, zoom, a.x - cam.x * zoom + sx * dpr, a.y - cam.y * zoom + sy * dpr);
    const sector=level(state,'sector'),geology=sectorArt(sector);
    drawAsteroidGround(geology);
    drawAsteroidLight(state,eng,t,geology);
    drawLandingZone(project(AST.pod.x,AST.pod.y),t);
    for(const h of AST.hazards)drawHazard(h,state,t);
    if (f.selection) drawSelection(f.selection, t, state);
    drawRoute(eng, t);
    const list = [];
    for(const b of AST.boulders)list.push({d:b.x+b.y,fn:()=>drawAsteroidBoulder(b,geology)});
    for(const n of AST.nodes)list.push({d:n.x+n.y,fn:()=>drawMineralNode(n,state,t,geology,sector)});
    if(AST.egg)list.push({d:AST.egg.x+AST.egg.y,fn:()=>{
      const p=project(AST.egg.x,AST.egg.y);
      if(!artVisible(p,90))return;
      if(state.expedition&&state.expedition.eggTaken)drawEggPedestal(p,false,true);
      else{drawEgg(p,t);const sp=SPECIES.find(x=>x.id===AST.eggSpecies);if(sp&&sp.id!=='lumen')tintEgg(p,t,sp.accent,false);}
    }});
    list.push({ d: AST.pod.x + AST.pod.y, fn: () => { const p = project(AST.pod.x, AST.pod.y); drawCapsule(p.x, p.y, true, t, 1); } });
    list.push({ d: eng.x + eng.y + 0.05, fn: () => drawEngineer(eng, t, state) });
    if (state.companion) { followLumen(eng, f.dt || 0.016); list.push({ d: lumen.x + lumen.y + 0.04, fn: () => drawCompanion(t,state) }); }
    list.sort((p, q) => p.d - q.d);
    for (const item of list) item.fn();
    drawWorkFeedback(eng,state);
    drawEffects(state);
    if (f.beacon) drawBeacon(targetPos(f.beacon, state), t);
    // Low-oxygen warning: a red pulse at the screen edges
    const o2 = state.expedition?.o2 ?? 99;
    if (o2 < 20) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const k2 = (quietAtmosphere?.30:(0.25+0.25*Math.sin(t*.01))) * (1 - o2 / 20 * 0.6);
      const g = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.75);
      g.addColorStop(0, 'rgba(255,40,40,0)'); g.addColorStop(1, `rgba(255,40,40,${k2})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    }
    drawRewardTags();
    if (f.beacon) drawOffscreenArrow(targetPos(f.beacon, state), t);
  }

  /** Client (CSS px) position of a tile, used by automated tests. */
  function toClient(x, y) {
    const p = project(x, y), s = worldToScreen(p.x, p.y), r = canvas.getBoundingClientRect();
    return { x: r.left + s.x / dpr, y: r.top + s.y / dpr };
  }

  return { resize, draw, drawTravel, drawIntro, pick, toClient, snap: () => { cam.ready = false; lumen.ready = false; hullAlpha.clear(); for(const r of ROOMS)atmosphereReady[r.id]=false; }, fx: { burst, floater, ring, spark, addShake, zap, hitEgg, lumenPulse, gain, accent, miningImpact, repairComplete, clearEffects } };
}
