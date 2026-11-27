// Run with: node --test tests/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, sanitize, load, save, SAVE_KEY } from '../src/state.js';
import {
  interact, tick, syncDoors, objectiveTarget, currentObjective, powerCap, powerFree,
  targetPos, applyOffline, describe, workTime,
} from '../src/systems.js';
import { pathToAdjacent, findPath, passable } from '../src/map.js';
import { DEBRIS, MACHINES, DOORS, SPAWN, RECYCLE_INTERVAL, HOPPER_CAP } from '../src/data.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
};

/** Plays the game the way the guidance beacon suggests. Returns stats. */
function autoplay(s, maxSteps = 500) {
  let seconds = 0, steps = 0;
  const advance = dt => { seconds += dt; tick(s, dt); syncDoors(s); };
  syncDoors(s);
  while (currentObjective(s).id !== 'done' && steps++ < maxSteps) {
    const target = objectiveTarget(s);
    assert.ok(target, `no target for objective ${currentObjective(s).id}`);
    const path = pathToAdjacent(s, s.player, targetPos(target));
    assert.ok(path, `no path to ${target.type}:${target.id} during ${currentObjective(s).id}`);
    advance((path.length - 1) / 3.2);
    s.player = path[path.length - 1];
    advance(workTime(s, target));
    const result = interact(s, target);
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
  assert.equal(currentObjective(s).id, 'done');
  assert.ok(s.flags.signal);
  assert.equal(powerCap(s), 7);
  assert.ok(powerFree(s) >= 0);
  // A sanity check on pacing: the run should take a few minutes, not seconds or hours.
  assert.ok(seconds > 60 && seconds < 1200, `took ${seconds.toFixed(0)}s over ${steps} steps`);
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
