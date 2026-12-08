// Station grid: tiles, rooms, passability and pathfinding. No DOM access.
import { MAP_W, MAP_H, ROOMS, DOORS, MACHINES, DEBRIS, CRYSTALS_PER_NODE, VENT_PERIOD, HAZARD_PATH_COST } from './data.js';

export const VOID = 0, FLOOR = 1, WALL = 2, DOOR = 3;

const tiles = new Uint8Array(MAP_W * MAP_H);
const roomIds = new Array(MAP_W * MAP_H).fill(null);
const idx = (x, y) => y * MAP_W + x;

for (const room of ROOMS) {
  for (let y = room.y - 1; y <= room.y + room.h; y++) {
    for (let x = room.x - 1; x <= room.x + room.w; x++) {
      if (!inBounds(x, y)) continue;
      const inside = x >= room.x && x < room.x + room.w && y >= room.y && y < room.y + room.h;
      if (inside) { tiles[idx(x, y)] = FLOOR; roomIds[idx(x, y)] = room.id; }
      else if (tiles[idx(x, y)] !== FLOOR) tiles[idx(x, y)] = WALL;
    }
  }
}
for (const door of DOORS) tiles[idx(door.x, door.y)] = DOOR;

export function inBounds(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
}
export function tileAt(x, y) { return inBounds(x, y) ? tiles[idx(x, y)] : VOID; }
export function roomAt(x, y) { return inBounds(x, y) ? roomIds[idx(x, y)] : null; }
export function doorAt(x, y) { return DOORS.find(d => d.x === x && d.y === y) || null; }
export function machineAt(x, y) { return MACHINES.find(m => m.x === x && m.y === y) || null; }
/** Machines with `requires` only exist once that flag is set (e.g. turret pads). */
export const machineActive = (state, m) => !m.requires || Boolean(state.flags && state.flags[m.requires]);

/** The route mites crawl: walls, closed doors and machines block them; debris doesn't. */
export function mitePath(state, from, to) {
  const crawlable = { ...state, cleared: DEBRIS.map(d => d.id), spawned: [], scene: 'station' };
  return findPath(crawlable, from, to);
}
/** Static debris that hasn't been cleared, plus junk that has drifted in. */
export function liveDebris(state) {
  const fixed = DEBRIS.filter(d => !state.cleared.includes(d.id));
  return state.spawned && state.spawned.length ? fixed.concat(state.spawned) : fixed;
}
export function findDebris(state, id) {
  return DEBRIS.find(d => d.id === id) || (state && state.spawned ? state.spawned.find(d => d.id === id) : null) || null;
}
export function debrisAt(x, y, state) {
  return liveDebris(state).find(d => d.x === x && d.y === y) || null;
}

export function isDoorOpen(state, door) {
  return door.lock.type === 'open' || Boolean(state.doors[door.id]);
}

// ---------- Asteroid (procedurally generated per expedition) ----------
// The current expedition's layout lives in these live bindings. generateAsteroid() rebuilds them
// deterministically from a seed, so rules, renderer and tests all see the same map.
export let AST_W = 1, AST_H = 1;
let astTiles = new Uint8Array(1);
/** Objects on the current asteroid. hazards: { type: 'vent'|'rad', x, y, period?, phase? } */
export const AST = { nodes: [], boulders: [], hazards: [], egg: null, eggSpecies: null, pod: null, spawn: null, seed: 0, sector: 0 };

/** Small, fast, seedable PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const astFloor = (x, y) => x >= 0 && y >= 0 && x < AST_W && y < AST_H && astTiles[y * AST_W + x] === FLOOR;
/** Tiles reachable on foot from (sx, sy) given a set of blocked keys. */
function reach(sx, sy, blocked) {
  const seen = new Set([sy * AST_W + sx]), q = [[sx, sy]];
  for (let i = 0; i < q.length; i++) for (const [dx, dy] of N4) {
    const x = q[i][0] + dx, y = q[i][1] + dy, k = y * AST_W + x;
    if (!seen.has(k) && astFloor(x, y) && !blocked.has(k)) { seen.add(k); q.push([x, y]); }
  }
  return seen;
}

/**
 * Builds a new asteroid. Deeper sectors are larger, richer and more hazardous.
 * opts: { sector, egg: species id or null }
 */
export function generateAsteroid(seed, { sector = 0, egg = null } = {}) {
  const r = rng(seed);
  const ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  AST_W = 18 + Math.min(8, sector); AST_H = 13 + Math.min(5, Math.floor(sector / 2));
  astTiles = new Uint8Array(AST_W * AST_H);
  // Rock body: a union of random ellipses, roughened at the edge
  const blobs = Array.from({ length: 4 + ri(0, 3) }, () => ({
    x: ri(4, AST_W - 5), y: ri(3, AST_H - 4), rx: 2.5 + r() * (AST_W / 4), ry: 2 + r() * (AST_H / 3.2),
  }));
  for (let y = 1; y < AST_H - 1; y++) for (let x = 1; x < AST_W - 1; x++) {
    const v = blobs.reduce((m, b) => Math.max(m, 1 - ((x - b.x) / b.rx) ** 2 - ((y - b.y) / b.ry) ** 2), -1);
    if (v + (r() - 0.5) * 0.35 > 0) astTiles[y * AST_W + x] = FLOOR;
  }
  // Landing pod: the floor tile nearest the left edge of the biggest region
  let pod = null;
  for (let x = 0; x < AST_W && !pod; x++) for (let y = 0; y < AST_H; y++) {
    if (astFloor(x, y) && N4.filter(([dx, dy]) => astFloor(x + dx, y + dy)).length >= 2 && reach(x, y, new Set()).size > 40) { pod = { x, y }; break; }
  }
  if (!pod) return generateAsteroid(seed + 7919, { sector, egg }); // degenerate rock: reroll
  // Keep only the pod's connected region
  const main = reach(pod.x, pod.y, new Set());
  for (let k = 0; k < astTiles.length; k++) if (!main.has(k)) astTiles[k] = VOID;
  const spawn = N4.map(([dx, dy]) => ({ x: pod.x + dx, y: pod.y + dy })).find(t => astFloor(t.x, t.y));
  const key = t => t.y * AST_W + t.x;
  const blocked = new Set([key(pod)]);
  const used = new Set([key(pod), key(spawn)]);
  const free = () => [...main].filter(k => !used.has(k)).map(k => ({ x: k % AST_W, y: Math.floor(k / AST_W) }));
  const far = (t, d) => Math.abs(t.x - pod.x) + Math.abs(t.y - pod.y) >= d;
  /** Objects the engineer must be able to walk up to (nodes, the egg, the pod). */
  const needsAccess = [pod];
  /**
   * Place a blocking object only if every walkable tile stays connected and every
   * object that must be reachable still has an open side.
   */
  const placeBlocking = (cands, mustReach = false) => {
    const before = reach(spawn.x, spawn.y, blocked).size;
    for (let tries = 0; tries < 40 && cands.length; tries++) {
      const t = cands.splice(Math.floor(r() * cands.length), 1)[0];
      blocked.add(key(t));
      const R = reach(spawn.x, spawn.y, blocked);
      const open = o => N4.some(([dx, dy]) => R.has((o.y + dy) * AST_W + o.x + dx));
      if (R.size === before - 1 && needsAccess.every(open) && (!mustReach || open(t))) {
        used.add(key(t));
        if (mustReach) needsAccess.push(t);
        return t;
      }
      blocked.delete(key(t));
    }
    return null;
  };
  AST.nodes = []; AST.boulders = []; AST.hazards = [];
  AST.egg = null; AST.eggSpecies = egg;
  if (egg) {
    const cands = free().filter(t => far(t, Math.floor((AST_W + AST_H) / 3)));
    AST.egg = placeBlocking(cands.length ? cands : free(), true);
  }
  const nodeCount = Math.min(16, 7 + sector);
  for (let i = 0; i < nodeCount; i++) {
    const t = placeBlocking(free().filter(c => far(c, 3)), true);
    if (t) AST.nodes.push({ id: `n${i + 1}`, x: t.x, y: t.y, crystals: CRYSTALS_PER_NODE });
  }
  const boulderCount = Math.floor(main.size * 0.07);
  for (let i = 0; i < boulderCount; i++) { const t = placeBlocking(free().filter(c => far(c, 2))); if (t) AST.boulders.push(t); }
  // Hazards are walkable, so they never block; they just cost oxygen.
  const vents = Math.min(9, 2 + Math.floor(sector / 2) + ri(0, 1));
  for (let i = 0; i < vents; i++) {
    const c = free().filter(t => far(t, 3)); if (!c.length) break;
    const t = c[Math.floor(r() * c.length)]; used.add(key(t));
    AST.hazards.push({ type: 'vent', x: t.x, y: t.y, period: VENT_PERIOD[0] + r() * (VENT_PERIOD[1] - VENT_PERIOD[0]), phase: r() * 9 });
  }
  const pools = Math.min(5, Math.floor(sector / 2) + ri(0, 1));
  for (let i = 0; i < pools; i++) {
    const c = free().filter(t => far(t, 4)); if (!c.length) break;
    const seedTile = c[Math.floor(r() * c.length)];
    const patch = [seedTile, ...N4.map(([dx, dy]) => ({ x: seedTile.x + dx, y: seedTile.y + dy }))]
      .filter(t => astFloor(t.x, t.y) && !used.has(key(t))).slice(0, 2 + ri(0, 2));
    for (const t of patch) { used.add(key(t)); AST.hazards.push({ type: 'rad', x: t.x, y: t.y }); }
  }
  AST.pod = pod; AST.spawn = spawn; AST.seed = seed; AST.sector = sector;
  return AST;
}
// A default layout so the asteroid scene is never empty (e.g. before the first launch).
generateAsteroid(7, { sector: 0, egg: 'lumen' });

export function astTileAt(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < AST_W && y < AST_H ? astTiles[y * AST_W + x] : VOID;
}
export const hazardAt = (x, y) => AST.hazards.find(h => h.x === x && h.y === y) || null;
export function astObjectAt(state, x, y) {
  if (AST.pod.x === x && AST.pod.y === y) return { type: 'pod', id: 'pod' };
  if (AST.egg && AST.egg.x === x && AST.egg.y === y) return { type: 'egg', id: 'egg' };
  if (AST.boulders.some(b => b.x === x && b.y === y)) return { type: 'boulder' };
  const node = AST.nodes.find(n => n.x === x && n.y === y);
  if (node && !(state.expedition?.mined || []).includes(node.id)) return { type: 'node', id: node.id };
  return null;
}

/** Can the engineer stand on this tile right now? */
export function passable(state, x, y) {
  if (state.scene === 'asteroid') return astTileAt(x, y) === FLOOR && !astObjectAt(state, x, y);
  const t = tileAt(x, y);
  if (t === FLOOR) { const m = machineAt(x, y); return !(m && machineActive(state, m)) && !debrisAt(x, y, state); }
  if (t === DOOR) return isDoorOpen(state, doorAt(x, y));
  return false;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Cheapest path (Dijkstra). Each step costs 1, plus HAZARD_PATH_COST on asteroid hazards, plus a tiny
 * turn penalty so equal routes come out as straight runs. Returns tiles including start, or null.
 */
export function findPath(state, start, goal) {
  if (!passable(state, goal.x, goal.y)) return null;
  const key = (x, y) => y * 64 + x;
  const onRock = state.scene === 'asteroid';
  const dist = new Map([[key(start.x, start.y), 0]]), came = new Map([[key(start.x, start.y), null]]);
  const open = [{ x: start.x, y: start.y, d: -1, c: 0 }];
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].c < open[bi].c) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.c > dist.get(key(cur.x, cur.y))) continue;
    if (cur.x === goal.x && cur.y === goal.y) {
      const path = [];
      for (let c = { x: cur.x, y: cur.y }; c; c = came.get(key(c.x, c.y))) path.push({ x: c.x, y: c.y });
      return path.reverse();
    }
    for (let i = 0; i < 4; i++) {
      const [dx, dy] = DIRS[i];
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!passable(state, nx, ny)) continue;
      const step = 1 + (onRock && hazardAt(nx, ny) ? HAZARD_PATH_COST : 0) + (cur.d >= 0 && cur.d !== i ? 0.001 : 0);
      const c = cur.c + step, k = key(nx, ny);
      if (!dist.has(k) || c < dist.get(k)) { dist.set(k, c); came.set(k, { x: cur.x, y: cur.y }); open.push({ x: nx, y: ny, d: i, c }); }
    }
  }
  return null;
}

/** Shortest path to any tile next to a (blocked) target tile. */
export function pathToAdjacent(state, start, target) {
  let best = null;
  for (const [dx, dy] of DIRS) {
    const spot = { x: target.x + dx, y: target.y + dy };
    if (spot.x === start.x && spot.y === start.y) return [{ x: start.x, y: start.y }];
    const path = findPath(state, start, spot);
    if (path && (!best || path.length < best.length)) best = path;
  }
  return best;
}

export function isAdjacent(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
}
