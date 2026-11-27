// Game rules: interactions, production, doors, power and objectives.
// Pure functions over the state object, with no DOM, canvas or audio, so they can be unit tested.
import {
  MACHINES, DEBRIS, DOORS, OBJECTIVES, ROOMS,
  RECYCLE_INTERVAL, HOPPER_CAP, CRAFT_TIME, CRAFT_COST, CRAFT_QUEUE_MAX,
  OFFLINE_CAP_SECONDS, WORK_TIME,
} from './data.js';
import { isDoorOpen } from './map.js';

export const machineById = id => MACHINES.find(m => m.id === id);
export const debrisById = id => DEBRIS.find(d => d.id === id);
export const doorById = id => DOORS.find(d => d.id === id);
export const roomById = id => ROOMS.find(r => r.id === id);
export const isRestored = (s, id) => Boolean(s.machines[id]);

export function powerCap(s) {
  return MACHINES.reduce((n, m) => n + (isRestored(s, m.id) && m.powerCap ? m.powerCap : 0), 0);
}
export function powerUsed(s) {
  return MACHINES.reduce((n, m) => n + (isRestored(s, m.id) && m.power ? m.power : 0), 0);
}
export const powerFree = s => powerCap(s) - powerUsed(s);

export function canAfford(s, cost = {}) {
  return Object.entries(cost).every(([k, v]) => (s[k] || 0) >= v);
}
function pay(s, cost = {}) { for (const [k, v] of Object.entries(cost)) s[k] -= v; }
function grant(s, reward = {}) { for (const [k, v] of Object.entries(reward)) s[k] = (s[k] || 0) + v; }

const RES_NAMES = { scrap: 'scrap', parts: 'part' };
export function costText(cost = {}) {
  const parts = Object.entries(cost).filter(([, v]) => v > 0)
    .map(([k, v]) => `${v} ${RES_NAMES[k] || k}${k === 'parts' && v !== 1 ? 's' : ''}`);
  return parts.length ? parts.join(' + ') : 'free';
}
export function missingText(s, cost = {}) {
  const lacking = {};
  for (const [k, v] of Object.entries(cost)) if ((s[k] || 0) < v) lacking[k] = v - (s[k] || 0);
  return costText(lacking);
}

export function targetPos(target) {
  if (!target) return null;
  const src = target.type === 'debris' ? debrisById(target.id)
    : target.type === 'machine' ? machineById(target.id)
    : target.type === 'door' ? doorById(target.id) : null;
  return src ? { x: src.x, y: src.y } : null;
}

/** Is this target something the engineer can still usefully walk up to? */
export function isInteractive(s, target) {
  if (!target) return false;
  if (target.type === 'debris') return !s.cleared.includes(target.id);
  if (target.type === 'machine') return Boolean(machineById(target.id));
  if (target.type === 'door') { const d = doorById(target.id); return Boolean(d) && !isDoorOpen(s, d); }
  return false;
}

export function workTime(s, target) {
  if (target.type === 'debris') return debrisById(target.id)?.big ? WORK_TIME.big : WORK_TIME.debris;
  if (target.type === 'door') return doorById(target.id)?.lock.type === 'repair' && canAfford(s, doorById(target.id).lock.cost) ? WORK_TIME.door : WORK_TIME.info;
  const m = machineById(target.id);
  if (!m) return 0;
  if (!isRestored(s, m.id)) {
    if (m.kind === 'locker') return WORK_TIME.locker;
    return checkRestore(s, m).ok ? WORK_TIME.restore : WORK_TIME.info;
  }
  if (m.kind === 'recycler') return s.hopper > 0 ? WORK_TIME.collect : WORK_TIME.info;
  if (m.kind === 'fabricator') return canAfford(s, CRAFT_COST) && s.craft.queue < CRAFT_QUEUE_MAX ? WORK_TIME.craft : WORK_TIME.info;
  return WORK_TIME.info;
}

function checkRestore(s, m) {
  if (!canAfford(s, m.cost)) return { ok: false, reason: `Needs ${missingText(s, m.cost)} more.` };
  if (m.power && powerFree(s) < m.power) {
    return { ok: false, reason: `Needs ${m.power} free power. You have ${Math.max(0, powerFree(s))}.` };
  }
  return { ok: true };
}

/**
 * Applies an interaction. The engineer is assumed to be adjacent.
 * Returns { ok, message, events } where events drive effects and audio.
 */
export function interact(s, target) {
  const events = [];
  const at = targetPos(target);
  if (target.type === 'debris') {
    const d = debrisById(target.id);
    if (!d || s.cleared.includes(d.id)) return { ok: false, message: 'Already cleared.', events };
    s.cleared.push(d.id);
    s.scrap += d.scrap;
    events.push({ type: 'gain', res: 'scrap', amount: d.scrap, at });
    return { ok: true, message: `Salvaged ${d.scrap} scrap.`, events };
  }

  if (target.type === 'door') {
    const door = doorById(target.id);
    if (!door || isDoorOpen(s, door)) return { ok: false, message: 'The way is open.', events };
    const lock = door.lock;
    if (lock.type === 'repair') {
      if (!canAfford(s, lock.cost)) {
        events.push({ type: 'error', at });
        return { ok: false, message: `Jammed bulkhead. Needs ${missingText(s, lock.cost)}. Parts come from the fabricator.`, events };
      }
      pay(s, lock.cost);
      s.doors[door.id] = true;
      events.push({ type: 'door', id: door.id, at });
      return { ok: true, message: 'Bulkhead repaired. The Solar Gallery is open.', events };
    }
    events.push({ type: 'error', at });
    if (lock.type === 'power') return { ok: false, message: 'Sealed. This door needs station power.', events };
    if (lock.type === 'flag') return { ok: false, message: 'Pressure lock engaged. It needs more power than the reactor alone provides.', events };
    if (lock.type === 'future') return { ok: false, message: `Drone Bay sealed. Coming in ${lock.label}.`, events };
    return { ok: false, message: 'Locked.', events };
  }

  const m = machineById(target.id);
  if (!m) return { ok: false, message: '', events };

  if (!isRestored(s, m.id)) {
    if (m.kind === 'locker') {
      s.machines[m.id] = true;
      grant(s, m.reward);
      for (const [res, amount] of Object.entries(m.reward)) events.push({ type: 'gain', res, amount, at });
      return { ok: true, message: `Locker forced open: ${costText(m.reward)}.`, events };
    }
    const check = checkRestore(s, m);
    if (!check.ok) { events.push({ type: 'error', at }); return { ok: false, message: `${m.name}: ${check.reason}`, events }; }
    pay(s, m.cost);
    s.machines[m.id] = true;
    if (m.flag) s.flags[m.flag] = true;
    events.push({ type: 'restore', id: m.id, at });
    if (m.powerCap) events.push({ type: 'power', amount: m.powerCap, at });
    const messages = {
      reactor: 'REACTOR ONLINE. Power is flowing, and sealed doors are cycling open.',
      recycler: 'Recycler running. It will slowly fill with scrap, even while you are away.',
      fabricator: 'Fabricator online. Tap it to turn 3 scrap into 1 part.',
      solar: 'Solar wings deployed. +3 power, and the Comms Deck pressure lock has released.',
      comms: 'Long-range array online... a signal is coming in.',
    };
    if (m.id === 'comms') events.push({ type: 'complete', at });
    return { ok: true, message: messages[m.id] || `${m.name} restored.`, events };
  }

  if (m.kind === 'recycler') {
    if (s.hopper <= 0) return { ok: false, message: 'The hopper is empty. Give it a few seconds.', events };
    const amount = s.hopper;
    s.scrap += amount; s.hopper = 0;
    events.push({ type: 'gain', res: 'scrap', amount, at });
    return { ok: true, message: `Collected ${amount} scrap from the recycler.`, events };
  }
  if (m.kind === 'fabricator') {
    if (s.craft.queue >= CRAFT_QUEUE_MAX) return { ok: false, message: 'The fabricator queue is full.', events };
    if (!canAfford(s, CRAFT_COST)) { events.push({ type: 'error', at }); return { ok: false, message: `A part costs ${costText(CRAFT_COST)}. Needs ${missingText(s, CRAFT_COST)} more.`, events }; }
    pay(s, CRAFT_COST);
    s.craft.queue += 1;
    events.push({ type: 'craftQueued', at });
    return { ok: true, message: `Part queued (${s.craft.queue} in production).`, events };
  }
  return { ok: true, message: m.doneDesc, events };
}

/** Advances production timers. Returns events. */
export function tick(s, dt) {
  const events = [];
  if (isRestored(s, 'recycler') && s.hopper < HOPPER_CAP) {
    s.hopperTimer += dt;
    while (s.hopperTimer >= RECYCLE_INTERVAL && s.hopper < HOPPER_CAP) {
      s.hopperTimer -= RECYCLE_INTERVAL;
      s.hopper += 1;
      events.push({ type: 'hopper', at: targetPos({ type: 'machine', id: 'recycler' }) });
    }
    if (s.hopper >= HOPPER_CAP) s.hopperTimer = 0;
  }
  if (isRestored(s, 'fabricator') && s.craft.queue > 0) {
    s.craft.progress += dt;
    while (s.craft.progress >= CRAFT_TIME && s.craft.queue > 0) {
      s.craft.progress -= CRAFT_TIME;
      s.craft.queue -= 1;
      s.parts += 1;
      events.push({ type: 'gain', res: 'parts', amount: 1, at: targetPos({ type: 'machine', id: 'fabricator' }) });
    }
    if (s.craft.queue === 0) s.craft.progress = 0;
  }
  return events;
}

/** Catches production up after the game was closed. */
export function applyOffline(s, now = Date.now()) {
  const elapsed = Math.min(Math.max(0, (now - (Number.isFinite(s.savedAt) ? s.savedAt : now)) / 1000), OFFLINE_CAP_SECONDS);
  if (elapsed < 1) return null;
  const before = { scrap: s.hopper, parts: s.parts };
  tick(s, elapsed);
  const hopperGain = s.hopper - before.scrap, partGain = s.parts - before.parts;
  return hopperGain || partGain ? { hopper: hopperGain, parts: partGain, seconds: elapsed } : null;
}

/** Opens doors whose conditions are now met. Returns events. */
export function syncDoors(s) {
  const events = [];
  for (const door of DOORS) {
    if (isDoorOpen(s, door)) continue;
    const { lock } = door;
    const open = (lock.type === 'power' && powerCap(s) > 0) || (lock.type === 'flag' && s.flags[lock.flag]);
    if (open) { s.doors[door.id] = true; events.push({ type: 'door', id: door.id, at: { x: door.x, y: door.y } }); }
  }
  return events;
}

/** A room is "known" once a door into it is open (or it's a starting room). */
export function roomAccessible(s, roomId) {
  if (roomId === 'core' || roomId === 'cargo') return true;
  const door = DOORS.find(d => d.id === roomId);
  return door ? isDoorOpen(s, door) : false;
}
/** Lit rooms have station power and an open door. */
export function roomLit(s, roomId) {
  return powerCap(s) > 0 && roomAccessible(s, roomId) && roomId !== 'drones';
}

// ---------- Objectives ----------

const DONE = {
  reactor: s => isRestored(s, 'reactor'),
  recycler: s => isRestored(s, 'recycler'),
  fabricator: s => isRestored(s, 'fabricator'),
  bulkhead: s => Boolean(s.doors.solar),
  solar: s => isRestored(s, 'solar'),
  comms: s => isRestored(s, 'comms'),
  done: () => false,
};

export function objectiveIndex(s) {
  const i = OBJECTIVES.findIndex(o => !DONE[o.id](s));
  return i === -1 ? OBJECTIVES.length - 1 : i;
}
export function currentObjective(s) {
  const index = objectiveIndex(s);
  return { ...OBJECTIVES[index], index, total: OBJECTIVES.length - 1 };
}

/** Progress text for the active objective, e.g. "4 / 6 scrap". */
export function objectiveProgress(s) {
  const o = OBJECTIVES[objectiveIndex(s)];
  const need = (cost) => Object.entries(cost).map(([k, v]) => `${Math.min(s[k] || 0, v)}/${v} ${k}`).join(' · ');
  switch (o.id) {
    case 'reactor': return need({ scrap: 6 });
    case 'recycler': return need({ scrap: 5 });
    case 'fabricator': return need({ scrap: 6 });
    case 'bulkhead': return need({ parts: 1 });
    case 'solar': return need({ parts: 2, scrap: 2 });
    case 'comms': return `${need({ parts: 3, scrap: 6 })} · ${Math.min(3, Math.max(0, powerFree(s)))}/3 power`;
    default: return 'Station stable';
  }
}

function nearestDebris(s, from) {
  let best = null, bestD = Infinity;
  for (const d of DEBRIS) {
    if (s.cleared.includes(d.id)) continue;
    const room = ROOMS.find(r => d.x >= r.x && d.x < r.x + r.w && d.y >= r.y && d.y < r.y + r.h);
    if (!room || !roomAccessible(s, room.id)) continue;
    const dist = Math.abs(d.x - from.x) + Math.abs(d.y - from.y);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return best ? { type: 'debris', id: best.id } : null;
}

/** Where scrap can come from next: hopper, debris, or the recycler as a last resort. */
function scrapSource(s, from) {
  if (isRestored(s, 'recycler') && s.hopper >= 3) return { type: 'machine', id: 'recycler' };
  return nearestDebris(s, from) || (isRestored(s, 'recycler') ? { type: 'machine', id: 'recycler' } : null);
}

/** Suggests what the player should walk to next. Used for the guidance beacon. */
export function objectiveTarget(s, from = s.player) {
  const o = OBJECTIVES[objectiveIndex(s)];
  const machine = id => ({ type: 'machine', id });
  const getParts = (n, scrapAfter) => {
    if (s.parts >= n) return null;
    if (!isRestored(s, 'locker') && roomAccessible(s, 'workshop')) return machine('locker');
    if (s.craft.queue > 0 && s.parts + s.craft.queue >= n && s.scrap >= scrapAfter) return machine('fabricator');
    return canAfford(s, CRAFT_COST) ? machine('fabricator') : scrapSource(s, from);
  };
  switch (o.id) {
    case 'reactor': return s.scrap >= 6 ? machine('reactor') : scrapSource(s, from);
    case 'recycler': return s.scrap >= 5 ? machine('recycler') : scrapSource(s, from);
    case 'fabricator': return s.scrap >= 6 ? machine('fabricator') : scrapSource(s, from);
    case 'bulkhead': return getParts(1, 0) || { type: 'door', id: 'solar' };
    case 'solar': return getParts(2, 2) || (s.scrap >= 2 ? machine('solar') : scrapSource(s, from));
    case 'comms': return getParts(3, 6) || (s.scrap >= 6 ? machine('comms') : scrapSource(s, from));
    default: return null;
  }
}

// ---------- Inspector text ----------

export function describe(s, target) {
  if (!target) return null;
  if (target.type === 'debris') {
    const d = debrisById(target.id);
    const gone = s.cleared.includes(d.id);
    return {
      kind: 'SALVAGE', title: d.big ? 'Hull wreckage' : 'Loose debris',
      desc: gone ? 'Cleared.' : d.big ? 'A twisted chunk of hull plating. It takes longer to cut apart but yields more.' : 'Scattered panels and conduit. Easy pickings.',
      meta: gone ? 'RECOVERED' : `YIELD · +${d.scrap} SCRAP`, action: gone ? null : 'Salvage', enabled: !gone,
    };
  }
  if (target.type === 'door') {
    const door = doorById(target.id);
    const open = isDoorOpen(s, door);
    const room = roomById(door.rooms[1]);
    const base = { kind: 'DOOR', title: `${room.name} door` };
    if (open) return { ...base, desc: 'Open.', meta: 'STATUS · OPEN', action: null };
    const l = door.lock;
    if (l.type === 'repair') return { ...base, title: 'Jammed bulkhead', desc: 'The emergency bulkhead to the Solar Gallery is buckled. It needs a fabricated part to fix.', meta: `REPAIR · ${costText(l.cost).toUpperCase()}`, action: 'Repair bulkhead', enabled: canAfford(s, l.cost) };
    if (l.type === 'power') return { ...base, desc: 'Sealed by the emergency lockdown. It will cycle open once the station has power.', meta: 'REQUIRES · STATION POWER', action: null };
    if (l.type === 'flag') return { ...base, desc: 'A pressure lock holds this door shut. It releases when the solar array comes online.', meta: 'REQUIRES · SOLAR ARRAY', action: null };
    return { ...base, desc: 'Heavy blast doors. Something is moving behind them...', meta: `SEALED · ${l.label.toUpperCase()}`, action: null };
  }
  const m = machineById(target.id);
  const restored = isRestored(s, m.id);
  if (!restored) {
    const check = m.kind === 'locker' ? { ok: true } : checkRestore(s, m);
    const metaBits = [`COST · ${costText(m.cost).toUpperCase()}`];
    if (m.power) metaBits.push(`DRAWS ${m.power} ⚡︎`);
    if (m.powerCap) metaBits.push(`+${m.powerCap} ⚡︎`);
    return {
      kind: 'SYSTEM', title: m.name, desc: m.desc + (check.ok ? '' : ` ${check.reason}`),
      meta: m.kind === 'locker' ? 'CONTENTS · UNKNOWN' : metaBits.join(' · '), action: m.verb, enabled: check.ok,
    };
  }
  const base = { kind: 'SYSTEM', title: m.name, desc: m.doneDesc };
  if (m.kind === 'recycler') return { ...base, meta: `HOPPER · ${s.hopper}/${HOPPER_CAP} SCRAP`, action: s.hopper ? `Collect ${s.hopper} scrap` : 'Hopper empty', enabled: s.hopper > 0 };
  if (m.kind === 'fabricator') {
    const meta = s.craft.queue ? `IN PRODUCTION · ${s.craft.queue}` : 'IDLE';
    return { ...base, meta, action: `Craft part (${costText(CRAFT_COST)})`, enabled: canAfford(s, CRAFT_COST) && s.craft.queue < CRAFT_QUEUE_MAX, repeatable: true };
  }
  const metas = { reactor: `OUTPUT · ${m.powerCap} ⚡︎`, solar: `OUTPUT · ${m.powerCap} ⚡︎`, comms: 'SIGNAL · LOCKED', locker: 'EMPTY' };
  return { ...base, meta: metas[m.kind] || 'ONLINE', action: null };
}
