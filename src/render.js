// Canvas renderer: isometric station, lighting, effects and hit testing.
import { MAP_W, MAP_H, ROOMS, DOORS, MACHINES, CRAFT_TIME, BREACH, EGG_SPOT, EGG_SHIELD } from './data.js';
import { tileAt, roomAt, doorAt, isDoorOpen, liveDebris, FLOOR, WALL, DOOR, AST, AST_W, AST_H, astTileAt, machineActive } from './map.js';
import { isRestored, roomLit, roomAccessible, powerCap, targetPos, hopperCap, mitePos } from './systems.js';

export const TW = 64, TH = 32;
const WALL_H = 26, SHORT_WALL_H = 7;

export const project = (x, y) => ({ x: (x - y) * TW / 2, y: (x + y) * TH / 2 });
export function unproject(px, py) {
  const a = px / (TW / 2), b = py / (TH / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

// ---------- colour helpers ----------
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const cache = new Map();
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
  let particles = [], floaters = [], rings = [], zaps = [];
  let eggFlash = 0;
  let shake = 0;
  const stars = Array.from({ length: 160 }, (_, i) => ({
    x: (i * 7919) % 2000, y: (i * 104729) % 2000, s: i % 9 === 0 ? 1.6 : i % 3 === 0 ? 1.1 : 0.7, p: (i * 13) % 7,
  }));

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
  function drawBackground(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, '#0f1a33'); g.addColorStop(0.6, '#070b19'); g.addColorStop(1, '#0d0c22');
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    const px = cam.x * 0.08 * dpr, py = cam.y * 0.08 * dpr;
    for (const s of stars) {
      const x = ((s.x * dpr - px) % (2000 * dpr) + 2000 * dpr) % (2000 * dpr);
      const y = ((s.y * dpr - py) % (2000 * dpr) + 2000 * dpr) % (2000 * dpr);
      if (x > cw || y > ch) continue;
      ctx.globalAlpha = 0.35 + 0.3 * Math.sin(t * 0.0012 + s.p);
      ellipse(x, y, s.s * dpr, s.s * dpr, '#cfe3ff');
    }
    ctx.globalAlpha = 1;
    // A distant gas giant, slow parallax
    const gx = cw * 0.82 - cam.x * 0.03 * dpr, gy = ch * 0.2 - cam.y * 0.03 * dpr, gr = Math.min(cw, ch) * 0.22;
    const halo = ctx.createRadialGradient(gx, gy, gr * 0.8, gx, gy, gr * 1.8);
    halo.addColorStop(0, '#3d5f9455'); halo.addColorStop(1, '#0000');
    ctx.fillStyle = halo; ctx.fillRect(gx - gr * 2, gy - gr * 2, gr * 4, gr * 4);
    const body = ctx.createLinearGradient(gx - gr, gy - gr, gx + gr, gy + gr);
    body.addColorStop(0, '#2d4a78'); body.addColorStop(1, '#141f3d');
    ellipse(gx, gy, gr, gr, body);
    ctx.save(); ctx.beginPath(); ctx.ellipse(gx, gy, gr, gr, 0, 0, Math.PI * 2); ctx.clip();
    for (let i = -3; i < 4; i++) line(gx - gr, gy + i * gr * 0.22, gx + gr, gy + i * gr * 0.22 + gr * 0.25, '#5b7fb022', gr * 0.09);
    ctx.restore();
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
        const base=detailColor('#101925',style.steel,exposure);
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
    // Preserve the existing emergency lighting, without washing out plate details.
    if(!isRestored(state,'reactor')){
      const rp=project(9,9),pulse=.5+.5*Math.sin(t*.003);
      const g=ctx.createRadialGradient(rp.x,rp.y,10,rp.x,rp.y,150);
      g.addColorStop(0,'rgba(255,90,80,'+(.13+pulse*.075)+')');g.addColorStop(1,'rgba(255,90,80,0)');
      ctx.fillStyle=g;ctx.fillRect(rp.x-160,rp.y-160,320,320);
    }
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
  function drawWall(x,y,playerRoom){
    const p=project(x,y);
    if(!artVisible(p,100))return;
    const ahead=isFloorish(x+1,y)||isFloorish(x,y+1);
    const h=ahead?WALL_H:SHORT_WALL_H;
    const behindRoom=roomAt(x-1,y)||roomAt(x,y-1);
    const fade=ahead&&behindRoom&&behindRoom===playerRoom;
    const L=tileLight(x,y),K=tileKnown(x,y),style=DECK_STYLES[nearbyRoom(x,y)]||defaultDeck;
    const exposure=Math.min(1,.23+K*.28+L*.49),hash=hashTile(x,y);
    const top=mix('#172332','#7a929b',exposure*.85);
    const panel=mix('#14212f','#526771',exposure);
    const edge=mix('#25333d','#99acb3',exposure*.67);
    const dark=mix('#0c1420','#293b48',exposure);
    const trim=mix('#523d31',style.trim,exposure);
    ctx.save();ctx.globalAlpha=fade?.28:1;
    const left=deckPoint(p,-.5,.5),right=deckPoint(p,.5,-.5),front=deckPoint(p,.5,.5);
    for(const [a,b,shade,side] of [[left,front,.06,0],[front,right,.17,1]]){
      const plane=hullPlane(a,b);
      const base=mix(panel,'#0b1521',shade);
      plane.rect(0,0,1,h,base,'#101a25',1);
      // Continuous skirting and an armoured upper rail.
      plane.rect(0,0,1,Math.min(4,h),dark);
      plane.line(0,Math.min(4,h),1,Math.min(4,h),edge,.75);
      plane.rect(0,h-3,1,h,top,'#17232d',.7);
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
        // Subtle emergency amber becomes cool teal when this room is powered.
        if((hash+side)%3===0){
          const lightColor=mix('#9a6244','#78e4d4',L);
          plane.rect(.35,h-4,.66,h-1,dark);
          plane.line(.39,h-2.5,.62,h-2.5,lightColor,1.4);
        }
      }
    }
    diamond(p.x,p.y-h,TW,TH,top,'#192631',1);
    deckRect(p,-.41,-.41,.41,.41,mix(top,'#17212a',.27),edge,.7,h);
    deckLine(p,-.39,-.39,.39,-.39,edge,1,h);
    deckLine(p,-.39,-.39,-.39,.39,edge,1,h);
    // Cutaway foreground walls retain the same low profile as before.
    if(h===SHORT_WALL_H){
      if(hash%3===0)deckRect(p,-.34,-.15,.34,.15,trim,null,1,h);
    }else{
      deckRect(p,-.25,-.075,.25,.075,dark,edge,.65,h);
    }
    ctx.restore();
  }

  function drawDoor(state,door,t,dt,playerRoom){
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
    const behindRoom=roomAt(door.x-1,door.y)||roomAt(door.x,door.y-1);
    const fade=behindRoom&&behindRoom===playerRoom;
    const steel=mix('#334451','#879ca6',.28+L*.65);
    const edge=mix('#3e5665','#b3c6c9',L*.65);
    const leaf=mix('#3c4d5a','#627784',L*.7);
    const recess='#17252f',amber='#c39555';
    const led=open?'#77e8c4':door.lock.type==='repair'?'#f5b75f':'#e68079';
    const height=WALL_H+7;
    ctx.save();
    // Keep the actual opening clear; a nearby frame fades as before.
    ctx.globalAlpha=fade?(open?.42:.65):1;
    // Door sill, rails and recessed gasket.
    plane.rect(0,0,1,3,recess,edge,.7);
    plane.line(.10,2,.90,2,edge,.9);
    if(k<1){
      const slide=.5*(1-k);
      for(const [u0,u1,side] of [[.13,.13+slide*.74,0],[.87-slide*.74,.87,1]]){
        if(u1-u0<.003)continue;
        plane.rect(u0,3,u1,height-6,leaf,'#0d1923',1);
        const inset=Math.min(.035,(u1-u0)*.18);
        plane.rect(u0+inset,7,u1-inset,height-10,mix(leaf,'#142331',.27),recess,.8);
        plane.line(u0+inset,height-10,u1-inset,height-10,edge,.7);
        plane.line(u0+inset,9,u1-inset,9,edge,.65);
        if(u1-u0>.18){
          const mid=(u0+u1)/2;
          plane.rect(mid-.065,13,mid+.065,20,recess);
          plane.line(mid-.036,16,mid+.036,16,amber,1.7);
        }
      }
    }
    // Thick jambs are articulated, with pistons, safety stripes and a
    // physical header that remains visible even after the panels retract.
    for(const [u0,u1] of [[-.025,.16],[.84,1.025]]){
      plane.rect(u0,0,u1,height,steel,'#101b27',1.2);
      plane.rect(u0+.025,4,u1-.025,height-5,recess,edge,.75);
      plane.line((u0+u1)/2,6,(u0+u1)/2,height-7,edge,2.4);
      plane.rect(u0,0,u1,5,steel,edge,.8);
      for(let z=7;z<15;z+=4)plane.rect(u0+.018,z,u1-.018,z+2,amber);
      plane.rect(u0,height-7,u1,height-3,steel,edge,.7);
    }
    plane.rect(-.035,height-6,1.035,height+1,steel,'#13202a',1.2);
    plane.rect(.14,height-4,.86,height-.5,recess,edge,.6);
    plane.line(.22,height-2.2,.78,height-2.2,led,1.4);
    const ledP=plane.at(.5,height+2.7);
    ellipse(ledP[0],ledP[1],4.5,2.6,'#1a2934',edge,.8);
    ellipse(ledP[0],ledP[1],2.1,1.15,led);
    if(open)plane.line(.21,2,.79,2,'#79d6c5',1);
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
    if(!artVisible(p,100))return;
    ctx.save();ctx.translate(p.x,p.y);
    const c=eqBase(51,9,on);
    ellipse(0,-4,24,11,'#1c303c',c.edge,1);
    eqRect(-15,-35,30,30,6,'#172c38',equipmentInk,1.3);
    const core=eqMetal(-14,-31,28,24,on?'#a0fff1':'#796367',on?'#29a6ae':'#77444a',on?'#185b70':'#382b39');
    for(const y of [-31,-9]){
      ellipse(0,y,18,7,c.top,equipmentInk,1);
      ellipse(0,y-1,12.5,4.4,on?'#2a777b':'#343f49',c.edge,.8);
    }
    eqRect(-10,-29,20,18,4,core,c.edge,1);
    if(on){
      glow('#65f6de',12+pulse*7,()=>ellipse(0,-20,4+pulse,7,'#c3fff0'));
      for(let i=0;i<3;i++){const y=-28+((t*.021+i*6)%16);line(-8,y,8,y,'#c6fff2aa',1);}
    }else{
      eqDamage(-8,-28,15,16);eqCable([[-7,-13],[-3,-8],[5,-10],[10,-5]],'#a7684b',1.2);
    }
    for(const x of [-21,21]){
      eqRect(x-4,-33,8,30,2.4,c.left,c.edge);
      line(x-1.7,-30,x-1.7,-8,c.edge,.9);
      eqRect(x-5,-18,10,5,1,c.accent);
      eqCable([[x,-7],[x,-3],[x*.67,2]],c.accent,2);
    }
    ellipse(0,-36,15,6,c.top,equipmentInk,1.1);
    ellipse(0,-37,8,3.3,'#293e49',c.edge,.8);
    eqRect(-7,-5,14,7,1.4,'#263b47',c.edge);
    statusLight(0,-1,on,t);ctx.restore();
  }
  function statusLight(x,y,on,t){
    const c=on?'#76ebc8':'#e97c73';
    ctx.save();ctx.globalAlpha=on?1:.65+.35*Math.sin(t*.005);
    ellipse(x,y,3.2,2.8,'#162732','#748991',.7);
    glow(c,6,()=>ellipse(x,y,1.9,1.6,c));
    ctx.restore();
  }

  function drawRecycler(state,m,t){
    const on=isRestored(state,m.id),p=project(m.x,m.y);
    if(!artVisible(p,90))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(46,17,on);
    poly([[-23,-34],[-9,-41],[23,-30],[10,-23]],c.top,equipmentInk,1.1);
    poly([[-23,-34],[10,-23],[8,-14],[-15,-22]],c.left,equipmentInk,1);
    poly([[10,-23],[23,-30],[17,-19],[8,-14]],c.right,equipmentInk,1);
    poly([[-17,-33],[-8,-37],[17,-30],[8,-26]],'#132631','#a0aeb0',.8);
    if(on&&state.hopper>0){
      const f=Math.min(1,state.hopper/hopperCap(state));
      for(let i=0;i<Math.ceil(f*7);i++){
        const x=-11+i*3.2,y=-33+(i%3)*1.65;
        poly([[x,y],[x+4,y-2],[x+7,y+1],[x+2,y+3]],i%2?'#c6a376':'#9eafb3','#253541',.6);
      }
    }
    eqRect(-18,-18,26,17,2,c.right,c.edge);eqVent(-15,-15,10,10,on);
    ctx.save();ctx.translate(4,-10);ctx.scale(1,.85);ctx.rotate(on?t*.003:0);
    for(let i=0;i<8;i++){ctx.rotate(Math.PI/4);eqRect(-1.8,-8.3,3.6,4,1,c.edge,null);}
    ellipse(0,0,5.4,5.4,c.top,equipmentInk);ellipse(0,0,2,2,c.right);ctx.restore();
    eqRect(11,-19,9,15,2,c.left,c.edge);statusLight(15,-15,on,t);
    if(!on)eqDamage(-10,-29,12,8);ctx.restore();
    if(on&&state.hopper>0)badge(p.x,p.y-51,`⬡ ${state.hopper}`,state.hopper>=hopperCap(state)?'#ffcf7a':'#ffe6b8');
  }
  function drawFabricator(state,m,t){
    const on=isRestored(state,m.id),busy=on&&state.craft.queue>0,p=project(m.x,m.y);
    if(!artVisible(p,100))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(48,13,on);
    diamond(0,-15,34,16,'#172a35',c.edge,1.2);
    diamond(0,-15,26,11,'#314c55','#7a918e',.8);
    for(const x of [-17,17]){
      eqRect(x-2.7,-44,5.4,28,1.5,c.left,c.edge);line(x,-42,x,-19,'#a0afb3',.8);
    }
    eqRect(-20,-46,40,6,2,c.top,equipmentInk);line(-15,-43,15,-43,c.edge,1);
    const sx=busy?Math.sin(t*.010)*9:4,ey=-35+(busy?Math.cos(t*.009)*2:0);
    eqRect(sx-4,-45,8,8,2,c.accent);
    line(sx,-39,sx*.72,ey,'#14232d',6);line(sx,-39,sx*.72,ey,c.edge,3.4);
    ellipse(sx*.72,ey,3,3,c.accent,equipmentInk,.8);
    line(sx*.72,ey,sx*.54,-25,c.edge,3.5);eqRect(sx*.54-3,-28,6,6,1,c.right,c.edge);
    if(busy){
      const x=sx*.54;
      glow('#8de9ff',9,()=>{line(x,-22,x,-17,'#c8ffff',1.7);ellipse(x,-17,2.3,1.7,'#e4ffff');});
      for(let i=0;i<3;i++){const k=(t*.007+i*.31)%1;line(x+(i-1)*k*9,-19-k*5,x+(i-1)*k*12,-19-k*7,'#ffd39a',.8);}
      diamond(0,-17,8+Math.max(0,Math.min(1,state.craft.progress/CRAFT_TIME))*11,5,'#9bb4bb','#354c57',.7);
    }else if(!on){eqDamage(-11,-14,15,9);eqCable([[-14,-19],[-9,-13],[-4,-16]],'#956c49',1.5);}
    eqScreen(-19,-11,12,9,on,t);statusLight(15,-9,on,t);ctx.restore();
    if(busy){
      const prog=Math.max(0,Math.min(1,state.craft.progress/CRAFT_TIME));
      ctx.save();ctx.beginPath();ctx.arc(p.x,p.y-61,9,0,Math.PI*2);ctx.strokeStyle='#0b1824';ctx.lineWidth=4;ctx.stroke();
      ctx.beginPath();ctx.arc(p.x,p.y-61,9,-Math.PI/2,-Math.PI/2+prog*Math.PI*2);ctx.strokeStyle='#8ff5e1';ctx.lineWidth=3;ctx.stroke();
      ctx.font='bold 9px system-ui';ctx.textAlign='center';ctx.fillStyle='#dffcf6';ctx.fillText(String(state.craft.queue),p.x,p.y-58);ctx.restore();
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
  function drawSolarPanels(state,t){
    const on=isRestored(state,'solar');
    for(let y=7;y<=12;y++){
      const p=project(20.6,y),q=project(22.4,y);
      line(p.x,p.y,q.x,q.y,'#172633',5);line(p.x,p.y-1,q.x,q.y-1,'#728998',1.5);
    }
    for(let i=0;i<6;i++){
      const c=project(21.5,7+i);if(!artVisible(c,100))continue;
      if(on){
        const shimmer=.5+.5*Math.sin(t*.0014+i),p={x:c.x,y:c.y-10};
        deckRect(p,-.70,-.35,.70,.35,'#344956','#a5b6bd',1.2);
        for(let u=0;u<4;u++)for(let v=0;v<3;v++){
          const x=-.65+u*.325,y=-.30+v*.20;
          deckRect(p,x,y,x+.29,y+.17,mix('#183a68','#386c9a',shimmer*.65),'#162a49',.55);
        }
        deckLine(p,0,-.34,0,.34,'#b2c7ce',1.2);
      }else{
        poly([[c.x-9,c.y-4],[c.x+9,c.y-4],[c.x+9,c.y-24],[c.x-9,c.y-24]],'#263b4e','#718794');
        for(let j=0;j<3;j++)line(c.x-7,c.y-21+j*6,c.x+7,c.y-21+j*6,'#435d70',1.3);
        line(c.x-6,c.y-24,c.x+6,c.y-24,'#ad8158',2);
      }
    }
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

  function drawDormantDrones(t) {
    for (const [x, y] of [[8.5, 15.2], [11, 15]]) {
      const p = project(x, y);
      ctx.globalAlpha = 0.55;
      ellipse(p.x, p.y + 3, 14, 6, '#0006');
      ellipse(p.x, p.y - 6, 13, 7, '#2a3242', '#3b475c');
      ctx.globalAlpha = 0.4 + 0.5 * Math.max(0, Math.sin(t * 0.0015 + x));
      glow('#ff4d5e', 10, () => ellipse(p.x, p.y - 7, 2.6, 2.2, '#ff6b78'));
      ctx.globalAlpha = 1;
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
    const gait=eng.gait ?? (eng.path.length?1:0), phase=eng.stride ?? 0;
    const f=eng.turn ?? eng.facing, back=eng.backBlend ?? Number(eng.back);
    const target=work?targetPos(work.target,state):null;
    const aim=target?project(target.x,target.y):null;
    const dir=aim?(Math.sign(aim.x-p.x)||eng.facing):(f>=0?1:-1);
    const progress=work?Math.min(1,work.t/work.dur):0;
    const activity=work?Math.min(1,progress*9,(1-progress)*10):0;
    const m=work&&MACHINES.find(m=>m.id===work.target.id);
    const tool=!work?'none':work.target.type==='debris'||work.target.type==='node'||
      (m?.kind==='locker'&&!isRestored(state,m.id))?'wrench':
      work.target.type==='door'||(m&&(!isRestored(state,m.id)||['pad','dock','fabricator','lab'].includes(m.kind)))?'torch':'hand';
    const step=Math.sin(phase)*gait;
    const bob=Math.abs(Math.cos(phase))*1.7*gait+Math.sin(t*.0023)*.45*(1-gait);
    const ink='#172332', ivory='#ece7d7', shadow='#a3b1b5', orange='#e58e42', dark='#314959';
    const fx=f*.94, fy=(.5-back)*1.1;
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
    ellipse(0,3,16,6.6,'#02080fb0');
    ellipse(0,3,19,8,null,'#78d9d599',1.2);
    ctx.scale(1.19,1.19);ctx.translate(0,-bob);
    ctx.rotate(work?dir*activity*.06:f*gait*.045);
    // Knees and individually lifted magnetic boots.
    const legs=[-1,1].map(side=>{
      const s=side*step,lift=Math.max(0,side*Math.cos(phase))*gait*3.2;
      return {side,hx:side*4.5,x:side*5+fx*s*5.7,y:-1+fy*s*5-lift};
    }).sort((a,b)=>a.y-b.y);
    for(const l of legs){
      const kx=(l.hx+l.x)*.5+fx*.9,ky=-8+(l.y+1)*.4;
      limb(l.hx,-16,kx,ky,l.x,l.y-1,6.7,l.side*f>=0?ivory:shadow);
      rr(kx-3.3,ky-2.5,6.6,4.5,1.4,orange);
      rr(l.x-4.6+fx,l.y-2.4,9.2,5.8,2,dark);
      line(l.x-3+fx,l.y+1.7,l.x+3+fx,l.y+1.7,'#8299a5',.9);
    }
    const far=-dir;
    const farX=far*11+fx*step*4,farY=-16+fy*step*3;
    limb(far*8,-30,far*12,-24,farX,farY,5.4,shadow);
    ellipse(farX,farY,3,3,dark,ink);
    // Layered backpack, safety-orange canisters, harness and chest armor.
    rr(-12-f*2,-36,24,23,5,'#536d7b');
    rr(-14-f*2,-31,5,14,2,orange);
    rr(9-f*2,-31,5,14,2,'#b56537');
    rr(-10,-35,20,22,6,grad(-10,-35,20,22,['#fff4df',ivory,'#aab9b7']));
    rr(-10,-17,20,4,1.4,dark);
    rr(-2.5,-17,5,4,1,'#c4a26b');
    ctx.save();ctx.globalAlpha=1-back;
    rr(-5+2*f,-31,10,8,2,'#223d4b');
    line(-3+2*f,-28,3+2*f,-28,'#84ebd9',1.2);
    ellipse(-2+2*f,-25.5,1.2,1.2,'#ffc377');
    rr(-10,-32,4,5,1,orange,null);rr(6,-32,4,5,1,orange,null);
    ctx.restore();
    ctx.save();ctx.globalAlpha=back;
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
    const vx=f*2.9;
    ellipse(vx,-43.8,9.7,7.6,grad(vx-9,-50,18,13,['#87e7ec','#29798b','#122d44']),'#b77c41',1.5);
    line(vx-5.7,-46.6,vx-1.2,-48.8,'#e3ffffcc',1.7);
    line(vx+1,-38.8,vx+6,-40.5,'#ecae68',.9);
    ctx.restore();
    ctx.save();ctx.globalAlpha=back;
    line(-9,-45,9,-45,orange,2.5);rr(-4,-48,8,5,1.2,'#596f7a');
    ctx.restore();
    rr(-13,-45,3,6,1,orange);rr(10,-45,3,6,1,orange);
    line(-8,-53,-10,-60,'#a3b5bf',1.2);
    ellipse(-10,-60,1.8,1.8,'#a4f9df',ink,.8);
    // The near hand reaches toward the target. Wrench swings and torch flame
    // are tied to normalized work progress and stop on cancellation.
    const motion=work?Math.sin(progress*Math.PI*5)*activity:step;
    const handX=dir*(work?11+6*activity:10)-fx*(work?0:step*4);
    const aimY=aim?Math.sign(aim.y-p.y):1;
    const handY=work?-20+aimY*3*activity+(tool==='wrench'?-5*motion:motion*1.7):-16-fy*step*3;
    limb(dir*9,-30,dir*(work?12:11),-24,handX,handY,6,ivory);
    rr(dir*9-3,-30,6,4.2,1.2,orange);
    ellipse(handX,handY,3.5,3.5,dark,ink,1.1);
    if(work&&tool!=='hand'){
      ctx.save();ctx.translate(handX,handY);
      ctx.rotate(tool==='wrench'?(-.58+motion*.65)*dir:aimY*.2*dir);
      ctx.scale(dir,1);
      if(tool==='wrench'){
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
    if(!artVisible(p,90))return;
    ctx.save();ctx.translate(p.x,p.y);const c=eqBase(53,8,on);
    // Three magnetic cradles with guide rails and charge contacts.
    for(let i=0;i<3;i++){
      const x=-15+i*15,y=-13+(i-1)*-2,filled=i<state.droneCount;
      ellipse(x,y,7.3,4.5,'#132630',c.edge,1);
      ellipse(x,y,4.6,2.5,filled?'#285b5b':'#293c49',on&&filled?'#8df1d4':c.right,1);
      line(x-5,y-1,x-7,y-5,c.top,2);line(x+5,y-1,x+7,y-5,c.top,2);
      for(const u of [-2,2])ellipse(x+u,y+1,1,1,filled&&on?'#b1f9df':'#b28a58');
    }
    eqRect(-20,-27,11,13,2,c.left,c.edge);eqScreen(-18,-25,7,8,on,t);
    eqCable([[-12,-15],[-8,-7],[12,-6]],c.accent,1.6);
    statusLight(20,-7,on,t);if(!on)eqDamage(9,-10,12,8);ctx.restore();
  }

  /** A maintenance drone hovering at fractional tile coordinates. */
  function drawDrone(d, t, i) {
    const p = project(d.x, d.y);
    const hover = 30 + Math.sin(t * 0.004 + i * 2) * 3;
    ellipse(p.x, p.y + 2, 10, 4.5, '#0006');
    ctx.save(); ctx.translate(p.x, p.y - hover);
    // Rotor blur
    ctx.globalAlpha = 0.5;
    ellipse(-10, -4, 7, 1.8, '#cfe7ff'); ellipse(10, -4, 7, 1.8, '#cfe7ff');
    ctx.globalAlpha = 1;
    line(-9, -3, -3, -1, '#7d90a3', 1.5); line(9, -3, 3, -1, '#7d90a3', 1.5);
    // Body
    const g = ctx.createLinearGradient(0, -8, 0, 8);
    g.addColorStop(0, '#d9e4ee'); g.addColorStop(1, '#6f8396');
    ellipse(0, 0, 9, 6.5, g, '#1b2738', 1.2);
    const working = d.work > 0;
    glow('#6dffd9', 8, () => ellipse(0, 1, 3, 2, working ? '#ffe28a' : '#6dffd9'));
    if (d.carry) glow('#ffcf6e', 12, () => ellipse(0, 9, 3.5, 3.5, '#ffd58a'));
    ctx.restore();
    if (working) {
      ctx.globalAlpha = 0.35 + 0.3 * Math.sin(t * 0.03);
      line(p.x, p.y - hover + 6, p.x + 10, p.y + 2, '#9ff7ff', 2);
      ctx.globalAlpha = 1;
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
  function spark(x, y, color = '#ffd58a') {
    particles.push({ x, y, vx: (Math.random() - 0.5) * 90, vy: -Math.random() * 80 - 20, life: 0.5 + Math.random() * 0.3, max: 0.8, color });
  }
  function burst(pos, color = '#ffd58a', n = 14) {
    const p = project(pos.x, pos.y);
    for (let i = 0; i < n; i++) spark(p.x, p.y - 14, color);
  }
  function floater(pos, text, color) {
    const p = project(pos.x, pos.y);
    const stack = floaters.filter(f => f.t < 0.6 && Math.abs(f.x - p.x) < 40).length;
    floaters.push({ x: p.x, y: p.y - 40 - stack * 16, text, color, t: 0 });
  }
  function ring(pos, color = '#7fffe0') { const p = project(pos.x, pos.y); rings.push({ x: p.x, y: p.y, t: 0, color }); }
  function addShake(a) { shake = Math.max(shake, a); }
  function zap(from, to) { zaps.push({ from, to, t: 0 }); }
  function hitEgg() { eggFlash = 0.4; }

  function updateEffects(dt) {
    for (const p of particles) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 220 * dt; }
    particles = particles.filter(p => p.life > 0);
    for (const f of floaters) f.t += dt;
    floaters = floaters.filter(f => f.t < 2.2);
    for (const r of rings) r.t += dt;
    for (const z of zaps) z.t += dt;
    zaps = zaps.filter(z => z.t < 0.16);
    eggFlash = Math.max(0, eggFlash - dt);
    rings = rings.filter(r => r.t < 0.9);
    shake = Math.max(0, shake - dt * 30);
  }
  function drawEffects() {
    for (const z of zaps) {
      const a = project(z.from.x, z.from.y), b = project(z.to.x, z.to.y);
      const x1 = a.x, y1 = a.y - 34, x2 = b.x, y2 = b.y - 6;
      ctx.globalAlpha = 1 - z.t / 0.16;
      glow('#7ff3ff', 12, () => {
        ctx.beginPath(); ctx.moveTo(x1, y1);
        for (let i = 1; i < 6; i++) {
          const k = i / 6;
          ctx.lineTo(x1 + (x2 - x1) * k + (Math.random() - 0.5) * 10, y1 + (y2 - y1) * k + (Math.random() - 0.5) * 10);
        }
        ctx.lineTo(x2, y2); ctx.strokeStyle = '#dcffff'; ctx.lineWidth = 2; ctx.stroke();
      });
    }
    ctx.globalAlpha = 1;
    for (const r of rings) {
      ctx.globalAlpha = 1 - r.t / 0.9;
      ellipse(r.x, r.y, 10 + r.t * 90, 5 + r.t * 45, null, r.color, 2.5);
    }
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color; ctx.fillRect(p.x - 1.2, p.y - 1.2, 2.4, 2.4);
    }
    ctx.textAlign = 'center';
    for (const f of floaters) {
      ctx.globalAlpha = f.t < 1.6 ? 1 : 1 - (f.t - 1.6) / 0.6;
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.lineWidth = 4; ctx.strokeStyle = '#050a14';
      const y = f.y - Math.min(f.t, 1) * 30 - Math.max(0, f.t - 1) * 8;
      ctx.strokeText(f.text, f.x, y); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, y);
    }
    ctx.globalAlpha = 1;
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
    const dTarget = powerCap(state) > 0 ? 0 : 1;
    darkness += (dTarget - darkness) * Math.min(1, dt * 1.5);

    const pp = project(eng.x, eng.y - 0.0);
    const goal = { x: pp.x, y: pp.y - 20 };
    if (!cam.ready) { cam.x = goal.x; cam.y = goal.y; cam.ready = true; }
    const k = 1 - Math.exp(-dt * 5);
    cam.x += (goal.x - cam.x) * k; cam.y += (goal.y - cam.y) * k;

    updateEffects(dt);
    drawBackground(t);
    if (state.scene === 'asteroid') { drawAsteroidScene(f, pp); return; }

    const a = anchor();
    const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
    ctx.setTransform(zoom, 0, 0, zoom, a.x - cam.x * zoom + sx * dpr, a.y - cam.y * zoom + sy * dpr);

    drawFloor(state, t);
    if (state.flags.mites) drawBreach(t, Boolean(state.swarm));
    if (f.selection) drawSelection(f.selection, t, state);
    drawRoute(eng, t);

    const playerRoom = roomAt(Math.round(eng.x), Math.round(eng.y));
    const list = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const type = tileAt(x, y);
      if (type === WALL) list.push({ d: x + y, fn: () => drawWall(x, y, playerRoom) });
      else if (type === DOOR) { const door = doorAt(x, y); list.push({ d: x + y + 0.02, fn: () => drawDoor(state, door, t, dt, playerRoom) }); }
    }
    for (const d of liveDebris(state)) list.push({ d: d.x + d.y, fn: () => drawDebris(d, t) });
    (state.drones || []).forEach((dr, i) => list.push({ d: dr.x + dr.y + 0.6, fn: () => drawDrone(dr, t, i) }));
    const drawers = { reactor: () => drawReactor(state, t), recycler: m => drawRecycler(state, m, t), fabricator: m => drawFabricator(state, m, t), locker: m => drawLocker(state, m, t), solar: m => drawSolarConsole(state, m, t), comms: m => drawComms(state, m, t), dock: m => drawDock(state, m, t), shuttle: m => drawShuttle(state, m, t), lab: m => drawLab(state, m, t), pad: m => drawPad(state, m, t) };
    for (const m of MACHINES) if (machineActive(state, m)) list.push({ d: m.x + m.y, fn: () => drawers[m.kind](m) });
    if (state.swarm) for (const mite of state.swarm.mites) {
      const mp = mitePos(state.swarm, mite);
      list.push({ d: mp.x + mp.y + 0.03, fn: () => drawMite(mp, mite, t) });
    }
    list.push({ d: 27, fn: () => drawSolarPanels(state, t) });
    if (!isRestored(state, 'dock')) list.push({ d: 23.5, fn: () => drawDormantDrones(t) });
    if (state.flags.egg) list.push({ d: 21, fn: () => { drawEgg(project(EGG_SPOT.x, EGG_SPOT.y), t, true); if (state.flags.mites) drawShield(state, t); } });
    list.push({ d: eng.x + eng.y + 0.05, fn: () => drawEngineer(eng, t, state) });
    list.sort((p, q) => p.d - q.d);
    for (const item of list) item.fn();

    if (f.beacon) drawBeacon(targetPos(f.beacon, state), t);
    drawEffects();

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
      for (const n of AST.nodes) if (!state.expedition?.mined.includes(n.id)) test(n, { type: 'node', id: n.id }, 40);
      test(AST.egg, { type: 'egg', id: 'egg' }, 50);
      test(AST.pod, { type: 'pod', id: 'pod' }, 56, 30);
    } else {
    for (const d of liveDebris(state)) test(d, { type: 'debris', id: d.id }, d.big ? 40 : 30);
    for (const m of MACHINES) if (machineActive(state, m)) test(m, { type: 'machine', id: m.id }, m.kind === 'comms' ? 64 : m.kind === 'pad' ? 44 : 52);
    for (const d of DOORS) if (!isDoorOpen(state, d)) test(d, { type: 'door', id: d.id }, 34, 30);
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
  function drawCapsule(x,y,on,t,scale){
    if(!artVisible({x,y},115))return;
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
    const ink=equipmentInk,light=on?'#79efd9':'#dc7869';
    const hull=eqMetal(-25,-56,50,53,on?'#fff4dc':'#c1c3b8',on?'#dfdfcf':'#8c9b9b',on?'#8299a0':'#4d6571');
    const side=eqMetal(-27,-39,54,36,'#718997','#405c6b','#233847');
    ellipse(0,5,30,11,'#020810b3');
    // Landing gear, shock absorbers and magnetic feet.
    for(const [lx,ly,attachX] of [[-24,2,-15],[24,2,15],[0,9,0]]){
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
    if(!artVisible(p,80))return;
    ctx.save();ctx.translate(p.x,p.y);
    if(!built){
      const pulse=.5+.5*Math.sin(t*.005+m.x);
      diamond(0,0,TW*.80,TH*.80,'#27323a','#cda368',1.2);
      diamond(0,0,TW*.59,TH*.59,'#172631','#6c8290',1);
      for(const x of [-15,15])ellipse(x,0,2.1,1.4,'#d3ac71','#24323d',.7);
      ctx.save();ctx.globalAlpha=.3+pulse*.5;
      diamond(0,0,TW*.42,TH*.42,null,'#ffcf6e',1.1);ctx.restore();
      ctx.restore();return;
    }
    const lvl=state.turretLevels[m.id]||1,c=eqBase(34,9,true),charge=lvl>1?'#ffd38c':'#7ff3ff';
    eqRect(-6,-25,12,15,2,c.left,c.edge);ellipse(0,-25,13,6,c.top,equipmentInk,1);
    for(const x of [-10,10]){
      eqRect(x-3,-37,6,13,1.8,c.right,c.edge);
      eqRect(x-3.5,-36,7,4,1,lvl>1?'#c99554':c.accent);line(x,-34,x*.70,-32,c.edge,2);
    }
    const g=ctx.createRadialGradient(0,-32,1,0,-32,11);
    g.addColorStop(0,lvl>1?'#fff4ca':'#f0ffff');g.addColorStop(1,lvl>1?'#ab7336':'#287d8f');
    glow(charge,8+3*Math.sin(t*.009),()=>ellipse(0,-32,7,8,g,equipmentInk,1));
    for(let i=-1;i<=1;i++)ellipse(0,-32+i*4,8,2.3,null,'#233a47',.9);
    if(lvl>1)for(const x of [-10,10])ellipse(x,-15,2,1.7,charge);
    statusLight(0,-5,true,t);ctx.restore();
  }
  function drawMite(pos, mite, t) {
    const q = project(pos.x, pos.y);
    ctx.save(); ctx.translate(q.x, q.y); ctx.scale(1.3, 1.3);
    const p = { x: 0, y: 0 };
    const wob = Math.sin(t * 0.03 + mite.id) * 1.5;
    ellipse(p.x, p.y + 2, 9, 4, '#0007');
    for (let i = -1; i <= 1; i++) {
      line(p.x - 4, p.y - 4 + i * 2, p.x - 10, p.y + i * 3 + wob * (i % 2 ? 1 : -1), '#2a1638', 1.6);
      line(p.x + 4, p.y - 4 + i * 2, p.x + 10, p.y + i * 3 - wob * (i % 2 ? 1 : -1), '#2a1638', 1.6);
    }
    ellipse(p.x, p.y - 5, 7.5, 5.5, '#4a2a62', '#1a0d24', 1.2);
    ellipse(p.x - 1.5, p.y - 7, 3, 1.6, '#7a4aa2');
    glow('#ff4d6d', 6, () => { ellipse(p.x - 3, p.y - 3, 1.3, 1.3, '#ff6b88'); ellipse(p.x + 3, p.y - 3, 1.3, 1.3, '#ff6b88'); });
    if (mite.hp < mite.max) {
      ctx.fillStyle = '#000a'; ctx.fillRect(p.x - 8, p.y - 16, 16, 3);
      ctx.fillStyle = '#ff6b88'; ctx.fillRect(p.x - 8, p.y - 16, 16 * mite.hp / mite.max, 3);
    }
    ctx.restore();
  }
  function drawBreach(t, active) {
    const p = project(BREACH.x, BREACH.y);
    const pulse = 0.5 + 0.5 * Math.sin(t * (active ? 0.012 : 0.004));
    const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 34);
    g.addColorStop(0, `rgba(160,80,255,${0.35 + pulse * 0.3})`); g.addColorStop(1, 'rgba(160,80,255,0)');
    ctx.fillStyle = g; ctx.fillRect(p.x - 40, p.y - 30, 80, 60);
    ellipse(p.x, p.y, 16, 7, '#05020a', '#8a4ad0', 1.4);
    for (const [dx, dy] of [[-22, -4], [20, -6], [-14, 9], [16, 8]]) line(p.x, p.y, p.x + dx, p.y + dy, '#8a4ad099', 1.2);
  }
  function drawShield(state, t) {
    const p = project(EGG_SPOT.x, EGG_SPOT.y);
    const k = state.eggShield / EGG_SHIELD;
    const hit = eggFlash > 0;
    ctx.globalAlpha = 0.25 + 0.35 * k + (hit ? 0.4 : 0);
    ellipse(p.x, p.y - 14, 26, 30, hit ? '#ff4d6d33' : '#7ff3ff14', hit ? '#ff6b88' : '#9ff7ff', 1.6 + (hit ? 1 : 0));
    ctx.globalAlpha = 1;
    if (state.swarm || k < 1) badge(p.x, p.y - 54, `⛨ ${state.eggShield}/${EGG_SHIELD}`, k > 0.4 ? '#9ff7ff' : '#ff8f8b');
  }

  // ---------- Asteroid ----------
  const rockHash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;
  function drawCrystal(x, y, s, color = '#a77bff') {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    const shards = [[-10, 0, 7, 30, -0.25], [0, 2, 9, 42, 0.05], [11, 0, 7, 26, 0.3]];
    for (const [sx, sy, w, h, rot] of shards) {
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(rot);
      poly([[0, 0], [-w / 2, -h * 0.25], [0, -h], [w / 2, -h * 0.25]], color, '#ffffffaa', 1);
      poly([[0, 0], [0, -h], [w / 2, -h * 0.25]], '#ffffff33');
      ctx.restore();
    }
    ctx.restore();
  }
  function drawEgg(p, t, onStation = false) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.004);
    if (!onStation) box(p.x, p.y, 40, 14, '#6e5a7d', '#4a3d58', '#3b3047', '#0006');
    const baseY = onStation ? p.y - 2 : p.y - 14;
    const halo = ctx.createRadialGradient(p.x, baseY - 16, 2, p.x, baseY - 16, 46);
    halo.addColorStop(0, `rgba(190,140,255,${0.35 + pulse * 0.25})`); halo.addColorStop(1, 'rgba(190,140,255,0)');
    ctx.fillStyle = halo; ctx.fillRect(p.x - 50, baseY - 66, 100, 100);
    const g = ctx.createRadialGradient(p.x - 4, baseY - 22, 2, p.x, baseY - 14, 18);
    g.addColorStop(0, '#fff4ff'); g.addColorStop(0.5, '#d7b8ff'); g.addColorStop(1, '#7a52b8');
    ctx.beginPath(); ctx.ellipse(p.x, baseY - 14, 10, 14, 0, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#3d2a5c'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.globalAlpha = 0.4 + pulse * 0.5;
    line(p.x - 4, baseY - 20, p.x + 2, baseY - 12, '#f7e8ff', 1.4); line(p.x + 2, baseY - 12, p.x - 1, baseY - 6, '#f7e8ff', 1.4);
    ctx.globalAlpha = 1;
  }
  function drawAsteroidScene(f, pp) {
    const { state, eng, t } = f;
    const a = anchor();
    const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
    ctx.setTransform(zoom, 0, 0, zoom, a.x - cam.x * zoom + sx * dpr, a.y - cam.y * zoom + sy * dpr);
    // Ground: rock tiles, with a cliff face wherever the edge drops into space
    for (let sum = 0; sum < AST_W + AST_H; sum++) for (let y = 0; y < AST_H; y++) {
      const x = sum - y;
      if (astTileAt(x, y) !== FLOOR) continue;
      const p = project(x, y), h = rockHash(x, y);
      const shade = (h % 5) / 40;
      const edgeL = astTileAt(x, y + 1) !== FLOOR, edgeR = astTileAt(x + 1, y) !== FLOOR;
      if (edgeL) poly([[p.x - TW / 2, p.y], [p.x, p.y + TH / 2], [p.x, p.y + TH / 2 + 26], [p.x - TW / 2, p.y + 18]], '#2b2433', '#00000055');
      if (edgeR) poly([[p.x, p.y + TH / 2], [p.x + TW / 2, p.y], [p.x + TW / 2, p.y + 18], [p.x, p.y + TH / 2 + 26]], '#211b29', '#00000055');
      diamond(p.x, p.y, TW, TH, mix('#5a4e60', '#7b6c7d', shade * 4), '#3e3446', 1);
      if (h % 3 === 0) ellipse(p.x + (h % 11) - 5, p.y + (h % 5) - 2, 7, 3.2, '#4a3f50', '#8a7a8a55', 1);
      if (h % 7 === 0) ellipse(p.x - 10, p.y + 3, 2, 1, '#9a8a9a');
    }
    if (f.selection) drawSelection(f.selection, t, state);
    drawRoute(eng, t);
    const list = [];
    for (const b of AST.boulders) list.push({ d: b.x + b.y, fn: () => {
      const p = project(b.x, b.y), h = rockHash(b.x, b.y);
      ellipse(p.x, p.y + 4, 28, 11, '#0006');
      poly([[p.x - 26, p.y], [p.x - 18, p.y - 26 - h % 8], [p.x + 2, p.y - 36], [p.x + 22, p.y - 22], [p.x + 26, p.y], [p.x + 4, p.y + 12]], '#6b5d6e', '#3a3040', 1.5);
      poly([[p.x + 2, p.y - 36], [p.x + 22, p.y - 22], [p.x + 26, p.y], [p.x + 4, p.y + 12]], '#00000033');
    } });
    for (const n of AST.nodes) list.push({ d: n.x + n.y, fn: () => {
      const p = project(n.x, n.y);
      if (state.expedition?.mined.includes(n.id)) { ellipse(p.x, p.y, 14, 6, '#3d3346', '#8a6fb055', 1); return; }
      ellipse(p.x, p.y + 4, 20, 8, '#0006');
      glow('#b98cff', 14 + 6 * Math.sin(t * 0.004 + n.x), () => drawCrystal(p.x, p.y, 0.8));
    } });
    list.push({ d: AST.egg.x + AST.egg.y, fn: () => {
      const p = project(AST.egg.x, AST.egg.y);
      if (state.flags.egg) box(p.x, p.y, 40, 14, '#6e5a7d', '#4a3d58', '#3b3047', '#0006');
      else drawEgg(p, t);
    } });
    list.push({ d: AST.pod.x + AST.pod.y, fn: () => { const p = project(AST.pod.x, AST.pod.y); drawCapsule(p.x, p.y, true, t, 1); } });
    list.push({ d: eng.x + eng.y + 0.05, fn: () => drawEngineer(eng, t, state) });
    list.sort((p, q) => p.d - q.d);
    for (const item of list) item.fn();
    if (f.beacon) drawBeacon(targetPos(f.beacon, state), t);
    drawEffects();
    // Low-oxygen warning: a red pulse at the screen edges
    const o2 = state.expedition?.o2 ?? 99;
    if (o2 < 20) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const k2 = (0.25 + 0.25 * Math.sin(t * 0.01)) * (1 - o2 / 20 * 0.6);
      const g = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.75);
      g.addColorStop(0, 'rgba(255,40,40,0)'); g.addColorStop(1, `rgba(255,40,40,${k2})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    }
    if (f.beacon) drawOffscreenArrow(targetPos(f.beacon, state), t);
  }

  /** Client (CSS px) position of a tile, used by automated tests. */
  function toClient(x, y) {
    const p = project(x, y), s = worldToScreen(p.x, p.y), r = canvas.getBoundingClientRect();
    return { x: r.left + s.x / dpr, y: r.top + s.y / dpr };
  }

  return { resize, draw, pick, toClient, snap: () => { cam.ready = false; }, fx: { burst, floater, ring, spark, addShake, zap, hitEgg } };
}
