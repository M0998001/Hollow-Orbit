// Economy model: measures a guided expedition with the real rules and compares upgrade cost curves.
// Run: node tools/economy.mjs   (dev tool; not loaded by the game)
import { newState } from '../src/state.js';
import { interact, tick, syncDoors, objectiveTarget, targetPos, workTime, upgradeCost, trackById, nodeYield } from '../src/systems.js';
import { pathToAdjacent, AST } from '../src/map.js';

/** One guided expedition at the given sector/bond levels. Returns { haul, seconds }. */
export function guidedTrip({ sector = 0, bond = 0, oxygen = 0, hatched = true } = {}) {
  const s = newState();
  Object.assign(s.machines, { reactor: true, shuttle: true });
  Object.assign(s.flags, { egg: true, hatched, lumenTrip: true });
  Object.assign(s.upgrades, { sector, lumen: bond, oxygen });
  let seconds = 0;
  const adv = dt => { seconds += dt; tick(s, dt); syncDoors(s); };
  interact(s, { type: 'machine', id: 'shuttle' });
  for (let i = 0; i < 200 && s.scene === 'asteroid'; i++) {
    const t = objectiveTarget(s);
    const path = pathToAdjacent(s, s.player, targetPos(t, s));
    adv((path.length - 1) / 3.2); s.player = path[path.length - 1];
    adv(workTime(s, t));
    if (s.scene === 'asteroid') interact(s, t);
  }
  return { haul: s.crystals, seconds: Math.round(seconds) };
}

const oldCost = (base, g, L) => Math.round(base * Math.pow(g, L));
const OLD_GROWTH = { reactor: 1.55, recycler: 1.5, sector: 1.7 };
if (process.argv[1] && process.argv[1].endsWith('economy.mjs')) {
  const sector = trackById('sector');
  console.log('### Sector charting (crystals). Buying level L+1 at level L; Lumen hatched, bond = min(9, L/2).\n');
  console.log('| Level L | Old cost | New cost | Guided haul per trip (old → new guidance) | Trips old | Trips new |');
  console.log('|---|---|---|---|---|---|');
  for (const L of [1, 5, 10, 20, sector.max - 1]) {
    const opts = { sector: L, bond: Math.min(9, Math.floor(L / 2)), oxygen: Math.min(10, Math.floor(L / 2)) };
    const trip = guidedTrip(opts);
    const oldHaul = Math.min(trip.haul, Math.max(8, nodeYield({ upgrades: { sector: L, lumen: opts.bond }, flags: { hatched: true } }))); // old guidance went home at 8+
    const oc = oldCost(10, OLD_GROWTH.sector, L), nc = upgradeCost(sector, L).crystals;
    console.log(`| ${L} | ${oc.toLocaleString('en-US')} | ${nc.toLocaleString('en-US')} | ${oldHaul} → ${trip.haul} | ${Math.ceil(oc / oldHaul).toLocaleString('en-US')} | ${Math.ceil(nc / trip.haul)} |`);
  }
  console.log('\n### Reactor output (scrap) vs recycler income at the same level\n');
  console.log('| Level L | Old scrap cost | New scrap cost | Recycler scrap/min old | Recycler scrap/min new | Minutes of recycler old | Minutes new |');
  console.log('|---|---|---|---|---|---|---|');
  const reactor = trackById('reactor');
  for (const L of [1, 5, reactor.max - 1]) {
    const perMinOld = 60 * (1 + 0.25 * L) / 6, perMinNew = perMinOld * (1 + Math.floor(L / 3));
    const oc = oldCost(12, OLD_GROWTH.reactor, L), nc = upgradeCost(reactor, L).scrap;
    console.log(`| ${L} | ${oc} | ${nc} | ${perMinOld.toFixed(1)} | ${perMinNew.toFixed(1)} | ${(oc / perMinOld).toFixed(1)} | ${(nc / perMinNew).toFixed(1)} |`);
  }
}
