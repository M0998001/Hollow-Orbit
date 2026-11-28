# Hollow Orbit — guide for AI collaborators

This file is the shared rulebook for every AI agent that works on this repo, including Claude, ChatGPT/Codex and others. Read it before you change anything. `CLAUDE.md` points here.

## What the game is
An isometric, browser-based space-station restoration game. The target device is **iPhone Safari**, played full-screen from the home screen. Desktop is supported too. There is **no ending**: it is a gradual, endless progression game. A solo salvage engineer crash-lands on a derelict station after their personal M-12 courier suffers propulsion failure, salvage scrap, restore machines room by room, and uncover a story that leads to drones, asteroid expeditions, tower defense and alien companions (see the roadmap in `README.md`).

**Design pillars**
1. **Always a clear next step.** The objective card and gold beacon must never point at nothing.
2. **Every tap feels good.** Give immediate feedback: sound, particles, floating numbers, lighting.
3. **Short sessions, reasons to return.** Machines keep producing while the player is away.
4. **Confirm before acting.** Tapping an object only selects it and opens its card. Actions (spending, salvaging, building) happen only from the card's button, and ✕ backs out. Walking on the floor is the only direct action.
5. **Mobile first.** Make thumb-sized targets, put no essential info only on hover, and respect safe areas.

## Tech rules
- Plain HTML/CSS/JavaScript with **ES modules** and **no build step or runtime dependencies**. GitHub Pages serves the repo root.
- Game logic must stay **pure and DOM-free** (`src/data.js`, `src/map.js`, `src/state.js`, `src/systems.js`), so that it can be unit tested in Node.
- Rendering (`render.js`), DOM (`ui.js`), audio (`audio.js`) and the loop (`main.js`) must not contain game rules.
- New content (rooms, machines, debris, objectives) goes in `src/data.js` first. Only touch the engine if the data model can't express it.
- When you change the save shape, bump `STATE_VERSION`/`SAVE_KEY` in `state.js`, add the old key to `OLD_KEYS` so players keep their progress, and keep `sanitize()` defensive.
- Debris comes from two sources: fixed `DEBRIS` in data.js and `state.spawned` (drifted junk). Always use `liveDebris(state)` / `targetPos(target, state)`, never `DEBRIS` directly.
- There are two scenes: `state.scene` is `'station'` or `'asteroid'`. `passable`/`findPath` follow the current scene. When an interaction changes the scene, `main.js` must call `syncScene()` before anything is saved.
- Machines with a `requires` flag (turret pads) don't exist until that flag is set. Check `machineActive(state, m)` before drawing, picking or blocking with one.
- Lumen (the hatchling) is gameplay-positioned at the engineer's tile (`state.player`) for its pulse range. Its on-screen trailing position lives only in `render.js`. Its art reuses the egg's membrane palette (`#faf0ff → #cdb1e8 → #916cae → #513b79`) and teal-white eyes. Keep any new alien life in that family.
- The M-12 courier (`courier` machine, `state.courierStage`) is staged: its logic runs before the generic restore path in `interact`/`workTime`/`describe`. Its station art reuses `introCourier(...)` from the opening (with the optional `idle` thrust argument), so it is the same ship. Once repaired, it hosts the endless `sector` track.
- Progression is data-driven: `UPGRADE_TRACKS` in data.js (machine, base cost, growth, max, optional `unlockRank`/`requires`). `state.upgrades` maps track id to level. Effects are applied through the tuning helpers in systems.js (`hopperCap`, `craftTime`, `droneSpeed`, `maxOxygen`, `turretMultiplier`, `lumenRange`, `crystalBonus`, ...); never read levels ad hoc in render/UI. An upgrade is bought with a target `{ type: 'machine', id, upgrade: trackId }` from the card's upgrade buttons (`describe().upgrades`). The last objective, `goals`, is endless: never add an objective that ends the game.
- Asteroids are procedural: `generateAsteroid(seed, { sector, egg })` in map.js rebuilds the live `AST`/`AST_W`/`AST_H` bindings deterministically from the seed (stored in `state.expedition.seed`). Placement keeps every node, egg and the pod reachable. Hazards (`AST.hazards`: `vent`, `rad`) are walkable and cost oxygen. `findPath` is Dijkstra with `HAZARD_PATH_COST` on the asteroid.
- Swarms come from `BREACHES` (active when the room is open and `swarmCount >= fromSwarm`). Each enemy has a `type` (`ENEMIES`: mite, skitter, brute) and a `route` into `swarm.paths`. Use `mitePos(swarm, mite)`.
- Companions: `SPECIES` (data.js). `state.eggs` maps species to warmth, `state.hatched` records hatched species, and `state.companion` is the one active companion. Species abilities live in the tuning helpers (`droneSpeed`, `turretMultiplier`, `maxOxygen`, `salvageBonus`, `shadeRadius`, ...). New alien art keeps the egg membrane palette and varies only the `accent`.
- Expansion rooms open via `rank` door locks. Turret pads in rooms that aren't open yet are never objective targets.
- Economy helpers that both state.js and systems.js need (`level`, `crystalBonus`, `nodeYield`) live in `src/economy.js` (DOM-free, imports only data.js). Use `nodeYield` wherever a crystal amount per outcrop is shown, granted or validated.
- Upgrade costs are quadratic: `base × (1 + L) × (1 + quad × L)` (`quad` per track). Re-run `node tools/economy.mjs` and update the README table whenever you change costs or income.
- Guidance comes from one helper: `recommendUpgrade(s)` returns `{ track, cost, affordable, target, missing }` or `{ maxed: true }`. The objective card, beacon and the card's `recommended` highlight must all use it. When fully maxed there is intentionally no beacon.
- Drone bodies are runtime-only, but `save()` writes `droneCargo` (each drone's `carry`). `sanitize()` credits it once through `recoverDroneCargo()`, which bounds each load by one trip's maximum, and drones rebuild empty. Keep any new in-flight resource (anything already removed from the world but not yet banked) persisted the same way.
- Open design note: `miteHp(n)` grows without bound while defenses have finite maxima. Pair the next progression tier with defense scaling, or plateau enemy health.
- Bump the `?v=` query strings in `index.html` with each release, so iOS doesn't serve stale files. Bump the renderer import in `main.js` too when its visuals change.
- Machine visual milestones live in the renderer: use `machineVisualTier(level(s, track))` for levels 3/6/10 and `maxDrones(s)` for the number of dock sockets. Don't change resource or collision rules for artwork.
- Recycler and fabricator motion is derived from `hopperTimer / recycleInterval(s)` and `craft.progress / craftTime(s)` through `processingPhase`. Stop production motion when full/idle/damaged, show actual fill/queue, and keep multiple visual tools working on one part. Keep new height bounds in hit testing.
- Arc turret visuals combine local turret level and shared arc tier; electrical effects follow real zap events and the emitter's art height. Drone chassis and Lumen use thruster/bond visual milestones. M-12 berth art shares the cinematic hull with a berth-only stage/sensor overlay; keep the parked thrusters free of exhaust. Lumen pulse art uses the engineer's gameplay tile and `lumenRange(s)`, never the trailing sprite position.
- Station atmosphere uses `roomLit`/`roomAccessible` plus cosmetic primary-system repair conditions. Mount fixtures only on actual wall faces; draw light pools clipped to room deck before entities. Keep vapor, repair fades and conduit motion transient, cull offscreen details, honor reduced motion and inherit hull transparency.
- HUD presentation lives in ui.js and CSS. Use `describe` eligibility, `trackBlocked`, `nextCost`, `level` and existing rule helpers for upgrade cards; never duplicate spending rules. The station overview is read-only and follows actual rooms/doors. Preserve native button activation, explicit confirmation, mobile scroll and HUD camera insets.
- Action feedback is event-driven. Use the real gain amount, distinguish expedition haul from banked crystals, and never display recycler hopper production as banked inventory. `miningContacts` uses the original two contact phases; `drawWorkFeedback` uses the active timer. Bound transient effect arrays by `FX_LIMITS`, respect reduced motion, and clear effects before handling destination events on scene changes.
- Wall and door heights and occlusion are rendering-only. Use projected overlap and painter depth to fade obstructing hull sections, not whole-room visibility. Preserve door interaction at the base and collision regardless of opacity.
- Character animation uses the existing path and work timer. Keep visual pose and tools outside persistent state and gameplay rules. `src/gait.js` tracks transient planted and swinging feet in map coordinates; advance it by actual distance, not frame count. Reinitialize it on restart and scene changes.
- The opening timeline lives in `src/intro.js`. Only mark `introSeen` on Begin repairs; preserve progressed saves and keep the separate KX-07 survey shuttle discovery intact. Pause simulation while the opening is visible.
- KX-7 geological appearance is chosen by `sectorArt(level(s,'sector'))`, sharing courier sensor milestones. All geometry must use the existing AST map. Geode/vein inlays are decorative and distinct from actual mineable nodes; use the mined IDs for light/remnant state. Clip ground illumination to real asteroid floor and draw it beneath characters, routes and selection. Keep outcrop tap bounds aligned with art.
- Cinematic composition uses `cinematicStage`, `courierApproach` and `flightMoment` in the renderer. The nose contacts the docking aperture at the existing .55 impact audio cue. Reuse M-12 and KX-07 hull art; keep cinematic motion transient and captions clear in landscape.
- Travel cinematics are presentation-only: sync and persist the destination before starting, suspend simulation/input during the film, and keep Skip/Escape available. Never persist cinematic progress or debit oxygen during playback.

## File map
| File | Purpose |
| --- | --- |
| `src/data.js` | Map layout, rooms, doors, machines, debris, tuning numbers, objectives |
| `src/map.js` | Station grid and asteroid grid (`AST`), scene-aware passability, BFS pathfinding |
| `src/state.js` | State shape, save/load/validation (localStorage) |
| `src/systems.js` | Rules: interactions, power, production, doors, drifting junk, drones, expeditions, swarms and turrets, objectives, inspector text |
| `src/render.js` | Canvas isometric renderer, lighting, effects, tap hit-testing |
| `src/ui.js` | HUD: resources, objective card, inspector, toasts, menus |
| `src/audio.js` | Synthesized sound effects (Web Audio) |
| `src/main.js` | Game loop, engineer movement, input, event → feedback |
| `tests/*.test.js` | Node tests, including an autoplay that must finish the milestone |

## Workflow
- Run `npm test` (Node 20+, no install needed) before every commit. The **autoplay test must pass**, which proves the game can't soft-lock.
- To play locally, run `npm run serve` and open http://localhost:8000. ES modules don't load from `file://`.
- Keep commits focused, with messages like `feat: …`, `fix: …`, `docs: …`.
- Larger features go on a branch with a pull request. Small fixes can go straight to `main`.
- When reviewing another agent's PR, check it against the pillars and tech rules above, run the tests, and play it on a phone-sized viewport.
- Update `README.md` (player-facing) and this file (contributor-facing) when behaviour or structure changes.
