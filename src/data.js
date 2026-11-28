// Hollow Orbit content definitions.
// Everything that describes *what* is on the station lives here so that new
// rooms, machines and objectives can be added without touching engine code.
// Coordinates are tile coordinates (x = column, y = row) on the station grid.

export const MAP_W = 23; // columns 20-22 are open space (solar panels drawn there)
export const MAP_H = 23; // rows 18-21 hold the expansion wing (Hydroponics, Storage Vault, Armory)

export const SPAWN = { x: 8, y: 11 };

// Room interiors. Walls are generated automatically around each rectangle.
export const ROOMS = [
  { id: 'core',     name: 'Reactor Core',  x: 7,  y: 7,  w: 6, h: 6 },
  { id: 'cargo',    name: 'Cargo Hold',    x: 1,  y: 7,  w: 5, h: 6 },
  { id: 'workshop', name: 'Workshop',      x: 7,  y: 1,  w: 6, h: 5 },
  { id: 'solar',    name: 'Solar Gallery', x: 14, y: 7,  w: 5, h: 6 },
  { id: 'comms',    name: 'Comms Deck',    x: 14, y: 1,  w: 5, h: 5 },
  { id: 'drones',   name: 'Drone Bay',     x: 7,  y: 14, w: 6, h: 3 },
  { id: 'hangar',   name: 'Launch Bay',    x: 1,  y: 14, w: 5, h: 3 },
  { id: 'port',     name: 'Access Port',   x: 1,  y: 1,  w: 5, h: 5 },
  // Expansion wing (1.0): unlocked by station rank
  { id: 'hydro',    name: 'Hydroponics',   x: 1,  y: 18, w: 5, h: 4 },
  { id: 'vault',    name: 'Storage Vault', x: 7,  y: 18, w: 6, h: 4 },
  { id: 'armory',   name: 'Armory',        x: 14, y: 14, w: 5, h: 8 },
];

// Door lock types:
//   open   - always open
//   power  - opens automatically once the station has any power
//   repair - the engineer must repair it (pays `cost`)
//   flag   - opens automatically when state.flags[flag] is set
//   future - sealed until a future milestone
export const DOORS = [
  { id: 'cargo',    x: 6,  y: 10, rooms: ['core', 'cargo'],    lock: { type: 'open' } },
  { id: 'workshop', x: 10, y: 6,  rooms: ['core', 'workshop'], lock: { type: 'power' } },
  { id: 'solar',    x: 13, y: 10, rooms: ['core', 'solar'],    lock: { type: 'repair', cost: { parts: 1 } } },
  { id: 'comms',    x: 16, y: 6,  rooms: ['solar', 'comms'],   lock: { type: 'flag', flag: 'solarOnline' } },
  { id: 'drones',   x: 10, y: 13, rooms: ['core', 'drones'],   lock: { type: 'flag', flag: 'signal' } },
  { id: 'hangar',   x: 2,  y: 13, rooms: ['cargo', 'hangar'],  lock: { type: 'flag', flag: 'fleet' } },
  { id: 'port',     x: 3,  y: 6,  rooms: ['cargo', 'port'],    lock: { type: 'flag', flag: 'lumenTrip' } },
  // `rank` doors open automatically once the station reaches that rank: long-term unlock goals.
  { id: 'hydro',    x: 3,  y: 17, rooms: ['hangar', 'hydro'],  lock: { type: 'rank', rank: 3 } },
  { id: 'vault',    x: 10, y: 17, rooms: ['drones', 'vault'],  lock: { type: 'rank', rank: 6 } },
  { id: 'armory',   x: 16, y: 13, rooms: ['solar', 'armory'],  lock: { type: 'rank', rank: 10 } },
  { id: 'armoryVault', x: 13, y: 19, rooms: ['vault', 'armory'], lock: { type: 'rank', rank: 10 } },
];

// Machines block their tile and are used from an adjacent tile.
//   cost      - resources spent to restore it
//   power     - power it draws once restored (needs that much free power)
//   powerCap  - power it adds once restored
//   reward    - resources granted once (lockers)
//   flag      - state flag set when restored
export const MACHINES = [
  {
    id: 'reactor', kind: 'reactor', name: 'Core Reactor', room: 'core', x: 9, y: 9,
    cost: { scrap: 6 }, powerCap: 4, verb: 'Repair reactor',
    desc: 'The station\'s heart, cold and cracked. Patch it with scrap to restore power.',
    doneDesc: 'Humming steadily. Restored machines draw from its power output.',
  },
  {
    id: 'recycler', kind: 'recycler', name: 'Scrap Recycler', room: 'cargo', x: 1, y: 7,
    cost: { scrap: 5 }, power: 1, verb: 'Restore recycler',
    desc: 'Grinds hull fragments into usable scrap. Once running it fills its hopper on its own.',
    doneDesc: 'Slowly fills its hopper with scrap, even while you are away. Tap it to collect.',
  },
  {
    id: 'fabricator', kind: 'fabricator', name: 'Fabricator', room: 'workshop', x: 9, y: 2,
    cost: { scrap: 6 }, power: 1, verb: 'Restore fabricator',
    desc: 'A precision fabricator. Turns scrap into machine parts.',
    doneDesc: 'Converts 3 scrap into 1 part. You can queue several jobs.',
  },
  {
    id: 'locker', kind: 'locker', name: 'Supply Locker', room: 'workshop', x: 12, y: 1,
    cost: {}, reward: { parts: 1, scrap: 3 }, verb: 'Force open',
    desc: 'A sealed crew locker. Something rattles inside.',
    doneDesc: 'Empty now, apart from a faded crew photo.',
  },
  {
    id: 'solar', kind: 'solar', name: 'Solar Array Control', room: 'solar', x: 18, y: 10,
    cost: { parts: 2, scrap: 2 }, powerCap: 3, flag: 'solarOnline', verb: 'Realign array',
    desc: 'Controls the solar wings outside. They are folded and misaligned.',
    doneDesc: 'Solar wings deployed. Adds 3 power to the grid.',
  },
  {
    id: 'comms', kind: 'comms', name: 'Long-Range Array', room: 'comms', x: 16, y: 2,
    cost: { parts: 3, scrap: 6 }, power: 3, flag: 'signal', verb: 'Restore array',
    desc: 'A deep-space dish. If anyone is still out there, this is how you would hear them.',
    doneDesc: 'Locked onto a faint, repeating signal from the asteroid field.',
  },
  {
    id: 'dock', kind: 'dock', name: 'Drone Dock', room: 'drones', x: 10, y: 15,
    cost: { parts: 2, scrap: 6 }, power: 1, flag: 'dronesOnline', verb: 'Wake the drones',
    desc: 'Charging cradles for the station\'s maintenance drones. They stir whenever the signal pulses.',
    doneDesc: 'Drones fly out on their own to salvage debris and empty the recycler, then bring the scrap back here.',
  },
  {
    id: 'shuttle', kind: 'shuttle', name: 'Survey Shuttle', room: 'hangar', x: 3, y: 15,
    cost: { parts: 4, scrap: 10 }, power: 1, verb: 'Restore shuttle',
    desc: 'A two-seat survey shuttle with cracked thrusters. It has just enough range to reach the asteroid the signal is coming from.',
    doneDesc: 'Fuelled and ready. Each trip gives you limited oxygen, so get back to the pod before it runs out.',
  },
  {
    id: 'lab', kind: 'lab', name: 'Research Bench', room: 'hangar', x: 5, y: 14,
    cost: { scrap: 6 }, verb: 'Restore bench',
    desc: 'A cluttered research bench. With alien crystals, it could improve the station\'s systems.',
    doneDesc: 'Spend crystals from the asteroid to upgrade the station.',
  },
  {
    id: 'courier', kind: 'courier', name: 'M-12 Courier', room: 'port', x: 3, y: 3,
    cost: {}, verb: 'Repair courier',
    desc: 'Your personal courier, wedged into the emergency access port where it crash-landed. Scorched, but not beyond saving.',
    doneDesc: 'Repaired as a deep-space scout. Its attuned nav core can chart deeper sectors of KX-7 for the shuttle.',
  },
  // Expansion wing machines (1.0)
  {
    id: 'garden', kind: 'garden', name: 'Crystal Garden', room: 'hydro', x: 2, y: 20,
    cost: { scrap: 15, parts: 3 }, power: 1, verb: 'Restore garden',
    desc: 'Hydroponic trays seeded with KX-7 crystal dust. Tended and powered, they slowly grow crystals.',
    doneDesc: 'Grows crystals in its trays, even while you\'re away. Tap it to harvest.',
  },
  {
    id: 'magnet', kind: 'magnet', name: 'Salvage Magnet', room: 'vault', x: 11, y: 20,
    cost: { scrap: 20, parts: 4 }, power: 1, verb: 'Restore magnet',
    desc: 'A huge electromagnet that pulls drifting wreckage in toward the station.',
    doneDesc: 'Space junk drifts in twice as often, and more of it can pile up.',
  },
  {
    id: 'projector', kind: 'projector', name: 'Shield Projector', room: 'armory', x: 17, y: 18,
    cost: { parts: 6, crystals: 4 }, power: 1, verb: 'Restore projector',
    desc: 'Projects a hard-light barrier around the nest in the Launch Bay.',
    doneDesc: 'The nest\'s shield is stronger and recovers more between swarms.',
  },
  // Turret pads (milestone 0.6) appear once the mites arrive. `requires` hides them until that flag is set.
  { id: 'p1', kind: 'pad', name: 'Turret pad', room: 'core', x: 12, y: 11, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad on the mites\' route through the Reactor Core.', doneDesc: 'An arc turret. It zaps any mite that comes within range.' },
  { id: 'p2', kind: 'pad', name: 'Turret pad', room: 'core', x: 7, y: 9, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad on the mites\' route through the Reactor Core.', doneDesc: 'An arc turret. It zaps any mite that comes within range.' },
  { id: 'p3', kind: 'pad', name: 'Turret pad', room: 'cargo', x: 4, y: 11, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad on the mites\' route through the Cargo Hold.', doneDesc: 'An arc turret. It zaps any mite that comes within range.' },
  { id: 'p4', kind: 'pad', name: 'Turret pad', room: 'solar', x: 16, y: 9, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad on the mites\' route through the Solar Gallery.', doneDesc: 'An arc turret. It zaps any mite that comes within range.' },
  { id: 'p5', kind: 'pad', name: 'Turret pad', room: 'hangar', x: 1, y: 15, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad on the mites\' route through the Launch Bay.', doneDesc: 'An arc turret. It zaps any mite that comes within range.' },
  { id: 'p6', kind: 'pad', name: 'Turret pad', room: 'comms', x: 15, y: 4, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad covering the Comms Deck breach route.', doneDesc: 'An arc turret. It zaps any enemy that comes within range.' },
  { id: 'p7', kind: 'pad', name: 'Turret pad', room: 'armory', x: 16, y: 17, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad covering the Armory breach route.', doneDesc: 'An arc turret. It zaps any enemy that comes within range.' },
  { id: 'p8', kind: 'pad', name: 'Turret pad', room: 'vault', x: 9, y: 19, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad covering the Storage Vault breach route.', doneDesc: 'An arc turret. It zaps any enemy that comes within range.' },
  { id: 'p9', kind: 'pad', name: 'Turret pad', room: 'hydro', x: 4, y: 19, cost: { parts: 2, scrap: 4 }, requires: 'mites', verb: 'Build arc turret',
    desc: 'A reinforced mounting pad covering the Hydroponics breach route.', doneDesc: 'An arc turret. It zaps any enemy that comes within range.' },
];

// ---------- Upgrade tracks (milestone 0.9: endless progression) ----------
// Every system levels up. Cost for the next level L+1 = base × (1 + L) × (1 + quad × L), rounded.
// Quadratic (not exponential) so late levels stay reachable as income grows linearly; see README.
// Tracks are bought from their machine's card. `unlockRank` gates long-term unlocks by
// station rank (the sum of all levels); `requires` gates on a story flag.
export const UPGRADE_TRACKS = [
  { id: 'reactor',  machine: 'reactor',    name: 'Reactor output',       desc: '+1 power per level.',                                   base: { scrap: 12, parts: 2 },    quad: 0.2, max: 10 },
  { id: 'recycler', machine: 'recycler',   name: 'Recycler throughput',  desc: 'Recycles 25% faster and holds 4 more scrap per level.', base: { scrap: 8, parts: 1 },     quad: 0.15,  max: 10 },
  { id: 'fab',      machine: 'fabricator', name: 'Fabricator precision', desc: 'Parts are made 25% faster per level.',                  base: { scrap: 10, parts: 1 },    quad: 0.15,  max: 10 },
  { id: 'drones',   machine: 'dock',       name: 'Drone thrusters',      desc: 'Drones fly and salvage 20% faster per level.',          base: { parts: 3, crystals: 2 },  quad: 0.2, max: 10 },
  { id: 'berths',   machine: 'dock',       name: 'Drone berths',         desc: 'Room for one more drone per level.',                    base: { parts: 6, crystals: 6 },  quad: 0.5,    max: 3,  unlockRank: 5 },
  { id: 'oxygen',   machine: 'shuttle',    name: 'Oxygen tanks',         desc: '+20 seconds of oxygen per level.',                      base: { crystals: 4 },            quad: 0.15,  max: 10 },
  { id: 'arc',      machine: 'lab',        name: 'Arc capacitors',       desc: 'Every turret deals 50% more damage per level.',         base: { parts: 3, crystals: 3 },  quad: 0.2,  max: 10 },
  { id: 'cutter',   machine: 'lab',        name: 'Cutter calibration',   desc: 'You salvage, mine and repair 15% faster per level.',    base: { scrap: 10, parts: 2 },    quad: 0.15,  max: 8 },
  { id: 'lumen',    machine: 'lab',        name: 'Companion bond',       desc: 'Strengthens your active companion\'s abilities.', base: { crystals: 6 }, quad: 0.2, max: 10, requires: 'hatched' },
  { id: 'garden',   machine: 'garden',     name: 'Garden lamps',         desc: 'Crystals grow 25% faster, and the trays hold 2 more, per level.', base: { scrap: 14, parts: 3 }, quad: 0.15, max: 10 },
  { id: 'magnet',   machine: 'magnet',     name: 'Magnet coils',         desc: 'Junk drifts in 20% faster per level, and 1 more piece can pile up.', base: { scrap: 16, parts: 3 }, quad: 0.15, max: 10 },
  { id: 'shield',   machine: 'projector',  name: 'Projector lattice',    desc: '+3 nest shield and +1 recovery per level.', base: { parts: 4, crystals: 4 }, quad: 0.2, max: 10 },
  { id: 'sector',   machine: 'courier',    name: 'Chart deeper sector',  desc: 'The M-12 scouts deeper into KX-7: +1 crystal per outcrop per sector.', base: { crystals: 10 }, quad: 0.07, max: 50, unlockRank: 8 },
];

// ---------- The asteroid (milestone 0.5) ----------
// Asteroids are generated per expedition: see generateAsteroid() in map.js.
export const CRYSTALS_PER_NODE = 2;
export const BASE_OXYGEN = 75;       // seconds per expedition
export const LOW_OXYGEN = 25;        // the beacon points home below this

// ---------- Swarms (milestone 0.6) ----------
export const BREACH = { x: 18, y: 12 };   // hull breach in the Solar Gallery where mites crawl in
export const EGG_SPOT = { x: 5, y: 16 };  // where the egg rests in the Launch Bay
export const EGG_SHIELD = 10;
export const FIRST_SWARM_DELAY = 60;       // seconds after the mites are discovered
export const SWARM_INTERVAL = 75;          // seconds between swarms
export const MITE_SPEED = 1.1;             // tiles per second
export const MITE_SPAWN_GAP = 1.3;         // seconds between mites in a swarm
export const TURRET_RANGE = 2.7;           // tiles
export const TURRET_STATS = { 1: { damage: 1, cooldown: 0.8 }, 2: { damage: 2, cooldown: 0.55 } };
export const TURRET_UPGRADE_COST = { crystals: 3 };
// n = swarm number, starting at 0. Size plateaus at 25 enemies; health keeps rising, more slowly after swarm 30,
// so late swarms stay beatable with upgraded defenses (see the mature-defense test).
export const swarmSize = n => Math.min(25, 3 + 2 * n);
export const miteHp = n => 2 + Math.floor(Math.min(n, 30) / 2) + Math.floor(Math.max(0, n - 30) / 8);

// Invasion points. A breach joins the rotation once its room is open and enough swarms have come.
export const BREACHES = [
  { id: 'solar',  x: 18, y: 12, room: 'solar',  fromSwarm: 0 },
  { id: 'comms',  x: 18, y: 4,  room: 'comms',  fromSwarm: 3 },
  { id: 'armory', x: 18, y: 20, room: 'armory', fromSwarm: 5 },
  { id: 'vault',  x: 7,  y: 21, room: 'vault',  fromSwarm: 7 },
  { id: 'hydro',  x: 1,  y: 21, room: 'hydro',  fromSwarm: 9 },
];
// Enemy types. hp is a multiple of the swarm's base hp; damage is shield points per enemy that reaches the nest.
export const ENEMIES = {
  mite:    { name: 'Mite',    hp: 1,   speed: 1.1, damage: 1, reward: 1, fromSwarm: 0 },
  skitter: { name: 'Skitter', hp: 0.5, speed: 2.1, damage: 1, reward: 1, fromSwarm: 2 },
  brute:   { name: 'Brute',   hp: 4,   speed: 0.6, damage: 3, reward: 4, fromSwarm: 4 },
};
/** The enemy line-up for swarm n (0-based), in spawn order. */
export function swarmRoster(n) {
  const count = swarmSize(n);
  const brutes = n >= ENEMIES.brute.fromSwarm ? Math.min(Math.floor(count / 3), 1 + Math.floor((n - ENEMIES.brute.fromSwarm) / 3)) : 0;
  const skitters = n >= ENEMIES.skitter.fromSwarm ? Math.floor(count * 0.35) : 0;
  const roster = [];
  for (let i = 0; i < count - brutes - skitters; i++) roster.push('mite');
  for (let i = 0; i < skitters; i++) roster.splice(Math.min(roster.length, 1 + i * 2), 0, 'skitter');
  for (let i = 0; i < brutes; i++) roster.push('brute');
  return roster;
}

// ---------- Lumen, the hatchling (milestone 0.7) ----------
export const HATCH_FEEDS = 3;              // feedings needed to hatch the egg
export const FEED_COST = { crystals: 3 };
export const LUMEN_RANGE = 2.2;            // tiles around the engineer
export const LUMEN_COOLDOWN = 1.2;         // seconds between pulses
export const LUMEN_DAMAGE = 1;
export const LUMEN_CRYSTAL_BONUS = 1;      // extra crystals per outcrop with Lumen along

// ---------- Alien species (1.0) ----------
// Eggs are found on expeditions. Several can be raised, but only one companion is active at a time.
// All share the egg membrane palette; `accent` tints fins, core and glow.
export const SPECIES = [
  { id: 'lumen',  name: 'Lumen',  accent: '#bd82f6', ability: 'Pulses at enemies near you during swarms. +1 crystal per outcrop on expeditions.' },
  { id: 'tide',   name: 'Tide',   accent: '#7fe8e0', ability: 'Restores the nest shield during swarms. Drones fly 25% faster.' },
  { id: 'cinder', name: 'Cinder', accent: '#ffb36b', ability: 'Turrets deal 30% more damage. +1 scrap from every pile you salvage.' },
  { id: 'shade',  name: 'Shade',  accent: '#8f9bff', ability: 'Enemies near you crawl 40% slower. +20 seconds of oxygen on expeditions.' },
];
export const EGG_FIND_CHANCE = 0.4;        // chance an expedition holds an undiscovered egg (after the first)

// ---------- Procedural expeditions (1.0) ----------
export const VENT_PERIOD = [6, 9];         // seconds between eruptions (range)
export const VENT_ERUPT = 1.6;             // seconds an eruption lasts
export const VENT_WARN = 1.2;              // seconds of warning glow before it erupts
export const VENT_O2_COST = 8;             // oxygen lost if caught in an eruption
export const RAD_DRAIN = 1.5;              // extra oxygen per second while standing in radiation
export const HAZARD_PATH_COST = 6;         // pathfinding avoids hazard tiles when it can

// ---------- The way home (milestone 0.8) ----------
// The M-12 is repaired in order. Each stage is one confirmed action at the courier.
export const COURIER_STAGES = [
  { id: 'hull',  name: 'Hull plating',    desc: 'Patch the torn pressure hull with salvaged plate.',                   cost: { scrap: 20, parts: 4 } },
  { id: 'drive', name: 'Fusion drive',    desc: 'Rebuild the drive and prime it with crystal fuel.',                     cost: { parts: 6, crystals: 8 } },
  { id: 'nav',   name: 'Navigation core', desc: 'Lumen attunes a lattice of KX-7 crystal into a working nav core.',     cost: { crystals: 12 } },
];

export const DEBRIS = [
  // Reactor Core — enough for the first repair
  { id: 'c1', x: 7,  y: 7,  scrap: 2 },
  { id: 'c2', x: 12, y: 8,  scrap: 2 },
  { id: 'c3', x: 11, y: 12, scrap: 2 },
  { id: 'c4', x: 7,  y: 12, scrap: 2 },
  // Cargo Hold
  { id: 'h1', x: 2, y: 8,  scrap: 3 },
  { id: 'h2', x: 4, y: 9,  scrap: 2 },
  { id: 'h3', x: 1, y: 11, scrap: 2 },
  { id: 'h4', x: 3, y: 12, scrap: 4, big: true },
  { id: 'h5', x: 5, y: 7,  scrap: 2 },
  { id: 'h6', x: 2, y: 10, scrap: 3 },
  // Workshop
  { id: 'w1', x: 7,  y: 1, scrap: 2 },
  { id: 'w2', x: 12, y: 3, scrap: 3 },
  { id: 'w3', x: 8,  y: 5, scrap: 2 },
  // Solar Gallery
  { id: 's1', x: 14, y: 8,  scrap: 3 },
  { id: 's2', x: 17, y: 12, scrap: 3, big: true },
  { id: 's3', x: 15, y: 11, scrap: 2 },
  // Access Port (milestone 0.8): wreckage from your own crash
  { id: 'a1', x: 1, y: 1, scrap: 3 },
  { id: 'a2', x: 5, y: 2, scrap: 4, big: true },
  // Comms Deck
  { id: 'm1', x: 14, y: 4, scrap: 2 },
  { id: 'm2', x: 18, y: 1, scrap: 2 },
];

// Production tuning
export const RECYCLE_INTERVAL = 6;   // seconds per scrap
export const HOPPER_CAP = 8;
export const CRAFT_TIME = 3;         // seconds per part
export const CRAFT_COST = { scrap: 3 };
export const CRAFT_QUEUE_MAX = 5;
export const OFFLINE_CAP_SECONDS = 8 * 3600;

// Drones (milestone 0.4)
export const MAX_DRONES = 3;
export const DRONE_COST = { parts: 2, scrap: 4 };
export const DRONE_SPEED = 2.2;      // tiles per second (drones fly over walls)
export const DRONE_WORK = 1.4;       // seconds to salvage or empty the hopper
export const DRONE_HOPPER_MIN = 4;   // drones empty the recycler once it holds this much

// Space junk that keeps drifting in after the signal is found
export const DRIFT_INTERVAL = 18;    // seconds between new debris
export const DRIFT_MAX = 6;          // live drifted debris at once

// How long the engineer works on each kind of interaction (seconds)
export const WORK_TIME = { debris: 0.55, big: 0.9, restore: 1.1, collect: 0.3, craft: 0.35, locker: 0.7, door: 1.0, info: 0 };

// The mission chain shown in the HUD. Completion logic lives in systems.js.
export const OBJECTIVES = [
  { id: 'reactor',    title: 'Restart the reactor',          detail: 'Salvage 6 scrap from the debris around you, then repair the reactor.' },
  { id: 'recycler',   title: 'Restore the scrap recycler',   detail: 'It\'s in the Cargo Hold to the west. Costs 5 scrap and draws 1 power.' },
  { id: 'fabricator', title: 'Restore the fabricator',       detail: 'Power has unsealed the Workshop to the north. Costs 6 scrap.' },
  { id: 'bulkhead',   title: 'Unjam the east bulkhead',      detail: 'Fabricate 1 part, then repair the bulkhead east of the reactor.' },
  { id: 'solar',      title: 'Bring the solar array online', detail: 'Realign the solar wings for 2 parts and 2 scrap. Adds 3 power.' },
  { id: 'comms',      title: 'Restore long-range comms',     detail: 'Costs 3 parts and 6 scrap, and draws 3 power. Check your power budget.' },
  { id: 'dock',       title: 'Wake the drones',              detail: 'The signal unsealed the Drone Bay, south of the reactor. Restoring the dock costs 2 parts and 6 scrap.' },
  { id: 'fleet',      title: 'Build a second drone',         detail: 'Tap the dock to build another drone for 2 parts and 4 scrap. Drones salvage and haul on their own.' },
  { id: 'shuttle',    title: 'Restore the survey shuttle',   detail: 'The Launch Bay, south of the Cargo Hold, is open now. Restoring the shuttle costs 4 parts and 10 scrap.' },
  { id: 'expedition', title: 'Follow the signal',            detail: 'Fly to the asteroid and find what\'s sending the signal. Watch your oxygen and get back to the pod in time.' },
  { id: 'research',   title: 'Install your first upgrade',   detail: 'Every restored system can be upgraded from its card. Restore the Research Bench in the Launch Bay for more tracks.' },
  { id: 'defense',    title: 'Defend the egg',               detail: 'Mites followed the shuttle home and are heading for the egg! Build arc turrets on the glowing pads along their route.' },
  { id: 'swarms',     title: 'Survive three swarms',         detail: 'Mites crawl in through a hull breach in the Solar Gallery. Add turrets, or upgrade them with crystals, to keep the egg\'s shield up.' },
  { id: 'hatch',      title: 'Hatch the egg',                detail: 'The egg is cracking. Feed it crystals at its cradle in the Launch Bay: 3 crystals, three times.' },
  { id: 'bond',       title: 'Take Lumen to KX-7',           detail: 'Lumen resonates with the crystals there, so every outcrop yields one extra. Bring back a haul together.' },
  { id: 'courier',    title: 'Repair your courier',          detail: 'Lumen\'s hum released the sealed Access Port, north of the Cargo Hold. Your crashed M-12 is inside. Repair it to scout deeper sectors of KX-7.' },
  { id: 'goals',      title: 'Expand Hollow Orbit',          detail: 'Upgrade every system to raise your station rank. Higher ranks unlock new upgrade tracks. There is always more to build.' },
];
