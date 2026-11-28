// Run with: node --test tests/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, sanitize, load, save, SAVE_KEY } from '../src/state.js';
import {
  interact, tick, syncDoors, objectiveTarget, currentObjective, powerCap, powerFree,
  targetPos, applyOffline, describe, workTime, findDriftSpot, maxOxygen, stationRank, activeBreaches, nestOptions, driftMax, shieldMax, upgradeCost, trackBlocked, trackById, level, hopperCap,
} from '../src/systems.js';
import { pathToAdjacent, findPath, passable, liveDebris, AST, mitePath, generateAsteroid, hazardAt } from '../src/map.js';
import { DEBRIS, MACHINES, DOORS, SPAWN, RECYCLE_INTERVAL, HOPPER_CAP, DRIFT_MAX, DRIFT_INTERVAL, BREACH, EGG_SPOT } from '../src/data.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
};

/** Plays the game the way the guidance beacon suggests. Returns stats. */
function autoplay(s, maxSteps = 1500, until = 'goals') {
  let seconds = 0, steps = 0;
  const advance = dt => { seconds += dt; tick(s, dt); syncDoors(s); };
  syncDoors(s);
  while (currentObjective(s).id !== until && steps++ < maxSteps) {
    const target = objectiveTarget(s);
    assert.ok(target, `no target for objective ${currentObjective(s).id}`);
    const path = pathToAdjacent(s, s.player, targetPos(target, s));
    assert.ok(path, `no path to ${target.type}:${target.id} during ${currentObjective(s).id}`);
    advance((path.length - 1) / 3.2);
    s.player = path[path.length - 1];
    let act = target;
    if (target.type === 'machine' && ['research', 'goals'].includes(currentObjective(s).id)) {
      const opt = (describe(s, target).upgrades || []).find(o => o.enabled);
      if (opt) act = { ...target, upgrade: opt.id };
    }
    advance(workTime(s, act));
    const result = interact(s, act);
    if (!result.ok) advance(1); // waiting on the recycler or fabricator
    syncDoors(s);
  }
  return { seconds, steps };
}

test('the station map is connected for every debris pile and machine once all doors are open', () => {
  const s = newState();
  for (const d of DOORS) s.doors[d.id] = true;
  s.cleared = DEBRIS.map(d => d.id);
  for (const item of [...DEBRIS, ...MACHINES]) {
    const st = { ...s, cleared: s.cleared.filter(id => id !== item.id) };
    assert.ok(pathToAdjacent(st, SPAWN, item), `${item.id} unreachable`);
  }
});

test('with nothing cleared, every debris pile in the starting rooms is reachable', () => {
  const s = newState();
  const start = DEBRIS.filter(d => d.x <= 12 && d.y >= 7 && d.y <= 12);
  for (const d of start) assert.ok(pathToAdjacent(s, SPAWN, d), `${d.id} blocked`);
});

test('the full milestone can be completed by following the guidance beacon', () => {
  const s = newState();
  const { seconds, steps } = autoplay(s);
  assert.equal(currentObjective(s).id, 'goals');
  assert.ok(s.flags.signal);
  assert.ok(s.droneCount >= 2);
  assert.ok(s.flags.egg, 'recovered the egg');
  assert.equal(s.scene, 'station');
  assert.ok(Object.keys(s.upgrades).length >= 1, 'installed an upgrade');
  assert.ok(s.swarmsCleared >= 3, 'survived three swarms');
  assert.ok(s.flags.hatched && s.flags.lumenTrip, 'hatched Lumen and took it to KX-7');
  assert.equal(s.courierStage, 3, 'repaired the courier');
  assert.ok(stationRank(s) >= 1);
  console.log(`autoplay: ${seconds.toFixed(0)}s, ${steps} steps, swarms ${s.swarmCount}, cleared ${s.swarmsCleared}, turrets ${Object.keys(s.machines).filter(k => k.startsWith('p')).length}`);
  assert.equal(powerCap(s), 7);
  assert.ok(powerFree(s) >= 0);
  // A sanity check on pacing: the run should take a few minutes, not seconds or hours.
  assert.ok(seconds > 120 && seconds < 3600, `took ${seconds.toFixed(0)}s over ${steps} steps`);
});

test('the reactor cannot be repaired without scrap, and power opens the workshop', () => {
  const s = newState();
  const r = interact(s, { type: 'machine', id: 'reactor' });
  assert.equal(r.ok, false);
  s.scrap = 6;
  assert.equal(interact(s, { type: 'machine', id: 'reactor' }).ok, true);
  assert.equal(s.scrap, 0);
  const events = syncDoors(s);
  assert.ok(events.some(e => e.id === 'workshop'));
  assert.ok(passable(s, 10, 6));
  assert.equal(passable(s, 13, 10), false, 'solar bulkhead stays jammed');
});

test('machines that draw power refuse to start without free power', () => {
  const s = newState();
  s.scrap = 100; s.parts = 10;
  s.machines.reactor = true; // 4 power
  for (const id of ['recycler', 'fabricator']) assert.ok(interact(s, { type: 'machine', id }).ok);
  assert.equal(powerFree(s), 2);
  const comms = interact(s, { type: 'machine', id: 'comms' });
  assert.equal(comms.ok, false);
  assert.match(comms.message, /power/);
});

test('recycler and fabricator produce over time', () => {
  const s = newState();
  s.machines.reactor = s.machines.recycler = s.machines.fabricator = true;
  tick(s, RECYCLE_INTERVAL * 3 + 0.1);
  assert.equal(s.hopper, 3);
  tick(s, 1000);
  assert.equal(s.hopper, HOPPER_CAP);
  s.scrap = 6;
  interact(s, { type: 'machine', id: 'fabricator' });
  interact(s, { type: 'machine', id: 'fabricator' });
  assert.equal(s.scrap, 0);
  tick(s, 10);
  assert.equal(s.parts, 2);
});

test('offline progress fills the hopper', () => {
  const s = newState(0);
  s.machines.reactor = s.machines.recycler = true;
  s.savedAt = 0;
  const got = applyOffline(s, 60_000);
  assert.equal(s.hopper, HOPPER_CAP);
  assert.equal(got.hopper, HOPPER_CAP);
});

test('saves round-trip and bad data is rejected', () => {
  const store = memoryStorage();
  const s = newState();
  s.scrap = 7; s.cleared = ['c1']; s.machines.reactor = true; s.player = { x: 9, y: 11 };
  save(store, s);
  const loaded = load(store);
  assert.equal(loaded.scrap, 7);
  assert.deepEqual(loaded.cleared, ['c1']);
  assert.equal(loaded.machines.reactor, true);
  assert.deepEqual(loaded.player, { x: 9, y: 11 });

  store.setItem(SAVE_KEY, '{not json');
  assert.equal(load(store).scrap, 0);
  const evil = sanitize({ version: 3, scrap: -5, cleared: ['zzz', 'c1', 'c1'], machines: { nope: true }, player: { x: 9, y: 9 } });
  assert.equal(evil.scrap, 0);
  assert.deepEqual(evil.cleared, ['c1']);
  assert.deepEqual(evil.machines, {});
  assert.deepEqual(evil.player, SPAWN, 'cannot spawn inside the reactor');
});

test('every interactable has inspector text', () => {
  const s = newState();
  for (const d of DEBRIS) assert.ok(describe(s, { type: 'debris', id: d.id }).title);
  for (const m of MACHINES) assert.ok(describe(s, { type: 'machine', id: m.id }).title);
  for (const d of DOORS) assert.ok(describe(s, { type: 'door', id: d.id }).title);
});

test('pathfinding avoids debris', () => {
  const s = newState();
  const p = findPath(s, { x: 8, y: 11 }, { x: 8, y: 7 });
  assert.ok(p);
  assert.ok(!p.some(t => t.x === 7 && t.y === 7));
});

test('drifting junk never walls off any part of the station', () => {
  const s = newState();
  for (const d of DOORS) s.doors[d.id] = true;
  s.machines.reactor = true; s.flags.signal = true;
  for (let round = 0; round < 40; round++) {
    s.spawned = []; s.cleared = [];
    tick(s, DRIFT_INTERVAL * (DRIFT_MAX + 2));
    assert.equal(s.spawned.length, DRIFT_MAX);
    for (const m of MACHINES) assert.ok(pathToAdjacent(s, s.player, m), `round ${round}: ${m.id} cut off`);
    for (const d of liveDebris(s)) assert.ok(pathToAdjacent(s, s.player, d), `round ${round}: debris ${d.id} cut off`);
  }
});

test('drones salvage debris and empty the recycler on their own', () => {
  const s = newState();
  for (const d of DOORS) s.doors[d.id] = true;
  Object.assign(s.machines, { reactor: true, recycler: true, solar: true, dock: true });
  s.droneCount = 2;
  s.hopper = HOPPER_CAP;
  const before = liveDebris(s).length;
  let gained = 0;
  for (let i = 0; i < 600; i++) for (const e of tick(s, 0.1)) if (e.type === 'gain' && e.drone) gained += e.amount;
  assert.ok(liveDebris(s).length < before, 'drones cleared some debris');
  assert.ok(gained > HOPPER_CAP, `drones delivered ${gained} scrap`);
  assert.equal(s.scrap, gained);
});

test('drones are capped and cost parts', () => {
  const s = newState();
  s.machines.reactor = true; s.machines.dock = true; s.droneCount = 1;
  assert.equal(interact(s, { type: 'machine', id: 'dock' }).ok, false);
  s.parts = 10; s.scrap = 20;
  assert.ok(interact(s, { type: 'machine', id: 'dock' }).ok);
  assert.ok(interact(s, { type: 'machine', id: 'dock' }).ok);
  assert.equal(interact(s, { type: 'machine', id: 'dock' }).ok, false);
  assert.equal(s.droneCount, 3);
});

test('milestone 0.3 saves upgrade and keep their progress', () => {
  const store = memoryStorage();
  store.setItem('hollow-orbit-save-v3', JSON.stringify({ version: 3, scrap: 9, parts: 2, cleared: ['c1'], machines: { reactor: true, comms: true }, flags: { signal: true }, doors: { workshop: true } }));
  const s = load(store);
  assert.equal(s.scrap, 9);
  assert.equal(s.machines.comms, true);
  assert.deepEqual(s.spawned, []);
  assert.equal(s.droneCount, 0);
});

test('saved drifted junk is validated', () => {
  const s = sanitize({ version: 4, spawned: [{ id: 'x1', x: 8, y: 8, scrap: 2 }, { id: 'x2', x: 9, y: 9, scrap: 2 }, { id: 'bad', x: 8, y: 10, scrap: 2 }, { id: 'x3', x: 8, y: 8, scrap: 99 }] });
  assert.deepEqual(s.spawned.map(d => d.id), ['x1'], 'reactor tile, bad id and duplicate tile rejected');
});

test('a drift spot is only chosen in rooms the player can reach', () => {
  const s = newState();
  s.flags.signal = true;
  for (let i = 0; i < 30; i++) {
    const spot = findDriftSpot(s);
    assert.ok(spot);
    assert.ok(spot.x <= 12 && spot.y >= 7 && spot.y <= 12, 'core or cargo only');
  }
});

test('paths prefer straight runs over zig-zags', () => {
  const s = newState();
  s.cleared = DEBRIS.map(d => d.id);
  const p = findPath(s, { x: 7, y: 7 }, { x: 12, y: 12 });
  let turns = 0;
  for (let i = 2; i < p.length; i++) {
    const a = [p[i - 1].x - p[i - 2].x, p[i - 1].y - p[i - 2].y], b = [p[i].x - p[i - 1].x, p[i].y - p[i - 1].y];
    if (a[0] !== b[0] || a[1] !== b[1]) turns++;
  }
  assert.equal(p.length, 11);
  assert.ok(turns <= 1, `path turned ${turns} times`);
});

const onAsteroid = () => {
  const s = newState();
  Object.assign(s.machines, { reactor: true, shuttle: true });
  assert.ok(interact(s, { type: 'machine', id: 'shuttle' }).ok);
  return s;
};

test('every crystal node, the egg and the pod are reachable on the asteroid', () => {
  const s = onAsteroid();
  assert.equal(s.scene, 'asteroid');
  for (const n of AST.nodes) assert.ok(pathToAdjacent(s, s.player, n), `node ${n.id}`);
  assert.ok(pathToAdjacent(s, s.player, AST.egg), 'egg');
  assert.ok(pathToAdjacent(s, s.player, AST.pod), 'pod');
});

test('running out of oxygen recalls the engineer and costs half the haul', () => {
  const s = onAsteroid();
  s.expedition.haul = 7;
  const events = tick(s, maxOxygen(s) + 1);
  assert.equal(s.scene, 'station');
  assert.equal(s.crystals, 3);
  assert.ok(events.some(e => e.type === 'toast'));
  assert.ok(passable(s, s.player.x, s.player.y));
});

test('returning by pod keeps the whole haul and the egg', () => {
  const s = onAsteroid();
  interact(s, { type: 'egg', id: 'egg' });
  interact(s, { type: 'node', id: 'n1' });
  assert.equal(interact(s, { type: 'node', id: 'n1' }).ok, false, 'cannot mine twice');
  interact(s, { type: 'pod', id: 'pod' });
  assert.equal(s.crystals, 2);
  assert.ok(s.flags.egg);
  assert.equal(currentObjective(s).id === 'expedition', false);
});

test('a save made mid-expedition reopens on the station with the haul', () => {
  const s = onAsteroid();
  s.expedition.haul = 4;
  const raw = JSON.parse(JSON.stringify(s));
  const loaded = sanitize(raw);
  assert.equal(loaded.scene, 'station');
  assert.equal(loaded.crystals, 4);
  assert.ok(passable(loaded, loaded.player.x, loaded.player.y));
});

test('upgrade tracks level up with rising costs and change the tuning', () => {
  const s = newState();
  Object.assign(s.machines, { reactor: true, recycler: true, shuttle: true, lab: true, dock: true });
  s.scrap = 500; s.parts = 100; s.crystals = 100;
  const up = id => interact(s, { type: 'machine', id: trackById(id).machine, upgrade: id });
  const first = upgradeCost(trackById('reactor'), 0), second = upgradeCost(trackById('reactor'), 1);
  assert.ok(second.scrap > first.scrap, 'costs rise each level');
  assert.ok(up('reactor').ok);
  assert.equal(powerCap(s), 5, 'reactor level adds power');
  assert.ok(up('oxygen').ok);
  assert.equal(maxOxygen(s), 95);
  assert.ok(up('recycler').ok);
  assert.equal(hopperCap(s), 12);
  assert.equal(stationRank(s), 3);
  assert.equal(up('fab').ok, false, 'fabricator not restored');
  assert.match(trackBlocked(s, trackById('berths')), /rank 5/);
});

test('reaching a rank unlocks new tracks', () => {
  const s = newState();
  Object.assign(s.machines, { reactor: true, dock: true });
  s.scrap = 2000; s.parts = 500; s.crystals = 500;
  let unlocked = false;
  for (let i = 0; i < 5; i++) {
    const r = interact(s, { type: 'machine', id: 'reactor', upgrade: 'reactor' });
    if (r.events.some(e => e.type === 'toast' && /Drone berths/.test(e.message))) unlocked = true;
  }
  assert.ok(unlocked);
  assert.equal(trackBlocked(s, trackById('berths')), null);
});

test('pre-0.9 one-off upgrades become levels', () => {
  const s = sanitize({ version: 8, upgrades: { tanks: true, compressor: true }, machines: { reactor: true } });
  assert.equal(level(s, 'oxygen'), 2);
  assert.equal(level(s, 'recycler'), 2);
});

test('the endless goal never stalls: autoplay keeps ranking up', () => {
  const s = newState();
  autoplay(s);
  const rank = stationRank(s);
  let steps = 0;
  const advance = dt => { tick(s, dt); syncDoors(s); };
  while (steps++ < 600) {
    const target = objectiveTarget(s);
    assert.ok(target, 'always a next step');
    const path = pathToAdjacent(s, s.player, targetPos(target, s));
    assert.ok(path, `no path to ${target.type}:${target.id}`);
    advance((path.length - 1) / 3.2); s.player = path[path.length - 1];
    advance(workTime(s, target));
    let t = target;
    if (target.type === 'machine') { const opt = (describe(s, target).upgrades || []).find(o => o.enabled); if (opt) t = { ...target, upgrade: opt.id }; }
    if (!interact(s, t).ok) advance(1);
  }
  console.log(`endless: rank ${rank} -> ${stationRank(s)}`);
  assert.ok(stationRank(s) >= rank + 8, `rank only reached ${stationRank(s)}`);
});

test('mites have a route from the breach to the egg with every pad built', () => {
  const s = newState();
  for (const d of DOORS) s.doors[d.id] = true;
  s.flags.mites = true;
  for (const m of MACHINES) if (m.kind === 'pad') s.machines[m.id] = true;
  assert.ok(mitePath(s, BREACH, EGG_SPOT));
  for (const m of MACHINES) assert.ok(pathToAdjacent(s, SPAWN, m), `${m.id} reachable with pads built`);
});

test('turrets kill mites; an undefended egg loses its shield and some scrap', () => {
  const s = newState();
  for (const d of DOORS) s.doors[d.id] = true;
  s.flags.mites = true; s.swarmTimer = 0; s.scrap = 30;
  // Three undefended swarms (3 + 5 + 7 mites) must break a 10-point shield at least once.
  let failed = false;
  for (let i = 0; i < 6000 && s.swarmCount < 4; i++) {
    const before = s.scrap;
    for (const e of tick(s, 0.1)) if (e.type === 'toast' && /collapsed/.test(e.message)) failed = s.scrap < before || before === 0;
    if (!s.swarm) s.swarmTimer = Math.min(s.swarmTimer, 1);
  }
  assert.ok(failed, 'an undefended egg eventually loses its shield, and mites carry off scrap');
  assert.equal(s.swarmsCleared, 0, 'swarms that reach the egg are not counted as repelled');
  const before = s.swarmsCleared, started = s.swarmCount;
  for (const m of MACHINES) if (m.kind === 'pad') { s.machines[m.id] = true; s.turretLevels[m.id] = 2; }
  while (s.swarm) tick(s, 0.1);
  s.swarmTimer = 0;
  const cleared = s.swarmsCleared;
  for (let i = 0; i < 3000 && (s.swarmCount === started || s.swarm); i++) tick(s, 0.1);
  assert.ok(before >= 0 && s.swarmsCleared === cleared + 1, 'a fully defended swarm is repelled');
});

test('feeding the egg three times hatches Lumen', () => {
  const s = newState();
  s.flags.egg = true; s.eggs.lumen = 0; s.crystals = 8;
  const nest = { type: 'nest', id: 'nest' };
  assert.ok(interact(s, nest).ok);
  assert.ok(interact(s, nest).ok);
  assert.equal(interact(s, nest).ok, false, 'needs 9 crystals in total');
  assert.equal(s.eggs.lumen, 2);
  s.crystals = 3;
  const r = interact(s, nest);
  assert.ok(r.events.some(e => e.type === 'hatch'));
  assert.ok(s.flags.hatched);
  assert.equal(workTime(s, nest), 0, 'nothing more to do at the empty cradle');
});

test('Lumen pulses at mites near the engineer and boosts crystal yields', () => {
  const s = newState();
  for (const d of DOORS) s.doors[d.id] = true;
  s.flags.mites = true; s.flags.hatched = true; s.hatched.lumen = true; s.companion = 'lumen'; s.swarmTimer = 0;
  s.player = { ...BREACH, x: BREACH.x - 1 };
  let pulses = 0;
  for (let i = 0; i < 400 && s.swarmCount < 2; i++) for (const e of tick(s, 0.1)) if (e.type === 'lumenPulse') pulses++;
  assert.ok(pulses > 0, 'Lumen pulsed');
  assert.equal(s.swarmsCleared, 1, 'Lumen alone can stop a small swarm at the breach');
  const a = onAsteroid();
  a.flags.hatched = true; a.companion = 'lumen';
  interact(a, { type: 'node', id: 'n1' });
  assert.equal(a.expedition.haul, 3);
});

test('the courier is repaired in three ordered stages, then charts sectors', () => {
  const s = newState();
  s.machines.reactor = true; s.scrap = 20; s.parts = 10; s.crystals = 20;
  const c = { type: 'machine', id: 'courier' };
  assert.ok(interact(s, c).ok);
  assert.ok(interact(s, c).ok);
  assert.equal(s.crystals, 12);
  assert.ok(interact(s, c).events.some(e => e.type === 'courierReady'));
  assert.ok(describe(s, c).upgrades.some(u => u.id === 'sector'), 'sector charting offered once repaired');
});

// ---------- 1.0 expansion ----------

test('procedural asteroids: every node, egg and the pod are reachable across seeds and sectors', () => {
  const sigs = new Set();
  for (let seed = 1; seed <= 120; seed++) {
    const sector = seed % 12;
    const a = generateAsteroid(seed * 7919, { sector, egg: seed % 3 ? null : 'tide' });
    const s = newState(); s.scene = 'asteroid'; s.expedition = { mined: [], o2: 99, haul: 0 };
    sigs.add(a.nodes.map(n => `${n.x},${n.y}`).join(';'));
    assert.ok(a.nodes.length >= 6, `seed ${seed}: ${a.nodes.length} nodes`);
    assert.ok(!hazardAt(a.spawn.x, a.spawn.y), 'never land on a hazard');
    for (const n of a.nodes) assert.ok(pathToAdjacent(s, a.spawn, n), `seed ${seed}: node ${n.id} unreachable`);
    if (a.egg) assert.ok(pathToAdjacent(s, a.spawn, a.egg), `seed ${seed}: egg unreachable`);
    assert.ok(pathToAdjacent(s, a.spawn, a.pod), 'pod reachable');
  }
  assert.ok(sigs.size > 110, 'layouts differ between seeds');
});

test('deeper sectors are larger and more hazardous', () => {
  const shallow = generateAsteroid(99, { sector: 0 }), sh = { n: shallow.nodes.length, h: shallow.hazards.length };
  const deep = generateAsteroid(99, { sector: 12 });
  assert.ok(deep.nodes.length > sh.n);
  assert.ok(deep.hazards.length > sh.h);
});

test('vents cost oxygen once per eruption, radiation drains while standing in it', () => {
  const s = onAsteroid();
  const vent = AST.hazards.find(h => h.type === 'vent');
  s.player = { x: vent.x, y: vent.y };
  // advance to the start of an eruption
  s.expedition.time = vent.period - vent.phase % vent.period - 0.05;
  const o2 = s.expedition.o2;
  let hits = 0;
  for (let i = 0; i < 20; i++) for (const e of tick(s, 0.1)) if (e.type === 'ventHit') hits++;
  assert.equal(hits, 1);
  assert.ok(o2 - s.expedition.o2 > 8, 'eruption cost oxygen');
  const rad = { type: 'rad', x: s.player.x, y: s.player.y };
  AST.hazards.push(rad);
  AST.hazards.splice(AST.hazards.indexOf(vent), 1);
  const before = s.expedition.o2;
  tick(s, 1);
  assert.ok(before - s.expedition.o2 > 2, 'radiation drains faster than normal');
});

test('the route steers around hazards when a safe detour exists', () => {
  generateAsteroid(4242, { sector: 6 });
  const s = newState(); s.scene = 'asteroid'; s.expedition = { mined: [], o2: 99, haul: 0 };
  let avoided = 0, total = 0;
  for (const n of AST.nodes) {
    const p = pathToAdjacent(s, AST.spawn, n); if (!p) continue;
    total++; if (!p.slice(1).some(t => hazardAt(t.x, t.y))) avoided++;
  }
  assert.ok(avoided >= total - 2, `${avoided}/${total} routes avoid hazards`);
});

test('swarms grow to several breaches and three enemy types', () => {
  const s = newState();
  for (const d of DOORS) s.doors[d.id] = true;
  s.flags.mites = true; s.swarmCount = 9; s.swarmTimer = 0;
  assert.equal(activeBreaches(s).length, 5);
  tick(s, 0.1);
  assert.ok(s.swarm.paths.length >= 3, `${s.swarm.paths.length} breaches in use`);
  const kinds = new Set(s.swarm.queue.map(q => q.type).concat(s.swarm.mites.map(m => m.type)));
  assert.deepEqual([...kinds].sort(), ['brute', 'mite', 'skitter']);
  // An undefended brute knocks 3 points off the shield
  const shield = s.eggShield;
  let hit = null;
  // keep the shield topped up so the swarm lasts until the slow brutes arrive
  for (let i = 0; i < 6000 && !hit && s.swarm; i++) for (const e of (s.eggShield = shieldMax(s), tick(s, 0.1))) if (e.type === 'eggHit' && e.enemy === 'brute') hit = e;
  assert.ok(hit, 'a brute reached the nest');
});

test('eggs of every species turn up on expeditions; one companion at a time', () => {
  const s = newState();
  Object.assign(s.machines, { reactor: true, shuttle: true });
  s.flags.egg = true; s.hatched.lumen = true; s.companion = 'lumen'; s.flags.hatched = true;
  for (let i = 0; i < 40 && Object.keys(s.eggs).length < 3; i++) {
    interact(s, { type: 'machine', id: 'shuttle' });
    if (AST.egg) interact(s, { type: 'egg', id: 'egg' });
    interact(s, { type: 'pod', id: 'pod' });
  }
  assert.deepEqual(Object.keys(s.eggs).sort(), ['cinder', 'shade', 'tide']);
  s.crystals = 100;
  const nest = { type: 'nest', id: 'nest' };
  for (let i = 0; i < 3; i++) interact(s, { ...nest, upgrade: 'feed:cinder' });
  assert.ok(s.hatched.cinder);
  assert.equal(s.companion, 'cinder', 'the newly hatched alien becomes the companion');
  assert.ok(nestOptions(s).some(o => o.id === 'bond:lumen'), 'Lumen can be swapped back in');
  // Cinder: +1 scrap per salvage
  const before = s.scrap;
  interact(s, { type: 'debris', id: 'c1' });
  assert.equal(s.scrap - before, 3);
  assert.ok(interact(s, { ...nest, upgrade: 'bond:lumen' }).ok);
  assert.equal(s.companion, 'lumen');
});

test('rank doors open the expansion wing; its machines work', () => {
  const s = newState();
  s.machines.reactor = true; s.upgrades.reactor = 3;
  syncDoors(s);
  assert.ok(s.doors.hydro, 'hydroponics opens at rank 3');
  assert.ok(!s.doors.vault);
  s.machines.garden = true;
  tick(s, 200);
  assert.ok(s.garden >= 4);
  interact(s, { type: 'machine', id: 'garden' });
  assert.ok(s.crystals >= 4);
  const base = driftMax(s);
  s.machines.magnet = true;
  assert.equal(driftMax(s), base + 4);
  const sh = shieldMax(s);
  s.machines.projector = true;
  assert.equal(shieldMax(s), sh + 5);
});

test('pre-1.0 saves keep Lumen as the companion', () => {
  const s = sanitize({ version: 9, flags: { egg: true, hatched: true }, machines: { reactor: true } });
  assert.equal(s.companion, 'lumen');
  assert.ok(s.hatched.lumen);
  const e = sanitize({ version: 9, flags: { egg: true }, eggWarmth: 2 });
  assert.equal(e.eggs.lumen, 2);
});
