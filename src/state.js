// Game state shape, saving and loading. No DOM access (storage is injected).
import { SPAWN, DEBRIS, MACHINES, DOORS } from './data.js';
import { passable } from './map.js';

export const SAVE_KEY = 'hollow-orbit-save-v3';
export const STATE_VERSION = 3;

export function newState(now = Date.now()) {
  return {
    version: STATE_VERSION,
    scrap: 0,
    parts: 0,
    cleared: [],          // debris ids already salvaged
    doors: {},            // door id -> true once opened
    machines: {},         // machine id -> true once restored
    flags: {},            // story / unlock flags
    hopper: 0,            // scrap waiting in the recycler
    hopperTimer: 0,
    craft: { queue: 0, progress: 0 },
    player: { ...SPAWN },
    introSeen: false,
    completeSeen: false,
    savedAt: now,
  };
}

const ids = list => new Set(list.map(i => i.id));
const DEBRIS_IDS = ids(DEBRIS), MACHINE_IDS = ids(MACHINES), DOOR_IDS = ids(DOORS);
const nonNegInt = (v, fallback = 0) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback);

/** Validates untrusted saved data and fills in anything missing. */
export function sanitize(raw, now = Date.now()) {
  const s = newState(now);
  if (!raw || typeof raw !== 'object' || raw.version !== STATE_VERSION) return s;
  s.scrap = nonNegInt(raw.scrap);
  s.parts = nonNegInt(raw.parts);
  s.cleared = Array.isArray(raw.cleared) ? [...new Set(raw.cleared.filter(id => DEBRIS_IDS.has(id)))] : [];
  for (const [key, set, target] of [['doors', DOOR_IDS, s.doors], ['machines', MACHINE_IDS, s.machines]]) {
    if (raw[key] && typeof raw[key] === 'object') {
      for (const id of Object.keys(raw[key])) if (set.has(id) && raw[key][id] === true) target[id] = true;
    }
  }
  if (raw.flags && typeof raw.flags === 'object') {
    for (const [k, v] of Object.entries(raw.flags)) if (v === true) s.flags[k] = true;
  }
  s.hopper = nonNegInt(raw.hopper);
  s.hopperTimer = Number.isFinite(raw.hopperTimer) && raw.hopperTimer >= 0 ? raw.hopperTimer : 0;
  if (raw.craft && typeof raw.craft === 'object') {
    s.craft.queue = nonNegInt(raw.craft.queue);
    s.craft.progress = Number.isFinite(raw.craft.progress) && raw.craft.progress >= 0 ? raw.craft.progress : 0;
  }
  s.introSeen = raw.introSeen === true;
  s.completeSeen = raw.completeSeen === true;
  s.savedAt = Number.isFinite(raw.savedAt) ? raw.savedAt : now;
  if (raw.player && passable(s, raw.player.x, raw.player.y)) s.player = { x: raw.player.x, y: raw.player.y };
  return s;
}

export function load(storage, now = Date.now()) {
  try {
    const text = storage && storage.getItem(SAVE_KEY);
    return text ? sanitize(JSON.parse(text), now) : newState(now);
  } catch (_) {
    return newState(now);
  }
}

export function save(storage, state, now = Date.now()) {
  state.savedAt = now;
  try { storage && storage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (_) { /* private mode etc. */ }
}

export function clear(storage) {
  try {
    storage && storage.removeItem(SAVE_KEY);
    // Older prototype saves are no longer compatible; tidy them up.
    storage && storage.removeItem('hollow-orbit-save-v1');
  } catch (_) { /* ignore */ }
}
