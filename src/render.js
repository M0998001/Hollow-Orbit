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

  function drawFloor(state, t) {
    for (let sum = 0; sum < MAP_W + MAP_H; sum++) {
      for (let y = 0; y < MAP_H; y++) {
        const x = sum - y;
        if (x < 0 || x >= MAP_W) continue;
        const type = tileAt(x, y);
        if (type !== FLOOR && type !== DOOR) continue;
        const p = project(x, y);
        const L = tileLight(x, y), K = tileKnown(x, y);
        const alt = (x + y) % 2 === 0;
        const dark = mix(alt ? '#0c111d' : '#0e1420', alt ? '#1a2336' : '#1c2639', K);
        const lit = alt ? '#2d4659' : '#314e62';
        diamond(p.x, p.y, TW, TH, mix(dark, lit, L), mix('#141b2a', '#456178', Math.max(L, K * 0.4)), 1);
        if (L > 0.05 || K > 0.5) diamond(p.x, p.y, TW - 18, TH - 9, null, mix('#1a2336', '#6f95a8', L * 0.25), 1);
      }
    }
    // Emergency glow around the reactor while the station is dark
    if (!isRestored(state, 'reactor')) {
      const rp = project(9, 9);
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.003);
      const g = ctx.createRadialGradient(rp.x, rp.y, 10, rp.x, rp.y, 150);
      g.addColorStop(0, `rgba(255,90,80,${0.16 + pulse * 0.1})`); g.addColorStop(1, 'rgba(255,90,80,0)');
      ctx.fillStyle = g; ctx.fillRect(rp.x - 160, rp.y - 160, 320, 320);
    }
  }

  function isFloorish(x, y) { const t = tileAt(x, y); return t === FLOOR || t === DOOR; }

  function drawWall(x, y, playerRoom) {
    const p = project(x, y);
    const ahead = isFloorish(x + 1, y) || isFloorish(x, y + 1);
    const h = ahead ? WALL_H : SHORT_WALL_H;
    const behindRoom = roomAt(x - 1, y) || roomAt(x, y - 1);
    const fade = ahead && behindRoom && behindRoom === playerRoom;
    const L = tileLight(x, y), K = tileKnown(x, y);
    ctx.globalAlpha = fade ? 0.28 : 1;
    const top = mix(mix('#141a28', '#2a3550', K), '#5f7a93', L);
    box(p.x, p.y + TH / 2 - TH / 2, TW, h, top, mix(mix('#0b0f19', '#182236', K), '#2b3d55', L), mix(mix('#090c15', '#131b2d', K), '#22324a', L), mix('#0b1020', '#3e5670', L));
    if (L > 0.1 && ahead) {
      // Light strip along the wall top
      ctx.globalAlpha = (fade ? 0.28 : 1) * L;
      diamond(p.x, p.y - h, TW * 0.5, TH * 0.5, null, '#7ff3dc55', 1);
    }
    ctx.globalAlpha = 1;
  }

  const LOCK_COLORS = {
    power: ['#3a5784', '#2a3e60', '#7fb4ff'],
    flag: ['#3a5784', '#2a3e60', '#7fb4ff'],
    repair: ['#8a6431', '#5e4423', '#ffc46b'],
    future: ['#6b2c3c', '#4a1e2a', '#ff7a8a'],
  };
  function drawDoor(state, door, t, dt, playerRoom) {
    const p = project(door.x, door.y);
    const open = isDoorOpen(state, door);
    const a = doorAnim[door.id] ?? (open ? 1 : 0);
    doorAnim[door.id] = open ? Math.min(1, a + dt * 1.6) : 0;
    const k = doorAnim[door.id];
    const L = tileLight(door.x, door.y);
    const alongX = isFloorish(door.x - 1, door.y);
    const behindRoom = roomAt(door.x - 1, door.y) || roomAt(door.x, door.y - 1);
    const fade = behindRoom && behindRoom === playerRoom;
    ctx.globalAlpha = fade ? 0.35 : 1;
    // Posts
    const off = alongX ? [[0, -0.5], [0, 0.5]] : [[-0.5, 0], [0.5, 0]];
    const posts = off.map(([dx, dy]) => project(door.x + dx, door.y + dy));
    const postColor = mix('#1f2a40', '#6c8aa6', L);
    if (k < 1) {
      const h = WALL_H * (1 - k);
      const [top, side, accent] = LOCK_COLORS[door.lock.type] || LOCK_COLORS.power;
      box(p.x, p.y, TW * 0.92, h, top, side, mix(side, '#000000', 0.3), '#00000055');
      if (k === 0) {
        // Lock light
        const pulse = 0.5 + 0.5 * Math.sin(t * 0.004 + door.x);
        glow(accent, 10 + pulse * 8, () => ellipse(p.x, p.y - h - 1, 4, 2.2, accent));
      }
    }
    for (const pp of posts) {
      poly([[pp.x - 3, pp.y], [pp.x + 3, pp.y], [pp.x + 3, pp.y - WALL_H - 4], [pp.x - 3, pp.y - WALL_H - 4]], postColor, '#0008');
    }
    line(posts[0].x, posts[0].y - WALL_H - 4, posts[1].x, posts[1].y - WALL_H - 4, postColor, 4);
    if (open && L > 0.2) line(posts[0].x, posts[0].y - WALL_H - 4, posts[1].x, posts[1].y - WALL_H - 4, '#7ff3dc88', 1.5);
    ctx.globalAlpha = 1;
  }

  // ---------- objects ----------
  function drawDebris(d, t) {
    const p = project(d.x, d.y);
    const s = d.big ? 0.95 : 0.7;
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(s, s);
    ellipse(0, 9, 26, 10, '#03081299');
    poly([[-24, 2], [-10, -7], [2, -2], [-7, 10]], '#778da3', '#c2d4db', 1.5);
    poly([[-5, 7], [10, -17], [25, -12], [19, 9]], '#455970', '#8daabd', 1.5);
    poly([[-5, -14], [6, -24], [14, -8]], '#8f685b', '#e3a789', 1.5);
    if (d.big) poly([[-28, -4], [-18, -26], [-6, -20], [-12, 0]], '#5d6f86', '#9fb6c8', 1.5);
    const spark = 1.6 + 1.6 * Math.sin(t * 0.006 + d.x * 3 + d.y);
    glow('#f8ca83', 12, () => ellipse(18, -22, spark, spark, '#ffe2a3'));
    ctx.restore();
  }

  function drawReactor(state, t) {
    const on = isRestored(state, 'reactor');
    const p = project(9, 9);
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.003);
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(0.8, 0.8);
    ellipse(0, 12, 38, 15, '#040b1b99');
    ellipse(0, 6, 31, 15, '#152942');
    ellipse(0, 4, 26, 12, on ? '#32a99b' : '#723f49');
    glow(on ? '#6cffd6' : '#ff766b', on ? 22 + pulse * 16 : 10 + pulse * 8, () => ellipse(0, -18, 20, 20, on ? '#58f6cf' : '#c85a5e'));
    ellipse(0, -21, 11, 12, on ? '#a4ffe5' : '#f0a58a');
    poly([[-30, 3], [-20, -26], [-15, -26], [-22, 5]], '#5f7189', '#a6c4d5');
    poly([[30, 3], [20, -26], [15, -26], [22, 5]], '#5f7189', '#a6c4d5');
    if (on) {
      ctx.globalAlpha = 0.5;
      const r = 22 + ((t * 0.02) % 14);
      ellipse(0, -18, r, r, null, '#7fffe0', 1.2);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function statusLight(x, y, on, t) {
    const c = on ? '#6dffd9' : '#ff6f6f';
    const blink = on ? 1 : 0.4 + 0.6 * (Math.sin(t * 0.006) > 0 ? 1 : 0);
    ctx.globalAlpha = blink;
    glow(c, 8, () => ellipse(x, y, 2.6, 2.6, c));
    ctx.globalAlpha = 1;
  }

  function drawRecycler(state, m, t) {
    const on = isRestored(state, m.id);
    const p = project(m.x, m.y);
    ellipse(p.x, p.y + 4, 26, 11, '#03081299');
    box(p.x, p.y, 46, 22, on ? '#4f6a7e' : '#3b4656', on ? '#2c3e52' : '#232c3b', on ? '#22303f' : '#1b222e', '#0007');
    // hopper
    poly([[p.x - 15, p.y - 22], [p.x + 15, p.y - 22], [p.x + 10, p.y - 36], [p.x - 10, p.y - 36]], on ? '#6b8396' : '#4a5566', '#0007');
    if (on && state.hopper > 0) {
      const f = Math.min(1, state.hopper / hopperCap(state));
      poly([[p.x - 9, p.y - 34], [p.x + 9, p.y - 34], [p.x + 9 - 2 * (1 - f), p.y - 34 + 10 * f], [p.x - 9 + 2 * (1 - f), p.y - 34 + 10 * f]], '#ffd38a');
    }
    // gear
    ctx.save(); ctx.translate(p.x - 11, p.y - 6); ctx.scale(1, 0.75);
    ctx.rotate(on ? t * 0.003 : 0);
    for (let i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); ctx.fillStyle = on ? '#9fb7c7' : '#5a6474'; ctx.fillRect(-1.5, -8, 3, 4); }
    ellipse(0, 0, 5.5, 5.5, on ? '#9fb7c7' : '#5a6474');
    ctx.restore();
    statusLight(p.x + 12, p.y - 12, on, t);
    if (on && state.hopper > 0) badge(p.x, p.y - 50, `⬡ ${state.hopper}`, state.hopper >= hopperCap(state) ? '#ffcf7a' : '#ffe6b8');
  }

  function drawFabricator(state, m, t) {
    const on = isRestored(state, m.id);
    const busy = on && state.craft.queue > 0;
    const p = project(m.x, m.y);
    ellipse(p.x, p.y + 4, 28, 12, '#03081299');
    box(p.x, p.y, 50, 16, on ? '#55708a' : '#3b4656', on ? '#2e4258' : '#232c3b', on ? '#24344a' : '#1b222e', '#0007');
    diamond(p.x, p.y - 16, 30, 15, on ? '#1d3b46' : '#262e3b');
    // arm
    const swing = busy ? Math.sin(t * 0.012) * 6 : 0;
    const bx = p.x + 16, by = p.y - 16;
    const ex = p.x + 8 + swing, ey = p.y - 42;
    const nx = p.x + swing * 0.6, ny = p.y - 26;
    line(bx, by, bx, by - 22, on ? '#a9c1d1' : '#5f6a7a', 4);
    line(bx, by - 22, ex, ey, on ? '#a9c1d1' : '#5f6a7a', 3.5);
    line(ex, ey, nx, ny, on ? '#a9c1d1' : '#5f6a7a', 3);
    if (busy) {
      glow('#9ff', 12, () => ellipse(nx, ny + 2, 2.5, 2.5, '#dfffff'));
      if (Math.random() < 0.3) spark(nx, ny + 2, '#bff');
      // progress ring
      const prog = state.craft.progress / CRAFT_TIME;
      ctx.beginPath(); ctx.arc(p.x, p.y - 62, 9, 0, Math.PI * 2); ctx.strokeStyle = '#0009'; ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath(); ctx.arc(p.x, p.y - 62, 9, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); ctx.strokeStyle = '#8ff5e1'; ctx.lineWidth = 3; ctx.stroke();
      ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#dffcf6';
      ctx.fillText(String(state.craft.queue), p.x, p.y - 59);
    }
    statusLight(p.x - 14, p.y - 6, on, t);
  }

  function drawLocker(state, m, t) {
    const open = isRestored(state, m.id);
    const p = project(m.x, m.y);
    ellipse(p.x, p.y + 3, 18, 8, '#03081299');
    box(p.x, p.y, 30, 44, '#4e5d70', '#2d394a', '#253040', '#0007');
    if (open) poly([[p.x - 15, p.y - 2], [p.x - 25, p.y - 8], [p.x - 25, p.y - 50], [p.x - 15, p.y - 44]], '#3c4a5c', '#0007');
    else { line(p.x - 7, p.y - 30, p.x - 7, p.y - 20, '#9fb2c4', 2); statusLight(p.x + 8, p.y - 34, false, t); }
  }

  function drawSolarConsole(state, m, t) {
    const on = isRestored(state, m.id);
    const p = project(m.x, m.y);
    ellipse(p.x, p.y + 3, 20, 9, '#03081299');
    box(p.x, p.y, 34, 18, '#4c6075', '#2b394b', '#222e3e', '#0007');
    poly([[p.x - 12, p.y - 20], [p.x + 4, p.y - 28], [p.x + 4, p.y - 42], [p.x - 12, p.y - 34]], on ? '#2bc3b0' : '#3d2d3c', '#0009');
    if (on) line(p.x - 9, p.y - 31, p.x + 1, p.y - 36, '#c2fff3', 1.5);
    statusLight(p.x + 9, p.y - 14, on, t);
  }

  function drawSolarPanels(state, t) {
    const on = isRestored(state, 'solar');
    for (let y = 7; y <= 12; y += 1) {
      const p = project(20.6, y), q = project(22.4, y);
      line(p.x, p.y, q.x, q.y, '#3a4a60', 2);
    }
    for (let i = 0; i < 6; i++) {
      const y = 7 + i;
      const c = project(21.5, y);
      if (on) {
        const shimmer = 0.5 + 0.5 * Math.sin(t * 0.002 + i);
        diamond(c.x, c.y - 10, TW * 1.5, TH * 0.75, mix('#1d3f78', '#3c74c2', shimmer), '#8fb6ff', 1);
        line(c.x - TW * 0.37, c.y - 10, c.x + TW * 0.37, c.y - 10, '#9cc2ff44', 1);
      } else {
        poly([[c.x - 6, c.y - 4], [c.x + 6, c.y - 4], [c.x + 6, c.y - 22], [c.x - 6, c.y - 22]], '#25324a', '#45587a');
      }
    }
  }

  function drawComms(state, m, t) {
    const on = isRestored(state, m.id);
    const p = project(m.x, m.y);
    ellipse(p.x, p.y + 3, 22, 9, '#03081299');
    box(p.x, p.y, 34, 12, '#4c6075', '#2b394b', '#222e3e', '#0007');
    line(p.x, p.y - 12, p.x, p.y - 34, '#8ea6ba', 4);
    const turn = on ? Math.sin(t * 0.0006) : 0.6;
    ctx.save(); ctx.translate(p.x, p.y - 42); ctx.rotate(-0.5 + turn * 0.15);
    ellipse(0, 0, 22 * (0.75 + 0.25 * Math.abs(Math.cos(turn))), 12, on ? '#c9d9e6' : '#6b7787', '#1b2533', 1.5);
    ellipse(0, 0, 13, 7, on ? '#a7bccb' : '#596473');
    line(0, 0, 0, -16, '#c9d9e6', 1.5);
    ctx.restore();
    if (on) {
      const k = (t * 0.0008) % 1;
      ctx.globalAlpha = 1 - k;
      ellipse(p.x, p.y - 58, 10 + k * 40, 5 + k * 20, null, '#8ff5e1', 1.5);
      ctx.globalAlpha = 1;
    }
    statusLight(p.x + 10, p.y - 8, on, t);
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

  // The engineer: a chunky, readable astronaut with front and back views,
  // arm swing, a lit chest panel and a reflective visor.
  function drawEngineer(eng, t) {
    const p = project(eng.x, eng.y);
    const walking = eng.path.length > 0;
    const working = Boolean(eng.work);
    // eng.turn eases between -1 (facing screen-left) and 1 (screen-right), so turns look like turns, not flips.
    const f = eng.turn ?? eng.facing, back = eng.back && !working;
    const cycle = (eng.stride ?? t * 0.016);
    const bob = walking ? Math.abs(Math.cos(cycle)) * 1.8 : Math.sin(t * 0.0022) * 0.7;
    const step = walking ? Math.sin(cycle) : 0;
    // Screen direction of travel in this 3/4 view: diagonal, toward the camera unless walking away.
    const fwdX = f * 0.9, fwdY = back ? -0.5 : 0.5;
    const S = 1.12;
    const outline = '#1b2738';
    ctx.save(); ctx.translate(p.x, p.y);
    // Tile ring + soft shadow
    glow('#6affde', 10, () => ellipse(0, 4, 18, 8.5, null, '#7cfbe0aa', 1.4));
    ellipse(0, 4, 12, 5, '#02080fcc');
    ctx.scale(S, S);
    ctx.translate(0, -bob);
    if (walking) ctx.rotate(f * 0.05); // slight lean into the walk

    const suit = (x, y, w, h) => {
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#e6eef5'); g.addColorStop(1, '#b8c7d6');
      return g;
    };
    const limb = (x1, y1, x2, y2, w, color) => { ctx.lineCap = 'round'; line(x1, y1, x2, y2, outline, w + 2.4); line(x1, y1, x2, y2, color, w); };

    // Backpack behind the body (front view)
    if (!back) {
      ctx.beginPath(); ctx.roundRect(-10 - 2 * f, -33, 20, 21, 5); ctx.fillStyle = '#7d90a3'; ctx.fill(); ctx.strokeStyle = outline; ctx.lineWidth = 1.2; ctx.stroke();
    }
    // Legs and boots: each foot strides forward along the walking direction and lifts on the way through,
    // so the walk reads as stepping, not shuffling sideways. The far leg is drawn first.
    const hipW = 4 * (1 - 0.25 * Math.abs(f));
    const legs = [-1, 1].map(side => {
      const s = walking ? side * step : 0;
      const lift = walking ? Math.max(0, side * Math.cos(cycle)) * 2.6 : 0;
      return { side, hx: side * hipW, fx: side * hipW + fwdX * s * 4, fy: -2 + fwdY * s * 3 - lift, near: side * f >= 0 };
    }).sort((a, b) => (back ? b.near - a.near : a.near - b.near));
    for (const L of legs) {
      limb(L.hx, -13, L.fx, L.fy - 1, 6, L.near ? '#eef4f9' : '#c9d6e2');
      ctx.beginPath(); ctx.roundRect(L.fx - 4 + fwdX * 1.5, L.fy - 2, 8, 5, 2.5); ctx.fillStyle = '#3d4b5e'; ctx.fill();
      ctx.strokeStyle = outline; ctx.lineWidth = 1; ctx.stroke();
    }
    // Arms swing opposite the legs, along the direction of travel
    const armSwing = walking ? -step : 0;
    if (!working) limb(-8 * f, -28, -9 * f + fwdX * armSwing * 4, -17 + fwdY * armSwing * 3, 4.5, '#c7d4e0');
    // Torso
    ctx.beginPath(); ctx.roundRect(-10, -34, 20, 22, 7);
    ctx.fillStyle = suit(-10, -34, 20, 22); ctx.fill(); ctx.strokeStyle = outline; ctx.lineWidth = 1.3; ctx.stroke();
    // Belt
    ctx.fillStyle = '#4a5a6e'; ctx.fillRect(-10, -16.5, 20, 3);
    if (back) {
      // Life-support pack with twin tanks and a status light
      ctx.beginPath(); ctx.roundRect(-9, -33, 18, 19, 4); ctx.fillStyle = '#8193a6'; ctx.fill(); ctx.strokeStyle = outline; ctx.stroke();
      for (const x of [-4.5, 4.5]) { ctx.beginPath(); ctx.roundRect(x - 3, -31, 6, 15, 3); ctx.fillStyle = '#f0a24a'; ctx.fill(); ctx.strokeStyle = outline; ctx.lineWidth = 0.8; ctx.stroke(); }
      statusLight(0, -22, true, t);
    } else {
      // Chest panel with blinking lights
      ctx.beginPath(); ctx.roundRect(-5 + 2 * f, -29, 10, 7, 2); ctx.fillStyle = '#2b3a4e'; ctx.fill();
      const blink = Math.sin(t * 0.005) > 0;
      ellipse(-2 + 2 * f, -25.5, 1.4, 1.4, blink ? '#6dffd9' : '#2f7d6d');
      ellipse(2 + 2 * f, -25.5, 1.4, 1.4, blink ? '#8a5a2a' : '#ffb35c');
      // Shoulder stripe
      ctx.fillStyle = '#f0a24a'; ctx.fillRect(-10, -31, 4, 3); ctx.fillRect(6, -31, 4, 3);
    }
    // Near arm (in front); reaches toward the target while working
    if (working) {
      const reach = 15 + Math.sin(t * 0.03) * 2;
      limb(7 * f, -28, reach * f, -24, 4.8, '#f2f6fa');
      ellipse(reach * f + 1.5 * f, -24, 3, 3, '#f0a24a', outline, 1);
      // Cutting-tool spark
      if (Math.random() < 0.5) glow('#9ff', 8, () => ellipse(reach * f + 5 * f, -24 + (Math.random() - 0.5) * 3, 1.5, 1.5, '#e8ffff'));
    } else {
      const hx = 9 * f - fwdX * armSwing * 4, hy = -16 - fwdY * armSwing * 3;
      limb(8 * f, -28, hx, hy, 4.8, '#f2f6fa');
      ellipse(hx, hy + 1, 2.8, 2.8, '#f0a24a', outline, 1);
    }
    // Helmet
    const hg = ctx.createRadialGradient(-3, -47, 2, 0, -43, 13);
    hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.7, '#e3ebf2'); hg.addColorStop(1, '#a9b9c9');
    ellipse(0, -43, 11.5, 11, hg, outline, 1.4);
    // Neck ring
    ctx.beginPath(); ctx.ellipse(0, -33.5, 8, 2.6, 0, 0, Math.PI * 2); ctx.fillStyle = '#5c6d82'; ctx.fill();
    if (back) {
      line(-8, -43, 8, -43, '#f0a24a', 2.2);
    } else {
      // Visor: gold-teal reflective glass with a highlight
      const vg = ctx.createLinearGradient(-6 + 3 * f, -49, 6 + 3 * f, -37);
      vg.addColorStop(0, '#53d6e8'); vg.addColorStop(0.55, '#1c5a7a'); vg.addColorStop(1, '#0e2b44');
      ctx.beginPath(); ctx.ellipse(3 * f, -43, 8, 6.4, 0, 0, Math.PI * 2);
      ctx.fillStyle = vg; ctx.fill(); ctx.strokeStyle = '#d9a64e'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(3 * f - 2.5, -45.5, 3, 1.5, -0.4, 0, Math.PI * 2); ctx.fillStyle = '#e9fdffcc'; ctx.fill();
    }
    // Antenna with beacon
    line(-6 * f, -52, -7.5 * f, -59, '#9fb2c4', 1.3);
    statusLight(-7.5 * f, -60, true, t);
    ctx.restore();
  }

  function drawDock(state, m, t) {
    const on = isRestored(state, m.id);
    const p = project(m.x, m.y);
    ellipse(p.x, p.y + 4, 30, 13, '#03081299');
    box(p.x, p.y, 54, 10, on ? '#4f6a7e' : '#333e4f', on ? '#2c3e52' : '#202938', on ? '#22303f' : '#19202c', '#0007');
    for (let i = 0; i < 3; i++) {
      const cx = p.x - 14 + i * 14, cy = p.y - 12 + (i - 1) * -2;
      const filled = i < state.droneCount;
      ellipse(cx, cy, 6.5, 3.2, filled ? '#183847' : '#1d2532', on ? (filled ? '#7ff3dc' : '#4a6178') : '#3a4658', 1.2);
    }
    statusLight(p.x + 20, p.y - 8, on, t);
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
    list.push({ d: eng.x + eng.y + 0.05, fn: () => drawEngineer(eng, t) });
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
  function drawShuttle(state, m, t) {
    const on = isRestored(state, m.id);
    const p = project(m.x, m.y);
    diamond(p.x, p.y, TW * 1.1, TH * 1.1, '#1d2a3c', '#ffcf6e66', 1.5);
    if (state.scene === 'asteroid') return; // it's away on the asteroid
    drawCapsule(p.x, p.y, on, t, 1);
  }
  /** The shuttle / landing pod: a stubby capsule on landing legs. */
  function drawCapsule(x, y, on, t, scale) {
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    ellipse(0, 4, 30, 12, '#03081299');
    for (const [lx, ly] of [[-18, 2], [18, 2], [0, 9]]) line(lx * 0.6, -14, lx, ly, '#8ea6ba', 2.5);
    const g = ctx.createLinearGradient(-20, -50, 20, -10);
    g.addColorStop(0, '#f2f6fa'); g.addColorStop(1, '#8fa3b6');
    ctx.beginPath(); ctx.moveTo(-20, -14); ctx.quadraticCurveTo(-22, -50, 0, -60); ctx.quadraticCurveTo(22, -50, 20, -14); ctx.closePath();
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#1b2738'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = '#f0a24a'; ctx.fillRect(-20, -22, 40, 4);
    ellipse(0, -40, 8, 7, on ? '#2bc3b0' : '#30394a', '#1b2738', 1.2);
    if (on) { ellipse(-2, -42, 3, 2, '#d8fff6'); glow('#ffb35c', 14, () => ellipse(0, -12, 9, 3, '#ffcf8a')); }
    statusLight(13, -30, on, t);
    ctx.restore();
  }
  function drawLab(state, m, t) {
    const on = isRestored(state, m.id);
    const p = project(m.x, m.y);
    ellipse(p.x, p.y + 3, 24, 10, '#03081299');
    box(p.x, p.y, 42, 18, '#55708a', '#2e4258', '#24344a', '#0007');
    poly([[p.x + 2, p.y - 20], [p.x + 16, p.y - 27], [p.x + 16, p.y - 41], [p.x + 2, p.y - 34]], on ? '#2a4f8a' : '#2f2a3c', '#0009');
    if (on && state.crystals > 0) glow('#c08bff', 12, () => drawCrystal(p.x - 8, p.y - 18, 0.45, '#b98cff'));
    statusLight(p.x - 12, p.y - 10, on, t);
  }

  // ---------- Defense ----------
  function drawPad(state, m, t) {
    const p = project(m.x, m.y);
    const built = isRestored(state, m.id);
    if (!built) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.005 + m.x);
      diamond(p.x, p.y, TW * 0.8, TH * 0.8, '#2a2a1a', '#ffcf6e', 1.5);
      ctx.globalAlpha = 0.3 + pulse * 0.5;
      diamond(p.x, p.y, TW * 0.55, TH * 0.55, null, '#ffcf6e', 1.2);
      ctx.globalAlpha = 1;
      return;
    }
    const lvl = state.turretLevels[m.id] || 1;
    ellipse(p.x, p.y + 3, 20, 9, '#03081299');
    box(p.x, p.y, 34, 10, '#4c6075', '#2b394b', '#222e3e', '#0007');
    line(p.x, p.y - 10, p.x, p.y - 24, '#8ea6ba', 5);
    // Head: a coil that glows while charging
    const g = ctx.createRadialGradient(p.x, p.y - 32, 1, p.x, p.y - 32, 11);
    g.addColorStop(0, lvl > 1 ? '#fff6c8' : '#e8ffff'); g.addColorStop(1, lvl > 1 ? '#c98a2a' : '#2a8a9a');
    glow(lvl > 1 ? '#ffd58a' : '#7ff3ff', 10 + 4 * Math.sin(t * 0.01), () => ellipse(p.x, p.y - 32, 8, 8, g, '#1b2738', 1.2));
    for (let i = -1; i <= 1; i++) ellipse(p.x, p.y - 32 + i * 4, 9.5, 2, null, '#1b2738aa', 1);
    if (lvl > 1) { ellipse(p.x - 11, p.y - 14, 2, 2, '#ffd58a'); ellipse(p.x + 11, p.y - 14, 2, 2, '#ffd58a'); }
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
    list.push({ d: eng.x + eng.y + 0.05, fn: () => drawEngineer(eng, t) });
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
