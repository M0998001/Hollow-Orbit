// Station grid: tiles, rooms, passability and pathfinding. No DOM access.
import { MAP_W, MAP_H, ROOMS, DOORS, MACHINES, DEBRIS, ASTEROID_MAP, CRYSTALS_PER_NODE } from './data.js';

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

// ---------- Asteroid ----------
export const AST_W = Math.max(...ASTEROID_MAP.map(r => r.length));
export const AST_H = ASTEROID_MAP.length;
const astTiles = new Uint8Array(AST_W * AST_H);
/** Objects on the asteroid, parsed from ASTEROID_MAP. */
export const AST = { nodes: [], boulders: [], egg: null, pod: null, spawn: null };
ASTEROID_MAP.forEach((row, y) => [...row].forEach((ch, x) => {
  if (ch === ' ') return;
  astTiles[y * AST_W + x] = FLOOR;
  if (ch === 'R') AST.boulders.push({ x, y });
  if (ch === 'C') AST.nodes.push({ id: `n${AST.nodes.length + 1}`, x, y, crystals: CRYSTALS_PER_NODE });
  if (ch === 'E') AST.egg = { x, y };
  if (ch === 'P') AST.pod = { x, y };
}));
AST.spawn = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => ({ x: AST.pod.x + dx, y: AST.pod.y + dy }))
  .find(t => ASTEROID_MAP[t.y]?.[t.x] === '.');

export function astTileAt(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < AST_W && y < AST_H ? astTiles[y * AST_W + x] : VOID;
}
export function astObjectAt(state, x, y) {
  if (AST.pod.x === x && AST.pod.y === y) return { type: 'pod', id: 'pod' };
  if (AST.egg.x === x && AST.egg.y === y) return { type: 'egg', id: 'egg' };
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

/** Breadth-first shortest path. Returns an array of tiles including start, or null. */
export function findPath(state, start, goal) {
  if (!passable(state, goal.x, goal.y)) return null;
  const key = (x, y) => y * 64 + x;
  const came = new Map([[key(start.x, start.y), null]]);
  const queue = [{ x: start.x, y: start.y, d: -1 }];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    if (cur.x === goal.x && cur.y === goal.y) {
      const path = [];
      for (let c = cur; c; c = came.get(key(c.x, c.y))) path.push({ x: c.x, y: c.y });
      return path.reverse();
    }
    // Keep going in the current direction first, so equal-length paths come out as straight runs
    // with few turns (zig-zag paths make the engineer flip left/right every tile).
    const order = cur.d < 0 ? [0, 1, 2, 3] : [cur.d, ...[0, 1, 2, 3].filter(i => i !== cur.d)];
    for (const i of order) {
      const [dx, dy] = DIRS[i];
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!came.has(key(nx, ny)) && passable(state, nx, ny)) {
        came.set(key(nx, ny), cur);
        queue.push({ x: nx, y: ny, d: i });
      }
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
