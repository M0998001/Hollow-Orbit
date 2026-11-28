// Game state shape, saving and loading. No DOM access (storage is injected).
import { SPAWN, DEBRIS, MACHINES, DOORS, UPGRADE_TRACKS, EGG_SHIELD, SPECIES, HOPPER_CAP } from './data.js';
import { passable, tileAt, roomAt, machineAt, FLOOR, AST, generateAsteroid } from './map.js';
import { nodeYield, level } from './economy.js';

export const SAVE_KEY = 'hollow-orbit-save-v10';
export const STATE_VERSION = 10;
const OLD_KEYS = ['hollow-orbit-save-v9', 'hollow-orbit-save-v8', 'hollow-orbit-save-v7', 'hollow-orbit-save-v6', 'hollow-orbit-save-v5', 'hollow-orbit-save-v4', 'hollow-orbit-save-v3']; // older saves are upgraded in place

export function newState(now = Date.now()) {
  return {
    version: STATE_VERSION,
    scrap: 0,
    parts: 0,
    crystals: 0,
    upgrades: {},         // upgrade track id -> level
    scene: 'station',     // 'station' or 'asteroid'
    expedition: null,     // { o2, maxO2, mined: [node ids], haul } while on the asteroid
    stationPlayer: null,  // where the engineer stood before launching
    turretLevels: {},     // pad id -> 2 once upgraded
    swarmTimer: 0,        // seconds until the next swarm
    swarmCount: 0,        // swarms started (sets difficulty)
    swarmsCleared: 0,
    eggShield: EGG_SHIELD,
    lumenCool: 0,
    courierStage: 0,      // M-12 repairs completed (0-3)
    eggs: {},             // species id -> warmth, for eggs waiting in the nest
    hatched: {},          // species id -> true once hatched
    companion: null,      // the one active companion's species id
    garden: 0,            // crystals grown in the Crystal Garden's trays
    gardenTimer: 0,
    seedBase: Math.floor(Math.random() * 1e9), // per-save seed for procedural expeditions
    expeditionCount: 0,
    swarm: null,          // the active swarm (runtime only; not saved)
    cleared: [],          // debris ids already salvaged
    doors: {},            // door id -> true once opened
    machines: {},         // machine id -> true once restored
    flags: {},            // story / unlock flags
    hopper: 0,            // scrap waiting in the recycler
    hopperTimer: 0,
    craft: { queue: 0, progress: 0 },
    spawned: [],          // junk that drifted in after the signal: { id, x, y, scrap, big }
    driftTimer: 0,
    nextDebrisId: 1,
    droneCount: 0,
    drones: [],           // runtime drone bodies; rebuilt from droneCount on load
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
  if (!raw || typeof raw !== 'object' || ![3, 4, 5, 6, 7, 8, 9, STATE_VERSION].includes(raw.version)) return s;
  s.scrap = nonNegInt(raw.scrap);
  s.parts = nonNegInt(raw.parts);
  s.crystals = nonNegInt(raw.crystals);
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const t of UPGRADE_TRACKS) {
      const v = raw.upgrades[t.id];
      if (Number.isFinite(v) && v > 0) s.upgrades[t.id] = Math.min(t.max, Math.floor(v));
    }
    // Saves before 0.9 had three one-off upgrades; convert them to equivalent levels.
    const legacy = { tanks: ['oxygen', 2], thrusters: ['drones', 3], compressor: ['recycler', 2] };
    for (const [old, [track, lvl]] of Object.entries(legacy)) {
      if (raw.upgrades[old] === true) s.upgrades[track] = Math.max(s.upgrades[track] || 0, lvl);
    }
  }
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
  if (raw.turretLevels && typeof raw.turretLevels === 'object') {
    for (const m of MACHINES) if (m.kind === 'pad' && raw.turretLevels[m.id] === 2) s.turretLevels[m.id] = 2;
  }
  const speciesIds = new Set(SPECIES.map(x => x.id));
  if (raw.hatched && typeof raw.hatched === 'object') for (const id of Object.keys(raw.hatched)) if (speciesIds.has(id) && raw.hatched[id] === true) s.hatched[id] = true;
  if (raw.eggs && typeof raw.eggs === 'object') for (const id of Object.keys(raw.eggs)) if (speciesIds.has(id) && !s.hatched[id]) s.eggs[id] = Math.min(2, nonNegInt(raw.eggs[id]));
  // Saves before 1.0 had a single egg (Lumen) tracked by flags and eggWarmth.
  if (raw.flags && raw.flags.hatched === true) s.hatched.lumen = true;
  else if (raw.flags && raw.flags.egg === true && !('lumen' in s.eggs)) s.eggs.lumen = Math.min(2, nonNegInt(raw.eggWarmth));
  s.companion = speciesIds.has(raw.companion) && s.hatched[raw.companion] ? raw.companion : (s.hatched.lumen ? 'lumen' : Object.keys(s.hatched)[0] || null);
  s.garden = Math.min(40, nonNegInt(raw.garden));
  s.gardenTimer = Number.isFinite(raw.gardenTimer) && raw.gardenTimer >= 0 ? raw.gardenTimer : 0;
  if (Number.isFinite(raw.seedBase)) s.seedBase = Math.floor(raw.seedBase) >>> 0;
  s.expeditionCount = nonNegInt(raw.expeditionCount);
  s.courierStage = Math.min(3, nonNegInt(raw.courierStage));
  // No artificial ceiling (older builds clamped to 99); just a sanity bound against corrupt data.
  s.swarmCount = Math.min(1e6, nonNegInt(raw.swarmCount));
  s.swarmsCleared = Math.min(s.swarmCount, nonNegInt(raw.swarmsCleared));
  s.eggShield = Math.min(60, Math.max(1, nonNegInt(raw.eggShield, EGG_SHIELD)));
  // An interrupted swarm is abandoned; the next one arrives shortly after reopening.
  s.swarmTimer = Math.min(Number.isFinite(raw.swarmTimer) && raw.swarmTimer > 0 ? raw.swarmTimer : 30, 75);
  if (raw.swarm) s.swarmTimer = 30;
  s.droneCount = Math.min(3 + (s.upgrades.berths || 0), nonNegInt(raw.droneCount));
  if (s.machines.dock) s.droneCount = Math.max(1, s.droneCount);
  // Scrap that drones were carrying home when the game closed (the debris was already removed).
  s.scrap += recoverDroneCargo(s, raw.droneCargo);
  s.driftTimer = Number.isFinite(raw.driftTimer) && raw.driftTimer >= 0 ? raw.driftTimer : 0;
  s.nextDebrisId = Math.max(1, nonNegInt(raw.nextDebrisId, 1));
  if (Array.isArray(raw.spawned)) {
    for (const d of raw.spawned.slice(0, 12)) {
      if (!d || typeof d.id !== 'string' || !/^x\d+$/.test(d.id)) continue;
      if (tileAt(d.x, d.y) !== FLOOR || machineAt(d.x, d.y) || !roomAt(d.x, d.y)) continue;
      if (!passable(s, d.x, d.y)) continue; // also rejects duplicates and cleared-debris overlaps
      const scrap = Math.min(20, Math.max(1, nonNegInt(d.scrap, 1))); // up to 3 + the rank bonus
      s.spawned.push({ id: d.id, x: d.x, y: d.y, scrap, big: scrap >= 3 });
    }
  }
  s.introSeen = raw.introSeen === true;
  s.completeSeen = raw.completeSeen === true;
  s.savedAt = Number.isFinite(raw.savedAt) ? raw.savedAt : now;
  // Saves always reopen on the station. If the game closed mid-expedition, the shuttle
  // autopilots home and the crystals already mined are kept.
  let player = raw.player;
  if (raw.scene === 'asteroid') {
    s.crystals += recoverHaul(s, raw.expedition);
    player = raw.stationPlayer;
  }
  if (player && passable(s, player.x, player.y)) s.player = { x: player.x, y: player.y };
  return s;
}

export function load(storage, now = Date.now()) {
  try {
    let text = storage && storage.getItem(SAVE_KEY);
    for (const key of OLD_KEYS) if (!text && storage) text = storage.getItem(key);
    return text ? sanitize(JSON.parse(text), now) : newState(now);
  } catch (_) {
    return newState(now);
  }
}

export function save(storage, state, now = Date.now()) {
  state.savedAt = now;
  // Drone bodies are runtime-only, but cargo in flight is saved so it isn't lost (0.9.1.1).
  // Older saves simply have no droneCargo field, which reads as nothing in flight.
  const droneCargo = (state.drones || []).map(d => (Number.isFinite(d.carry) && d.carry > 0 ? d.carry : 0));
  try { storage && storage.setItem(SAVE_KEY, JSON.stringify({ ...state, drones: undefined, droneCargo, swarm: state.swarm ? true : null })); } catch (_) { /* private mode etc. */ }
}

export function clear(storage) {
  try {
    storage && storage.removeItem(SAVE_KEY);
    // Older prototype saves are no longer compatible; tidy them up.
    storage && storage.removeItem('hollow-orbit-save-v1');
    for (const key of OLD_KEYS) storage && storage.removeItem(key);
  } catch (_) { /* ignore */ }
}

/**
 * Crystals kept when a save made mid-expedition is reopened. The saved haul is trusted only up to
 * what the recorded, de-duplicated mined outcrops could have yielded at the player's (already
 * sanitized) upgrade levels, so malformed or inflated values can't mint crystals. The reopened
 * save is on the station with no expedition, so the same haul can't be counted twice.
 */
export function recoverHaul(s, ex) {
  if (!ex || typeof ex !== 'object' || !Array.isArray(ex.mined)) return 0;
  // Expeditions are procedural: rebuild the same rock from its seed to know which outcrops existed.
  if (Number.isFinite(ex.seed)) {
    const egg = SPECIES.some(sp => sp.id === ex.egg) ? ex.egg : null;
    generateAsteroid(ex.seed >>> 0, { sector: level(s, 'sector'), egg });
  }
  const valid = new Set(AST.nodes.map(n => n.id));
  const mined = [...new Set(ex.mined.filter(id => valid.has(id)))];
  const bound = mined.reduce((n, id) => n + nodeYield(s, AST.nodes.find(x => x.id === id)), 0);
  return Math.min(nonNegInt(ex.haul), bound);
}

/**
 * Scrap carried by drones at save time, credited once on load. Drones are rebuilt empty on load, so the
 * next save records no cargo and the same scrap can't be awarded twice. Each drone's load is bounded by
 * the most a single job can carry: a full recycler hopper or the largest drifted debris at the saved
 * (already sanitized) upgrade levels.
 */
export function recoverDroneCargo(s, cargo) {
  if (!Array.isArray(cargo)) return 0;
  const rank = UPGRADE_TRACKS.reduce((n, t) => n + level(s, t.id), 0);
  const perDrone = Math.max(HOPPER_CAP + 4 * level(s, 'recycler'), 3 + Math.floor(rank / 8));
  return cargo.slice(0, s.droneCount).reduce((n, c) => n + Math.min(perDrone, nonNegInt(c)), 0);
}
