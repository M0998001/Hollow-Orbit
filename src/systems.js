// Game rules: interactions, production, doors, power and objectives.
// Pure functions over the state object, with no DOM, canvas or audio, so they can be unit tested.
import {
  MACHINES, DEBRIS, DOORS, OBJECTIVES, ROOMS,
  RECYCLE_INTERVAL, HOPPER_CAP, CRAFT_TIME, CRAFT_COST, CRAFT_QUEUE_MAX,
  OFFLINE_CAP_SECONDS, WORK_TIME, MAP_W, MAP_H,
  MAX_DRONES, DRONE_COST, DRONE_SPEED, DRONE_WORK, DRONE_HOPPER_MIN, DRIFT_INTERVAL, DRIFT_MAX,
  UPGRADE_TRACKS, BASE_OXYGEN, LOW_OXYGEN,
  BREACHES, ENEMIES, swarmRoster, SPECIES, EGG_FIND_CHANCE, VENT_ERUPT, VENT_O2_COST, RAD_DRAIN, EGG_SPOT, EGG_SHIELD, FIRST_SWARM_DELAY, SWARM_INTERVAL, MITE_SPEED, MITE_SPAWN_GAP,
  TURRET_RANGE, TURRET_STATS, TURRET_UPGRADE_COST, swarmSize, miteHp,
  HATCH_FEEDS, FEED_COST, LUMEN_RANGE, LUMEN_COOLDOWN, LUMEN_DAMAGE, LUMEN_CRYSTAL_BONUS, COURIER_STAGES,
} from './data.js';
import { level, crystalBonus, nodeYield } from './economy.js';
import { isDoorOpen, liveDebris, findDebris, passable, roomAt, AST, machineActive, mitePath, generateAsteroid, rng, hazardAt } from './map.js';

export const machineById = id => MACHINES.find(m => m.id === id);
export const debrisById = (id, s) => findDebris(s, id);
export const doorById = id => DOORS.find(d => d.id === id);
export const roomById = id => ROOMS.find(r => r.id === id);
export const isRestored = (s, id) => Boolean(s.machines[id]);

export function powerCap(s) {
  const base = MACHINES.reduce((n, m) => n + (isRestored(s, m.id) && m.powerCap ? m.powerCap : 0), 0);
  return base + (isRestored(s, 'reactor') ? level(s, 'reactor') : 0);
}
export function powerUsed(s) {
  return MACHINES.reduce((n, m) => n + (isRestored(s, m.id) && m.power ? m.power : 0), 0);
}
export const powerFree = s => powerCap(s) - powerUsed(s);

// ---------- Upgrade tracks ----------
export { level, crystalBonus, nodeYield };
export const trackById = id => UPGRADE_TRACKS.find(u => u.id === id);
/** Station rank: the sum of every upgrade level. Long-term unlocks key off it. */
export const stationRank = s => UPGRADE_TRACKS.reduce((n, u) => n + level(s, u.id), 0);
export function upgradeCost(track, lvl) {
  const cost = {};
  for (const [k, v] of Object.entries(track.base)) cost[k] = Math.round(v * (1 + lvl) * (1 + track.quad * lvl));
  return cost;
}
/** Why a track can't be bought right now (ignoring cost), or null if it can. */
export function trackBlocked(s, track) {
  const m = machineById(track.machine);
  if (track.machine === 'courier' ? s.courierStage < COURIER_STAGES.length : !isRestored(s, track.machine)) return `Restore the ${m.name} first.`;
  if (track.requires && !s.flags[track.requires]) return 'Not yet discovered.';
  if ((track.unlockRank || 0) > stationRank(s)) return `Unlocks at station rank ${track.unlockRank}.`;
  if (level(s, track.id) >= track.max) return 'Maxed out.';
  return null;
}
export const nextCost = (s, track) => upgradeCost(track, level(s, track.id));
/** Every track that is open right now, cheapest first by total cost. */
export function openTracks(s) {
  const total = c => Object.values(c).reduce((a, b) => a + b, 0);
  return UPGRADE_TRACKS.filter(t => !trackBlocked(s, t)).sort((a, b) => total(nextCost(s, a)) - total(nextCost(s, b)));
}
/** The next long-term unlock the player is working towards. */
export function nextUnlock(s) {
  const r = stationRank(s);
  return UPGRADE_TRACKS.filter(t => (t.unlockRank || 0) > r).sort((a, b) => a.unlockRank - b.unlockRank)[0] || null;
}

function buyUpgrade(s, id, at, events) {
  const track = trackById(id);
  if (!track) return { ok: false, message: '', events };
  const blocked = trackBlocked(s, track);
  if (blocked) return { ok: false, message: `${track.name}: ${blocked}`, events };
  const cost = nextCost(s, track);
  if (!canAfford(s, cost)) { events.push({ type: 'error', at }); return { ok: false, message: `${track.name} level ${level(s, id) + 1} needs ${missingText(s, cost)} more.`, events }; }
  const rankBefore = stationRank(s);
  pay(s, cost);
  s.upgrades[id] = level(s, id) + 1;
  events.push({ type: 'restore', id: track.machine, at });
  for (const t of UPGRADE_TRACKS) {
    if ((t.unlockRank || 0) > rankBefore && (t.unlockRank || 0) <= stationRank(s)) {
      events.push({ type: 'toast', message: `Station rank ${stationRank(s)}! New upgrade track unlocked: ${t.name}.` });
    }
  }
  return { ok: true, message: `${track.name} upgraded to level ${s.upgrades[id]}. ${track.desc}`, events };
}

// Upgrade-aware tuning
export const hopperCap = s => HOPPER_CAP + 4 * level(s, 'recycler');
export const recycleInterval = s => RECYCLE_INTERVAL / (1 + 0.25 * level(s, 'recycler'));
/** Output that grows with progression, so late upgrade costs stay reachable (see README economy notes). */
export const junkBonus = s => Math.floor(stationRank(s) / 8);
export const recycleYield = s => 1 + Math.floor(level(s, 'recycler') / 3);
export const craftTime = s => CRAFT_TIME / (1 + 0.25 * level(s, 'fab'));
export const droneSpeed = s => DRONE_SPEED * (1 + 0.2 * level(s, 'drones')) * (s.companion === 'tide' ? 1.25 : 1);
export const droneWork = s => DRONE_WORK / (1 + 0.2 * level(s, 'drones'));
/** 0..1 progress of a drone's current salvage/collect job; the renderer's gripper animation uses this. */
export const droneWorkProgress = (s, d) => Math.max(0, Math.min(1, d.work / droneWork(s)));
export const maxDrones = s => MAX_DRONES + level(s, 'berths');
export const maxOxygen = s => BASE_OXYGEN + 20 * level(s, 'oxygen') + (s.companion === 'shade' ? 20 : 0);
export const turretMultiplier = s => (1 + 0.5 * level(s, 'arc')) * (s.companion === 'cinder' ? 1.3 + 0.05 * level(s, 'lumen') : 1);
export const lumenRange = s => LUMEN_RANGE + 0.25 * level(s, 'lumen');
export const lumenDamage = s => LUMEN_DAMAGE + 0.5 * level(s, 'lumen');
export const salvageBonus = s => (s.companion === 'cinder' ? 1 : 0);
export const shadeRadius = s => (s.companion === 'shade' ? 2.4 + 0.2 * level(s, 'lumen') : 0);
export const shadeSlow = s => Math.max(0.35, 0.6 - 0.03 * level(s, 'lumen'));
export const speciesById = id => SPECIES.find(x => x.id === id);
export const gardenCap = s => 5 + 2 * level(s, 'garden');
export const gardenInterval = s => 45 / (1 + 0.25 * level(s, 'garden'));
export const driftInterval = s => DRIFT_INTERVAL / ((isRestored(s, 'magnet') ? 2 : 1) * (1 + 0.2 * level(s, 'magnet')));
export const driftMax = s => DRIFT_MAX + (isRestored(s, 'magnet') ? 4 : 0) + level(s, 'magnet');
const workScale = s => 1 / (1 + 0.15 * level(s, 'cutter'));
const astNode = id => AST.nodes.find(n => n.id === id);

export function canAfford(s, cost = {}) {
  return Object.entries(cost).every(([k, v]) => (s[k] || 0) >= v);
}
function pay(s, cost = {}) { for (const [k, v] of Object.entries(cost)) s[k] -= v; }
function grant(s, reward = {}) { for (const [k, v] of Object.entries(reward)) s[k] = (s[k] || 0) + v; }
function removeDebris(s, id) {
  const i = s.spawned.findIndex(d => d.id === id);
  if (i >= 0) s.spawned.splice(i, 1);
  else if (!s.cleared.includes(id)) s.cleared.push(id);
}

const RES_NAMES = { scrap: 'scrap', parts: 'part', crystals: 'crystal' };
export function costText(cost = {}) {
  const parts = Object.entries(cost).filter(([, v]) => v > 0)
    .map(([k, v]) => `${v} ${RES_NAMES[k] || k}${k !== 'scrap' && v !== 1 ? 's' : ''}`);
  return parts.length ? parts.join(' + ') : 'free';
}
export function missingText(s, cost = {}) {
  const lacking = {};
  for (const [k, v] of Object.entries(cost)) if ((s[k] || 0) < v) lacking[k] = v - (s[k] || 0);
  return costText(lacking);
}

export function targetPos(target, s) {
  if (!target) return null;
  const src = target.type === 'debris' ? debrisById(target.id, s)
    : target.type === 'machine' ? machineById(target.id)
    : target.type === 'door' ? doorById(target.id)
    : target.type === 'node' ? astNode(target.id)
    : target.type === 'egg' ? AST.egg
    : target.type === 'pod' ? AST.pod
    : target.type === 'nest' ? EGG_SPOT : null;
  return src ? { x: src.x, y: src.y } : null;
}

/** Is this target something the engineer can still usefully walk up to? */
export function isInteractive(s, target) {
  if (!target) return false;
  if (target.type === 'debris') return liveDebris(s).some(d => d.id === target.id);
  if (target.type === 'machine') { const m = machineById(target.id); return Boolean(m) && machineActive(s, m) && s.scene === 'station'; }
  if (target.type === 'door') { const d = doorById(target.id); return Boolean(d) && !isDoorOpen(s, d); }
  if (target.type === 'node') return s.scene === 'asteroid' && Boolean(astNode(target.id)) && !s.expedition.mined.includes(target.id);
  if (target.type === 'egg') return s.scene === 'asteroid' && Boolean(AST.egg) && !s.expedition?.eggTaken;
  if (target.type === 'pod') return s.scene === 'asteroid';
  if (target.type === 'nest') return s.scene === 'station' && Boolean(s.flags.egg);
  return false;
}

export function workTime(s, target) {
  return baseWorkTime(s, target) * workScale(s);
}
function baseWorkTime(s, target) {
  if (target.upgrade) { const t = trackById(target.upgrade); return t && !trackBlocked(s, t) && canAfford(s, nextCost(s, t)) ? 0.9 : WORK_TIME.info; }
  if (target.type === 'debris') return debrisById(target.id, s)?.big ? WORK_TIME.big : WORK_TIME.debris;
  if (target.type === 'node') return 0.9;
  if (target.type === 'egg') return isInteractive(s, target) ? 1.4 : WORK_TIME.info;
  if (target.type === 'pod') return 0.6;
  if (target.type === 'nest') { const a = nestAction(s, target); return a && a.enabled ? 1.0 : WORK_TIME.info; }
  if (target.type === 'door') return doorById(target.id)?.lock.type === 'repair' && canAfford(s, doorById(target.id).lock.cost) ? WORK_TIME.door : WORK_TIME.info;
  const m = machineById(target.id);
  if (!m) return 0;
  if (m.kind === 'courier') {
    const stage = COURIER_STAGES[s.courierStage];
    if (stage) return canAfford(s, stage.cost) ? 1.4 : WORK_TIME.info;
    return WORK_TIME.info;
  }
  if (!isRestored(s, m.id)) {
    if (m.kind === 'locker') return WORK_TIME.locker;
    return checkRestore(s, m).ok ? WORK_TIME.restore : WORK_TIME.info;
  }
  if (m.kind === 'recycler') return s.hopper > 0 ? WORK_TIME.collect : WORK_TIME.info;
  if (m.kind === 'garden') return s.garden > 0 ? WORK_TIME.collect : WORK_TIME.info;
  if (m.kind === 'fabricator') return canAfford(s, CRAFT_COST) && s.craft.queue < CRAFT_QUEUE_MAX ? WORK_TIME.craft : WORK_TIME.info;
  if (m.kind === 'dock') return canAfford(s, DRONE_COST) && s.droneCount < maxDrones(s) ? WORK_TIME.restore : WORK_TIME.info;
  if (m.kind === 'shuttle') return 0.6;
  if (m.kind === 'pad') return (s.turretLevels[m.id] || 1) < 2 && canAfford(s, TURRET_UPGRADE_COST) ? 1.0 : WORK_TIME.info;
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
  const at = targetPos(target, s);
  if (target.type === 'debris') {
    const d = liveDebris(s).find(x => x.id === target.id);
    if (!d) return { ok: false, message: 'Already cleared.', events };
    removeDebris(s, d.id);
    s.scrap += d.scrap + salvageBonus(s);
    events.push({ type: 'gain', res: 'scrap', amount: d.scrap + salvageBonus(s), at });
    return { ok: true, message: `Salvaged ${d.scrap + salvageBonus(s)} scrap.${salvageBonus(s) ? ' Cinder sniffs out a little extra.' : ''}`, events };
  }

  if (target.type === 'node') {
    const node = astNode(target.id);
    if (!node || !isInteractive(s, target)) return { ok: false, message: 'Already mined.', events };
    const amount = nodeYield(s, node);
    s.expedition.mined.push(node.id);
    s.expedition.haul += amount;
    events.push({ type: 'gain', res: 'crystals', amount, at });
    const lumen = crystalBonus(s) ? ` Lumen and your sector charts add +${crystalBonus(s)}.` : '';
    return { ok: true, message: `Mined ${amount} crystals.${lumen} They're in your pack until you get back to the pod.`, events };
  }
  if (target.type === 'egg') {
    if (!isInteractive(s, target)) return { ok: true, message: 'The pedestal is empty and still faintly warm.', events };
    const sp = speciesById(AST.eggSpecies);
    s.expedition.eggTaken = true;
    s.eggs[sp.id] = s.eggs[sp.id] || 0;
    if (sp.id === 'lumen') s.flags.egg = true;
    events.push({ type: 'egg', at, species: sp.id });
    return { ok: true, message: sp.id === 'lumen' && !s.flags.hatched
      ? 'You lift the egg from its pedestal. It is warm, and it pulses in time with the signal. Get it back to the pod!'
      : `A ${sp.name} egg! Its shell shimmers ${sp.id === 'tide' ? 'sea-green' : sp.id === 'cinder' ? 'ember-orange' : 'deep indigo'}. It will wait in the nest until you hatch it.`, events };
  }
  if (target.type === 'pod') return returnToStation(s, false, events);
  if (target.type === 'nest') {
    const a = nestAction(s, target);
    if (!a) return { ok: true, message: 'The nest is quiet. Eggs found on expeditions will rest here.', events };
    if (!a.enabled) { events.push({ type: 'error', at }); return { ok: false, message: a.meta, events }; }
    const sp = speciesById(a.species);
    if (a.kind === 'bond') {
      s.companion = sp.id;
      events.push({ type: 'bond', at, species: sp.id });
      return { ok: true, message: `${sp.name} drifts up beside you. ${sp.ability}`, events };
    }
    pay(s, FEED_COST);
    s.eggs[sp.id] = Math.min(HATCH_FEEDS, (s.eggs[sp.id] || 0) + 1);
    events.push({ type: 'feed', at, warmth: s.eggs[sp.id], species: sp.id });
    if (s.eggs[sp.id] < HATCH_FEEDS) {
      const lines = ['The crystals dissolve into the shell. Something inside stirs.', 'A crack runs up the shell. You hear a soft, high trill.'];
      return { ok: true, message: lines[s.eggs[sp.id] - 1] || 'The egg drinks in the light.', events };
    }
    delete s.eggs[sp.id];
    s.hatched[sp.id] = true;
    const previous = s.companion;
    s.companion = sp.id;
    s.flags.hatched = true;
    events.push({ type: 'hatch', at, species: sp.id });
    const swap = previous ? ` ${speciesById(previous).name} settles into the nest to rest. You can bond with it again any time.` : '';
    return { ok: true, message: sp.id === 'lumen'
      ? `The shell splits open. A small, glowing creature unfurls and drifts up to your visor. You call it Lumen.${swap}`
      : `The shell splits open and ${sp.name} unfurls, blinking at you.${swap}`, events };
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
    if (lock.type === 'rank') return { ok: false, message: `Sealed bulkhead. It opens at station rank ${lock.rank} (you're rank ${stationRank(s)}).`, events };
    if (lock.type === 'flag') return { ok: false, message: 'Pressure lock engaged. It needs more power than the reactor alone provides.', events };
    if (lock.type === 'future') return { ok: false, message: `Drone Bay sealed. Coming in ${lock.label}.`, events };
    return { ok: false, message: 'Locked.', events };
  }

  if (target.upgrade) return buyUpgrade(s, target.upgrade, at, events);
  const m = machineById(target.id);
  if (!m) return { ok: false, message: '', events };
  if (m.kind === 'courier') {
    const stage = COURIER_STAGES[s.courierStage];
    if (stage) {
      if (!canAfford(s, stage.cost)) { events.push({ type: 'error', at }); return { ok: false, message: `${stage.name} needs ${missingText(s, stage.cost)} more.`, events }; }
      pay(s, stage.cost);
      s.courierStage += 1;
      events.push({ type: 'restore', id: m.id, at });
      if (s.courierStage < COURIER_STAGES.length) return { ok: true, message: `${stage.name} repaired. ${s.courierStage}/${COURIER_STAGES.length} done.`, events };
      events.push({ type: 'courierReady', at });
      return { ok: true, message: 'Lumen hums against the nav core, and the crystal lattice lights up. The M-12 is ready to scout deeper sectors of KX-7.', events };
    }
    return { ok: true, message: m.doneDesc, events };
  }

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
    if (m.kind === 'dock') s.droneCount = Math.max(1, s.droneCount);
    events.push({ type: 'restore', id: m.id, at });
    if (m.powerCap) events.push({ type: 'power', amount: m.powerCap, at });
    const messages = {
      reactor: 'REACTOR ONLINE. Power is flowing, and sealed doors are cycling open.',
      recycler: 'Recycler running. It will slowly fill with scrap, even while you are away.',
      fabricator: 'Fabricator online. Tap it to turn 3 scrap into 1 part.',
      solar: 'Solar wings deployed. +3 power, and the Comms Deck pressure lock has released.',
      comms: 'Long-range array online... a signal is coming in.',
      dock: 'The first drone lifts off its cradle and gets to work.',
      pad: 'Arc turret online. It will zap any mite that comes within range.',
    };
    if (m.id === 'comms') events.push({ type: 'complete', at });
    return { ok: true, message: messages[m.id] || `${m.name} restored.`, events };
  }

  if (m.kind === 'garden') {
    if (s.garden <= 0) return { ok: false, message: 'Nothing to harvest yet. The crystals are still growing.', events };
    const amount = s.garden; s.garden = 0; s.crystals += amount;
    events.push({ type: 'gain', res: 'crystals', amount, at });
    return { ok: true, message: `Harvested ${amount} crystal${amount === 1 ? '' : 's'} from the garden.`, events };
  }
  if (m.kind === 'recycler') {
    if (s.hopper <= 0) return { ok: false, message: 'The hopper is empty. Give it a few seconds.', events };
    const amount = s.hopper;
    s.scrap += amount; s.hopper = 0;
    events.push({ type: 'gain', res: 'scrap', amount, at });
    return { ok: true, message: `Collected ${amount} scrap from the recycler.`, events };
  }
  if (m.kind === 'pad') {
    if ((s.turretLevels[m.id] || 1) >= 2) return { ok: true, message: 'This turret is fully upgraded.', events };
    if (!canAfford(s, TURRET_UPGRADE_COST)) { events.push({ type: 'error', at }); return { ok: false, message: `Upgrading needs ${missingText(s, TURRET_UPGRADE_COST)} more.`, events }; }
    pay(s, TURRET_UPGRADE_COST);
    s.turretLevels[m.id] = 2;
    events.push({ type: 'restore', id: m.id, at });
    return { ok: true, message: 'Turret upgraded: double damage and a faster recharge.', events };
  }
  if (m.kind === 'shuttle') {
    if (s.scene !== 'station') return { ok: false, message: '', events };
    s.stationPlayer = { ...s.player };
    s.scene = 'asteroid';
    s.expedition = { o2: maxOxygen(s), maxO2: maxOxygen(s), mined: [], haul: 0, eggTaken: false };
    // Each launch charts a fresh rock. The first always carries the signal's egg.
    s.expeditionCount = (s.expeditionCount || 0) + 1;
    const seed = (s.seedBase + s.expeditionCount * 7919) >>> 0;
    const undiscovered = SPECIES.filter(sp => !(sp.id in s.eggs) && !s.hatched[sp.id]);
    let egg = null;
    if (!s.flags.egg) egg = 'lumen';
    else if (undiscovered.length && rng(seed ^ 0xE66)() < EGG_FIND_CHANCE) egg = undiscovered.find(sp => sp.id !== 'lumen')?.id || null;
    generateAsteroid(seed, { sector: level(s, 'sector'), egg });
    s.expedition.seed = seed; s.expedition.egg = egg; s.expedition.time = 0; s.expedition.vented = {};
    s.player = { ...AST.spawn };
    events.push({ type: 'scene', scene: 'asteroid' });
    return { ok: true, message: `Touchdown. You have ${Math.round(maxOxygen(s))} seconds of oxygen.`, events };
  }
  if (m.kind === 'dock') {
    if (s.droneCount >= maxDrones(s)) return { ok: false, message: `The dock is full: ${maxDrones(s)} drones. Drone berths add room.`, events };
    if (!canAfford(s, DRONE_COST)) { events.push({ type: 'error', at }); return { ok: false, message: `A new drone costs ${costText(DRONE_COST)}. Needs ${missingText(s, DRONE_COST)} more.`, events }; }
    pay(s, DRONE_COST);
    s.droneCount += 1;
    events.push({ type: 'restore', id: m.id, at });
    return { ok: true, message: `Drone ${s.droneCount} is online.${s.droneCount === 2 ? ' Your fleet is growing.' : ''}`, events };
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

/** Advances production timers, drifting junk and drones. Returns events. */
export function tick(s, dt, { offline = false } = {}) {
  const events = [];
  drift(s, dt, events);
  if (!offline) { updateDrones(s, dt, events); updateSwarm(s, dt, events); }
  if (s.scene === 'asteroid' && s.expedition && !offline) {
    const ex = s.expedition;
    ex.o2 -= dt;
    ex.time = (ex.time || 0) + dt;
    const hz = hazardAt(s.player.x, s.player.y);
    if (hz && hz.type === 'rad') ex.o2 -= RAD_DRAIN * dt;
    if (hz && hz.type === 'vent' && ventActive(hz, ex.time)) {
      const cycle = Math.floor((ex.time + hz.phase) / hz.period), k = `${hz.x},${hz.y}`;
      if (ex.vented[k] !== cycle) { ex.vented[k] = cycle; ex.o2 -= VENT_O2_COST; events.push({ type: 'ventHit', at: { x: hz.x, y: hz.y } }); }
    }
    if (s.expedition.o2 <= 0) returnToStation(s, true, events);
  }
  if (isRestored(s, 'garden') && s.garden < gardenCap(s)) {
    s.gardenTimer += dt;
    while (s.gardenTimer >= gardenInterval(s) && s.garden < gardenCap(s)) { s.gardenTimer -= gardenInterval(s); s.garden += 1; }
    if (s.garden >= gardenCap(s)) s.gardenTimer = 0;
  }
  const cap = hopperCap(s), interval = recycleInterval(s);
  if (isRestored(s, 'recycler') && s.hopper < cap) {
    s.hopperTimer += dt;
    while (s.hopperTimer >= interval && s.hopper < cap) {
      s.hopperTimer -= interval;
      s.hopper = Math.min(cap, s.hopper + recycleYield(s));
      events.push({ type: 'hopper', at: targetPos({ type: 'machine', id: 'recycler' }) });
    }
    if (s.hopper >= cap) s.hopperTimer = 0;
  }
  if (isRestored(s, 'fabricator') && s.craft.queue > 0) {
    s.craft.progress += dt;
    while (s.craft.progress >= craftTime(s) && s.craft.queue > 0) {
      s.craft.progress -= craftTime(s);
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
  tick(s, elapsed, { offline: true });
  const hopperGain = s.hopper - before.scrap, partGain = s.parts - before.parts;
  return hopperGain || partGain ? { hopper: hopperGain, parts: partGain, seconds: elapsed } : null;
}

/** Opens doors whose conditions are now met. Returns events. */
export function syncDoors(s) {
  const events = [];
  if (s.droneCount >= 2) s.flags.fleet = true;
  if (!s.flags.mites && s.flags.egg && stationRank(s) > 0 && s.scene === 'station') {
    s.flags.mites = true;
    s.swarmTimer = FIRST_SWARM_DELAY;
    events.push({ type: 'toast', message: 'Something is skittering in the vents... Mites followed the shuttle home! Turret pads are coming online.', error: true });
  }
  for (const door of DOORS) {
    if (isDoorOpen(s, door)) continue;
    const { lock } = door;
    const open = (lock.type === 'power' && powerCap(s) > 0) || (lock.type === 'flag' && s.flags[lock.flag]) || (lock.type === 'rank' && stationRank(s) >= lock.rank);
    if (open) {
      s.doors[door.id] = true; events.push({ type: 'door', id: door.id, at: { x: door.x, y: door.y } });
      if (lock.type === 'rank' && door.id !== 'armoryVault') events.push({ type: 'toast', message: `Station rank ${lock.rank}: the ${roomById(door.rooms[1]).name} is unsealed!` });
    }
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
  return powerCap(s) > 0 && roomAccessible(s, roomId);
}

// ---------- Objectives ----------

const DONE = {
  reactor: s => isRestored(s, 'reactor'),
  recycler: s => isRestored(s, 'recycler'),
  fabricator: s => isRestored(s, 'fabricator'),
  bulkhead: s => Boolean(s.doors.solar),
  solar: s => isRestored(s, 'solar'),
  comms: s => isRestored(s, 'comms'),
  dock: s => isRestored(s, 'dock'),
  fleet: s => s.droneCount >= 2,
  shuttle: s => isRestored(s, 'shuttle'),
  // Done once the egg is home. Later expeditions (any companion or a trip together) must not reopen this step.
  expedition: s => Boolean(s.flags.egg) && (s.scene === 'station' || Boolean(s.companion) || Boolean(s.flags.hatched) || Boolean(s.flags.lumenTrip)),
  research: s => stationRank(s) > 0,
  defense: s => turretsBuilt(s) >= 2,
  swarms: s => s.swarmsCleared >= 3,
  hatch: s => Boolean(s.flags.hatched),
  bond: s => Boolean(s.flags.lumenTrip),
  courier: s => s.courierStage >= COURIER_STAGES.length,
  goals: () => false, // endless: always one more upgrade or unlock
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
    case 'dock': return need({ parts: 2, scrap: 6 });
    case 'fleet': return need({ parts: 2, scrap: 4 });
    case 'shuttle': return need({ parts: 4, scrap: 10 });
    case 'expedition': return s.scene === 'asteroid' ? `O₂ ${Math.ceil(s.expedition.o2)}s · ${s.flags.egg ? 'return to the pod' : 'find the signal'}` : 'Launch from the Survey Shuttle';
    case 'defense': return `${Math.min(2, turretsBuilt(s))}/2 turrets · ${need({ parts: 2, scrap: 4 })}`;
    case 'swarms': return `${s.swarmsCleared}/3 swarms · ${swarmStatus(s)}`;
    case 'hatch': return `Warmth ${s.eggs.lumen || 0}/${HATCH_FEEDS} · ${need(FEED_COST)}`;
    case 'bond': return 'Launch from the Survey Shuttle with Lumen';
    case 'courier': { const st = COURIER_STAGES[s.courierStage]; return st ? `${s.courierStage}/${COURIER_STAGES.length} · ${st.name}: ${need(st.cost)}` : 'Ready'; }
    case 'goals': {
      const r = recommendUpgrade(s), u = nextUnlock(s);
      if (r.maxed) return `Rank ${stationRank(s)} · Every system is at its maximum level. Keep repelling swarms and exploring KX-7. Next-tier upgrades are planned for a future update.`;
      const next = `Next: ${r.track.name} Lv ${level(s, r.track.id) + 1} (${r.affordable ? costText(r.cost) : `need ${missingText(s, r.cost)} more`})`;
      return `Rank ${stationRank(s)} · ${next}${u ? ` · Rank ${u.unlockRank} unlocks ${u.name}` : ''}`;
    }
    case 'research': {
      const r = recommendUpgrade(s);
      return r.track ? `${r.track.name}: ${need(r.cost)}` : need({ scrap: 6 });
    }
    default: return 'Station stable';
  }
}

function nearestDebris(s, from) {
  let best = null, bestD = Infinity;
  for (const d of liveDebris(s)) {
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
  if (s.scene === 'asteroid') {
    const ex = s.expedition;
    const pod = { type: 'pod', id: 'pod' };
    if (!ex || ex.o2 < LOW_OXYGEN / 2) return pod;
    if (AST.egg && !ex.eggTaken) return { type: 'egg', id: 'egg' };
    // Keep mining while there's oxygen to reach the next outcrop, work it, and still walk back to the pod.
    const walk = (a, b) => (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * 1.35 / 3.2;
    let best = null, bestD = Infinity;
    for (const n of AST.nodes) {
      if (ex.mined.includes(n.id)) continue;
      const d = Math.abs(n.x - from.x) + Math.abs(n.y - from.y);
      if (d < bestD) { bestD = d; best = n; }
    }
    const reserve = 6; // seconds of safety margin
    return best && ex.o2 > walk(from, best) + 0.9 + walk(best, AST.pod) + reserve ? { type: 'node', id: best.id } : pod;
  }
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
    case 'dock': return getParts(2, 6) || (s.scrap >= 6 ? machine('dock') : scrapSource(s, from));
    case 'fleet': return getParts(2, 4) || (s.scrap >= 4 ? machine('dock') : scrapSource(s, from));
    case 'shuttle': return getParts(4, 10) || (s.scrap >= 10 ? machine('shuttle') : scrapSource(s, from));
    case 'expedition': return machine('shuttle');
    case 'defense':
    case 'swarms': {
      const pads = MACHINES.filter(m => m.kind === 'pad' && machineActive(s, m) && roomAccessible(s, m.room));
      const empty = pads.find(p => !isRestored(s, p.id));
      if (empty) return canAfford(s, empty.cost) ? machine(empty.id) : (getParts(2, 4) || scrapSource(s, from));
      const weak = pads.find(p => (s.turretLevels[p.id] || 1) < 2);
      if (weak && canAfford(s, TURRET_UPGRADE_COST)) return machine(weak.id);
      return weak ? machine('shuttle') : scrapSource(s, from);
    }
    case 'hatch': return canAfford(s, FEED_COST) ? { type: 'nest', id: 'nest' } : machine('shuttle');
    case 'bond': return machine('shuttle');
    case 'goals': return recommendUpgrade(s, from).target;
    case 'courier': {
      const st = COURIER_STAGES[s.courierStage];
      if (!st || canAfford(s, st.cost)) return machine('courier');
      if ((st.cost.parts || 0) > s.parts) return getParts(st.cost.parts, st.cost.scrap || 0);
      if ((st.cost.scrap || 0) > s.scrap) return scrapSource(s, from);
      return machine('shuttle'); // crystals come from KX-7
    }
    case 'research': return recommendUpgrade(s, from).target;
    default: return null;
  }
}

// ---------- Inspector text ----------

export function describe(s, target) {
  const d = describeBase(s, target);
  if (!d || target.type !== 'machine') return d;
  const m = machineById(target.id);
  const live = m.kind === 'courier' ? s.courierStage >= COURIER_STAGES.length : isRestored(s, m.id);
  if (live && !d.upgrades) { const ups = upgradeOptions(s, m); if (ups.length) d.upgrades = ups; }
  if (target.upgrade) d.repeatable = true; // keep the card open while upgrading
  return d;
}
function describeBase(s, target) {
  if (!target) return null;
  if (target.type === 'node') {
    const mined = s.expedition?.mined.includes(target.id);
    return { kind: 'MINERAL', title: 'Crystal outcrop', desc: mined ? 'Mined out.' : 'Violet crystals humming at the same frequency as the signal. The Research Bench can use them.', meta: mined ? 'MINED' : `YIELD · +${nodeYield(s, astNode(target.id))} CRYSTALS`, action: mined ? null : 'Mine crystals', enabled: !mined };
  }
  if (target.type === 'egg') {
    const sp = speciesById(AST.eggSpecies) || SPECIES[0];
    return !isInteractive(s, target)
      ? { kind: 'SIGNAL', title: 'Empty pedestal', desc: 'This is where the egg rested.', meta: 'RECOVERED', action: null }
      : { kind: 'SPECIMEN', title: sp.id === 'lumen' && !s.flags.egg ? 'Signal source' : `${sp.name} egg`, desc: sp.id === 'lumen' && !s.flags.egg ? 'A smooth, warm egg on a carved stone pedestal. It pulses in time with the signal.' : `A warm alien egg. Hatched, it could become a companion: ${sp.ability}`, meta: 'ORIGIN · UNKNOWN', action: 'Recover the egg', enabled: true };
  }
  if (target.type === 'nest') {
    const comp = speciesById(s.companion);
    const eggs = Object.keys(s.eggs).length;
    return {
      kind: 'NEST', title: eggs ? 'Alien nest' : 'Companion nest',
      desc: `${comp ? `Active companion: ${comp.name}. ${comp.ability}` : 'Feed an egg crystals to hatch it.'} Only one companion can be with you at a time.`,
      meta: `EGGS · ${eggs} · HATCHED · ${Object.keys(s.hatched).length}/${SPECIES.length}`,
      action: null, upgrades: nestOptions(s),
    };
  }

  if (target.type === 'pod') {
    const ex = s.expedition;
    return { kind: 'SHUTTLE', title: 'Landing pod', desc: 'Your ride home. Crystals in your pack only count once you are back aboard.', meta: ex ? `PACK · ${ex.haul} CRYSTALS · O₂ ${Math.ceil(ex.o2)}s` : '', action: 'Return to station', enabled: true };
  }
  if (target.type === 'debris') {
    const d = debrisById(target.id, s) || { id: target.id, scrap: 0 };
    const gone = !liveDebris(s).some(x => x.id === d.id);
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
    if (l.type === 'rank') return { ...base, desc: `A sealed bulkhead from the station's expansion wing. It opens when the station reaches rank ${l.rank}. You're rank ${stationRank(s)}.`, meta: `UNLOCKS · STATION RANK ${l.rank}`, action: null };
    return { ...base, desc: 'Heavy blast doors. Something is moving behind them...', meta: `SEALED · ${l.label.toUpperCase()}`, action: null };
  }
  const m = machineById(target.id);
  const restored = isRestored(s, m.id);
  if (m.kind === 'courier') {
    const st = COURIER_STAGES[s.courierStage];
    if (st) return { kind: 'SYSTEM', title: m.name, desc: `${m.desc} Next: ${st.name}. ${st.desc}`, meta: `REPAIRS · ${s.courierStage}/${COURIER_STAGES.length} · ${costText(st.cost).toUpperCase()}`, action: `Repair ${st.name.toLowerCase()}`, enabled: canAfford(s, st.cost) };
    return { kind: 'SYSTEM', title: m.name, desc: m.doneDesc, meta: `SCOUT · SECTOR ${level(s, 'sector') + 1}`, action: null, upgrades: upgradeOptions(s, m) };
  }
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
  if (m.kind === 'pad') {
    const lvl = s.turretLevels[m.id] || 1;
    return { ...base, meta: `ARC TURRET · LEVEL ${lvl}`, action: lvl < 2 ? `Upgrade turret (${costText(TURRET_UPGRADE_COST)})` : null, enabled: canAfford(s, TURRET_UPGRADE_COST) };
  }
  if (m.kind === 'shuttle') {
    return { ...base, meta: `OXYGEN · ${Math.round(maxOxygen(s))}s · CRYSTALS · ${s.crystals}`, action: 'Launch expedition', enabled: true };
  }
  if (m.kind === 'lab') return { ...base, meta: `STATION RANK · ${stationRank(s)}`, action: null };

  if (m.kind === 'garden') return { ...base, meta: `TRAYS · ${s.garden}/${gardenCap(s)} CRYSTALS`, action: s.garden ? `Harvest ${s.garden} crystal${s.garden === 1 ? '' : 's'}` : 'Still growing', enabled: s.garden > 0 };
  if (m.kind === 'magnet') return { ...base, meta: `DRIFT · EVERY ${Math.round(driftInterval(s))}s · UP TO ${driftMax(s)}`, action: null };
  if (m.kind === 'projector') return { ...base, meta: `NEST SHIELD · ${Math.ceil(s.eggShield)}/${shieldMax(s)}`, action: null };
  if (m.kind === 'recycler') return { ...base, meta: `HOPPER · ${s.hopper}/${hopperCap(s)} SCRAP`, action: s.hopper ? `Collect ${s.hopper} scrap` : 'Hopper empty', enabled: s.hopper > 0 };
  if (m.kind === 'dock') {
    const full = s.droneCount >= maxDrones(s);
    return { ...base, meta: `DRONES · ${s.droneCount}/${maxDrones(s)}`, action: full ? 'Dock full' : `Build drone (${costText(DRONE_COST)})`, enabled: !full && canAfford(s, DRONE_COST), repeatable: true };
  }
  if (m.kind === 'fabricator') {
    const meta = s.craft.queue ? `IN PRODUCTION · ${s.craft.queue}` : 'IDLE';
    return { ...base, meta, action: `Craft part (${costText(CRAFT_COST)})`, enabled: canAfford(s, CRAFT_COST) && s.craft.queue < CRAFT_QUEUE_MAX, repeatable: true };
  }
  const metas = { reactor: `OUTPUT · ${m.powerCap + level(s, 'reactor')} ⚡︎`, solar: `OUTPUT · ${m.powerCap} ⚡︎`, comms: 'SIGNAL · LOCKED', locker: 'EMPTY' };
  return { ...base, meta: metas[m.kind] || 'ONLINE', action: null };
}

// ---------- Drifting junk (after the signal) ----------

const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Counts tiles reachable from the player: used to make sure new junk never walls anything off. */
function reachableCount(s) {
  const seen = new Set([s.player.y * MAP_W + s.player.x]);
  const queue = [s.player];
  for (let i = 0; i < queue.length; i++) {
    for (const [dx, dy] of DIRS4) {
      const x = queue[i].x + dx, y = queue[i].y + dy, k = y * MAP_W + x;
      if (!seen.has(k) && passable(s, x, y)) { seen.add(k); queue.push({ x, y }); }
    }
  }
  return seen.size;
}

/** Picks a floor tile where junk can land without blocking doors, machines or paths. */
export function findDriftSpot(s, rng = Math.random) {
  const candidates = [];
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const room = roomAt(x, y);
    if (!room || !roomAccessible(s, room) || !passable(s, x, y)) continue;
    if (x === s.player.x && y === s.player.y) continue;
    const crowded = DIRS4.some(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return !roomAt(nx, ny) || MACHINES.some(m => m.x === nx && m.y === ny) || liveDebris(s).some(d => d.x === nx && d.y === ny);
    });
    if (!crowded) candidates.push({ x, y });
  }
  const before = reachableCount(s);
  for (let tries = 0; tries < 12 && candidates.length; tries++) {
    const i = Math.floor(rng() * candidates.length);
    const spot = candidates.splice(i, 1)[0];
    s.spawned.push({ id: '_probe', ...spot, scrap: 0 });
    const ok = reachableCount(s) === before - 1;
    s.spawned.pop();
    if (ok) return spot;
  }
  return null;
}

function drift(s, dt, events) {
  if (s.scene !== 'station') return;
  if (!s.flags.signal || s.spawned.length >= driftMax(s)) { if (s.spawned.length >= driftMax(s)) s.driftTimer = 0; return; }
  s.driftTimer += dt;
  while (s.driftTimer >= driftInterval(s) && s.spawned.length < driftMax(s)) {
    s.driftTimer -= driftInterval(s);
    const spot = findDriftSpot(s);
    if (!spot) break;
    const scrap = 1 + Math.floor(Math.random() * 3) + junkBonus(s);
    const d = { id: `x${s.nextDebrisId++}`, x: spot.x, y: spot.y, scrap, big: scrap >= 3 };
    s.spawned.push(d);
    events.push({ type: 'drift', at: { x: d.x, y: d.y } });
  }
}

// ---------- Drones ----------
// Drones fly in straight lines (over walls), so they don't need pathfinding.
// Runtime positions live in s.drones; only s.droneCount is meaningful in saves.

const DOCK = MACHINES.find(m => m.id === 'dock');
const HOME = { x: DOCK.x, y: DOCK.y - 0.6 };

function syncDroneBodies(s) {
  while (s.drones.length < s.droneCount) s.drones.push({ x: HOME.x + s.drones.length * 0.3, y: HOME.y, job: null, carry: 0, work: 0 });
  if (s.drones.length > s.droneCount) s.drones.length = s.droneCount;
}

function pickJob(s, drone) {
  const claimed = new Set(s.drones.filter(d => d !== drone && d.job).map(d => `${d.job.type}:${d.job.id}`));
  if (isRestored(s, 'recycler') && s.hopper >= DRONE_HOPPER_MIN && !claimed.has('machine:recycler')) return { type: 'machine', id: 'recycler' };
  let best = null, bestD = Infinity;
  for (const d of liveDebris(s)) {
    if (claimed.has(`debris:${d.id}`)) continue;
    const room = roomAt(d.x, d.y);
    if (!room || !roomAccessible(s, room)) continue;
    const dist = Math.hypot(d.x - drone.x, d.y - drone.y);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return best ? { type: 'debris', id: best.id } : null;
}

/** Moves a drone toward a point; returns true on arrival. */
function fly(drone, to, dt, speed = DRONE_SPEED) {
  const dx = to.x - drone.x, dy = to.y - drone.y, dist = Math.hypot(dx, dy), step = speed * dt;
  if (dist <= step) { drone.x = to.x; drone.y = to.y; return true; }
  drone.x += dx / dist * step; drone.y += dy / dist * step;
  return false;
}

function updateDrones(s, dt, events) {
  if (!isRestored(s, 'dock')) return;
  syncDroneBodies(s);
  for (const drone of s.drones) {
    if (drone.carry > 0) {
      // Returning home with cargo
      if (fly(drone, HOME, dt, droneSpeed(s))) {
        s.scrap += drone.carry;
        events.push({ type: 'gain', res: 'scrap', amount: drone.carry, at: { x: DOCK.x, y: DOCK.y }, drone: true });
        drone.carry = 0; drone.job = null;
      }
      continue;
    }
    if (drone.job && !isInteractive(s, drone.job)) { drone.job = null; drone.work = 0; }
    if (drone.job?.type === 'machine' && s.hopper === 0) { drone.job = null; drone.work = 0; }
    if (!drone.job) drone.job = pickJob(s, drone);
    if (!drone.job) { fly(drone, HOME, dt, droneSpeed(s)); continue; }
    const pos = targetPos(drone.job, s);
    const hover = { x: pos.x - 0.35, y: pos.y - 0.35 };
    if (!fly(drone, hover, dt, droneSpeed(s))) { drone.work = 0; continue; }
    drone.work += dt;
    if (drone.work < droneWork(s)) continue;
    drone.work = 0;
    if (drone.job.type === 'debris') {
      const d = liveDebris(s).find(x => x.id === drone.job.id);
      if (d) { removeDebris(s, d.id); drone.carry = d.scrap; events.push({ type: 'droneGrab', at: pos }); }
    } else if (s.hopper > 0) {
      drone.carry = s.hopper; s.hopper = 0; events.push({ type: 'droneGrab', at: pos });
    }
    drone.job = drone.carry ? drone.job : null;
  }
}

// ---------- Expeditions ----------

/** Ends an expedition. If oxygen ran out, half the haul is lost in the emergency recall. */
export function returnToStation(s, emergency, events = []) {
  const ex = s.expedition;
  const kept = emergency ? Math.floor(ex.haul / 2) : ex.haul;
  s.crystals += kept;
  s.scene = 'station';
  s.expedition = null;
  s.player = s.stationPlayer || { x: 3, y: 14 };
  s.stationPlayer = null;
  events.push({ type: 'scene', scene: 'station' });
  if (s.companion && kept > 0) s.flags.lumenTrip = true;
  if (kept) events.push({ type: 'gain', res: 'crystals', amount: kept, at: targetPos({ type: 'machine', id: 'shuttle' }) });
  const egg = ex.eggTaken ? ' The egg is safe in the nest in the Launch Bay.' : '';
  const message = emergency
    ? `Oxygen depleted! The shuttle's autopilot pulled you home. You kept ${kept} of ${ex.haul} crystals.${egg}`
    : `Back aboard with ${kept} crystal${kept === 1 ? '' : 's'}.${egg}`;
  if (emergency) events.push({ type: 'toast', message, error: true });
  return { ok: true, message, events, emergency };
}

// ---------- Swarms and turrets ----------

export const turretsBuilt = s => MACHINES.filter(m => m.kind === 'pad' && isRestored(s, m.id)).length;
export const shieldMax = s => EGG_SHIELD + (isRestored(s, 'projector') ? 5 : 0) + 3 * level(s, 'shield');
const shieldRegen = s => 2 + (isRestored(s, 'projector') ? 1 : 0) + level(s, 'shield');
/** Breaches that can spawn enemies right now: room open and enough swarms survived. */
export const activeBreaches = s => BREACHES.filter(b => roomAccessible(s, b.room) && s.swarmCount >= b.fromSwarm);

export function swarmStatus(s) {
  if (s.swarm) return `${s.swarm.mites.length + s.swarm.queue.length} enemies · shield ${Math.max(0, Math.ceil(s.eggShield))}/${shieldMax(s)}`;
  if (s.scene !== 'station') return 'paused while you\'re away';
  return `next swarm in ${Math.ceil(s.swarmTimer)}s`;
}

/** Where an enemy is, in fractional tile coordinates, from how far it has crawled along its route. */
export function mitePos(swarm, mite) {
  const p = swarm.paths[mite.route || 0], i = Math.min(p.length - 1, Math.floor(mite.d)), j = Math.min(p.length - 1, i + 1), f = mite.d - i;
  return { x: p[i].x + (p[j].x - p[i].x) * f, y: p[i].y + (p[j].y - p[i].y) * f };
}

function startSwarm(s, events) {
  const n = s.swarmCount;
  // Use 1 breach at first, more as swarms grow, but only those with a route to the nest.
  const routes = activeBreaches(s).map(b => ({ b, path: mitePath(s, b, EGG_SPOT) })).filter(r => r.path);
  if (!routes.length) { s.swarmTimer = 10; return; } // every route is blocked; try again shortly
  const use = routes.slice(-Math.min(routes.length, 1 + Math.floor(n / 4))); // newest breaches first
  const hp = miteHp(n);
  const queue = swarmRoster(n).map((type, i) => ({ type, route: i % use.length }));
  s.swarm = { paths: use.map(r => r.path), breaches: use.map(r => r.b.id), queue, spawnTimer: 0, mites: [], cool: {}, hp, nextId: 1, leaks: 0, regen: 0 };
  s.swarmCount += 1;
  for (const r of use) events.push({ type: 'swarm', at: { x: r.b.x, y: r.b.y } });
  const kinds = [...new Set(queue.map(q => q.type))].map(t => ENEMIES[t].name.toLowerCase() + 's').join(', ');
  const where = use.map(r => roomById(r.b.room).name).join(' and ');
  events.push({ type: 'toast', message: `Swarm ${s.swarmCount} incoming! ${queue.length} enemies (${kinds}) from the ${where}.`, error: true });
}

function endSwarm(s, won, events) {
  s.swarm = null;
  s.swarmTimer = SWARM_INTERVAL;
  const max = shieldMax(s);
  if (won === 'held') {
    events.push({ type: 'toast', message: `Too many enemies reached the nest. The shield held at ${Math.ceil(s.eggShield)}/${max}, but this swarm doesn't count as repelled. More turrets!`, error: true });
  } else if (won) {
    s.swarmsCleared += 1;
    s.eggShield = Math.min(max, s.eggShield + shieldRegen(s)); // the shield only partly recovers between swarms
    const scrap = 4 + s.swarmsCleared, crystals = 1 + Math.floor(s.swarmsCleared / 3);
    s.scrap += scrap; s.crystals += crystals;
    events.push({ type: 'toast', message: `Swarm repelled! The nest is safe. Salvaged ${scrap} scrap and ${crystals} crystal${crystals === 1 ? '' : 's'} from the remains.` });
    events.push({ type: 'gain', res: 'scrap', amount: scrap, at: { ...EGG_SPOT } });
  } else {
    const lost = Math.min(s.scrap, 10);
    s.scrap -= lost;
    s.eggShield = max;
    events.push({ type: 'toast', message: `The nest's shield collapsed! The swarm carried off ${lost} scrap and retreated. Build or upgrade turrets before the next one.`, error: true });
  }
}

function killEnemy(s, w, m, events) {
  m.dead = true;
  const reward = ENEMIES[m.type].reward;
  s.scrap += reward;
  events.push({ type: 'gain', res: 'scrap', amount: reward, at: mitePos(w, m), mite: true, enemy: m.type });
}

function updateSwarm(s, dt, events) {
  if (!s.flags.mites || s.scene !== 'station') return;
  if (s.eggShield > shieldMax(s)) s.eggShield = shieldMax(s);
  if (!s.swarm) {
    s.swarmTimer -= dt;
    if (s.swarmTimer <= 0) startSwarm(s, events);
    return;
  }
  const w = s.swarm;
  // Spawn the roster one at a time, alternating between breaches
  if (w.queue.length) {
    w.spawnTimer -= dt;
    if (w.spawnTimer <= 0) {
      const next = w.queue.shift(), e = ENEMIES[next.type];
      const hp = Math.max(1, Math.round(w.hp * e.hp));
      w.mites.push({ id: w.nextId++, type: next.type, route: next.route, d: 0, hp, max: hp });
      w.spawnTimer = MITE_SPAWN_GAP / Math.max(1, w.paths.length * 0.75);
    }
  }
  // Crawl (Shade slows enemies near the engineer)
  const slowR = shadeRadius(s);
  for (const m of w.mites) {
    let v = ENEMIES[m.type].speed;
    if (slowR) { const p = mitePos(w, m); if (Math.hypot(p.x - s.player.x, p.y - s.player.y) <= slowR) v *= shadeSlow(s); }
    m.d += v * dt;
  }
  for (const m of w.mites) {
    if (m.d < w.paths[m.route].length - 1) continue;
    m.dead = true;
    s.eggShield -= ENEMIES[m.type].damage;
    w.leaks += ENEMIES[m.type].damage;
    events.push({ type: 'eggHit', at: { ...EGG_SPOT }, enemy: m.type });
  }
  // Turrets target the enemy furthest along its route
  for (const pad of MACHINES) {
    if (pad.kind !== 'pad' || !isRestored(s, pad.id)) continue;
    const stats = TURRET_STATS[s.turretLevels[pad.id] || 1];
    w.cool[pad.id] = (w.cool[pad.id] || 0) - dt;
    if (w.cool[pad.id] > 0) continue;
    let best = null, bestProgress = -1;
    for (const m of w.mites) {
      if (m.dead) continue;
      const p = mitePos(w, m), progress = m.d / (w.paths[m.route].length - 1);
      if (Math.hypot(p.x - pad.x, p.y - pad.y) <= TURRET_RANGE && progress > bestProgress) { best = m; bestProgress = progress; }
    }
    if (!best) continue;
    w.cool[pad.id] = stats.cooldown;
    best.hp -= stats.damage * turretMultiplier(s);
    events.push({ type: 'zap', from: { x: pad.x, y: pad.y }, to: mitePos(w, best), pad: pad.id });
    if (best.hp <= 0) killEnemy(s, w, best, events);
  }
  // Companion abilities during a swarm
  if (s.companion === 'lumen') {
    s.lumenCool = (s.lumenCool || 0) - dt;
    const near = w.mites.filter(m => !m.dead && Math.hypot(mitePos(w, m).x - s.player.x, mitePos(w, m).y - s.player.y) <= lumenRange(s));
    if (s.lumenCool <= 0 && near.length) {
      s.lumenCool = LUMEN_COOLDOWN;
      events.push({ type: 'lumenPulse', at: { ...s.player } });
      for (const m of near) { m.hp -= lumenDamage(s); if (m.hp <= 0) killEnemy(s, w, m, events); }
    }
  }
  if (s.companion === 'tide' && s.eggShield < shieldMax(s)) {
    w.regen += dt;
    const every = 15 / (1 + 0.2 * level(s, 'lumen'));
    if (w.regen >= every) { w.regen -= every; s.eggShield = Math.min(shieldMax(s), s.eggShield + 1); events.push({ type: 'shieldUp', at: { ...EGG_SPOT } }); }
  }
  w.mites = w.mites.filter(m => !m.dead);
  if (s.eggShield <= 0) endSwarm(s, false, events);
  else if (!w.queue.length && !w.mites.length) endSwarm(s, w.leaks <= 2 + Math.floor(s.swarmCount / 4) ? true : 'held', events);
}

/** Upgrade buttons for a machine's card: every track on it, open or not, with why. */
export function upgradeOptions(s, m) {
  return UPGRADE_TRACKS.filter(t => t.machine === m.id && !(t.requires && !s.flags[t.requires])).map(t => {
    const lvl = level(s, t.id), blocked = trackBlocked(s, t), cost = nextCost(s, t);
    return {
      id: t.id,
      label: `${t.name} · Lv ${lvl}${lvl >= t.max ? ' (max)' : ` → ${lvl + 1}`}`,
      meta: blocked ? blocked : `${t.desc} Cost: ${costText(cost)}.`,
      enabled: !blocked && canAfford(s, cost),
      recommended: recommendUpgrade(s).track?.id === t.id,
    };
  });
}

/**
 * The single upgrade recommendation shared by the objective card, the gold beacon and the card highlight.
 * Prefers the cheapest affordable open track; otherwise the cheapest open track plus a feasible route to
 * its first missing resource. Returns { track, cost, affordable, target, missing } or { maxed: true, target: null }.
 */
export function recommendUpgrade(s, from = s.player) {
  const open = openTracks(s); // already sorted cheapest first
  if (!open.length) {
    const maxed = UPGRADE_TRACKS.every(t => level(s, t.id) >= t.max);
    if (maxed) return { maxed: true, track: null, target: null };
    // Something is locked behind a prerequisite: restore the Research Bench or fly for crystals.
    return { track: null, target: isRestored(s, 'lab') ? { type: 'machine', id: 'shuttle' } : { type: 'machine', id: 'lab' } };
  }
  const machineTarget = t => ({ type: 'machine', id: t.machine });
  const affordable = open.find(t => canAfford(s, nextCost(s, t)));
  if (affordable) return { track: affordable, cost: nextCost(s, affordable), affordable: true, target: machineTarget(affordable), missing: null };
  const track = open[0], cost = nextCost(s, track);
  const missing = ['parts', 'scrap', 'crystals'].find(k => (cost[k] || 0) > (s[k] || 0));
  let target;
  if (missing === 'parts') {
    const fab = isRestored(s, 'fabricator') && (s.craft.queue > 0 || canAfford(s, CRAFT_COST));
    target = fab ? { type: 'machine', id: 'fabricator' } : scrapSource(s, from);
  } else if (missing === 'scrap') target = scrapSource(s, from);
  else target = { type: 'machine', id: 'shuttle' }; // crystals come from KX-7 (and swarms)
  return { track, cost, affordable: false, target: target || { type: 'machine', id: 'shuttle' }, missing };
}

// ---------- Hazards, nest and companions ----------

/** Vents erupt for VENT_ERUPT seconds once per period (phase-shifted per vent). */
export function ventActive(h, time) {
  return ((time + h.phase) % h.period) < VENT_ERUPT;
}
/** 0..1 warning glow in the seconds before a vent erupts (presentation and tests). */
export function ventWarning(h, time) {
  const t = (time + h.phase) % h.period;
  return t >= VENT_ERUPT && t > h.period - 1.2 ? (t - (h.period - 1.2)) / 1.2 : 0;
}

/** Buttons on the nest card: feed each egg, or bond with a hatched companion (one active at a time). */
export function nestOptions(s) {
  const opts = [];
  for (const sp of SPECIES) {
    if (sp.id in s.eggs) {
      const w = s.eggs[sp.id];
      opts.push({ id: `feed:${sp.id}`, kind: 'feed', species: sp.id, label: `Feed ${sp.name} egg · warmth ${w}/${HATCH_FEEDS}`,
        meta: canAfford(s, FEED_COST) ? `${costText(FEED_COST)}. Hatches after ${HATCH_FEEDS} feedings. ${sp.ability}` : `Needs ${missingText(s, FEED_COST)} more. ${sp.ability}`,
        enabled: canAfford(s, FEED_COST) });
    }
  }
  for (const sp of SPECIES) {
    if (s.hatched[sp.id] && s.companion !== sp.id) {
      opts.push({ id: `bond:${sp.id}`, kind: 'bond', species: sp.id, label: `Bond with ${sp.name}`, meta: `Swap your companion. ${sp.ability}`, enabled: true });
    }
  }
  return opts;
}
function nestAction(s, target) {
  const opts = nestOptions(s);
  if (target.upgrade) return opts.find(o => o.id === target.upgrade) || null;
  return opts.find(o => o.kind === 'feed' && o.species === 'lumen') || opts.find(o => o.kind === 'feed') || null;
}
