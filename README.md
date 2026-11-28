# Hollow Orbit

A browser-based isometric game about reclaiming a derelict space station, one repair at a time. It's built for iPhone first.

**Play:** https://m0998001.github.io/Hollow-Orbit/ (once GitHub Pages is enabled; see below)

On iPhone, open the link in Safari, tap **Share → Add to Home Screen**, and launch it from the icon. It runs full-screen like an app.

## 0.9.9.1: Objective fix

- Later expeditions no longer switch the objective card back to "Follow the signal". That story step now stays done once the egg is home.

## Visual pass 0.9.9: Action feedback and combat polish

Mining strikes emit angular crystal chips and local contact sparks at the two existing pickaxe contact phases. Salvage emits metal fragments, repair work emits welding sparks, and completed systems show a short alignment sweep. The work ring follows the actual confirmed action timer. Resource tags are readable screen-space labels using the real event amounts, with expedition haul distinguished from banked crystals and nearby matching gains combined. Recycler cycle feedback does not imply an inventory award. Arc hits briefly accent the affected mite; defeated mites and drone pickups receive separate visual cues. Transient effect queues are bounded, offscreen particles culled, and scene transitions/restarts clear old effects before new events. Reduced motion limits particles and suppresses camera shake. No action costs, timings, combat rules or save structures change.

## Visual pass 0.9.8: KX-7 geological survey

The current asteroid footprint has four visual geological bands, at charted sector levels 0/5/15/30 (displayed sectors 1/6/16/31): Dust Shelf, Basalt Rifts, Violet Geodes and Luminous Fractures. Rock shelves deepen, exposed layers and floor fractures become more prominent, and existing boulders show columnar or geode faces. The seven real mineral outcrops remain recognizable violet crystals with small silhouette variations; decorative veins are flat/non-interactive. Clipped mineral, landing pod, signal and suit lighting stays on the asteroid deck and disappears from mined outcrops. The cinematic asteroid, flight label and location readout follow the charted sector. Reduced-motion preferences suppress incidental background drift and new light pulsing. This is visual variation of the existing map, not new caves, destinations, resources, obstacles or rules.

## Visual pass 0.9.7: Cinematic arrival and survey flights

The opening retains its five beats and duration, with added hull plating, detailed exterior station modules, a revised cockpit and a physically anchored courier nose-to-port impact at the existing sound cue. The M-12's shared hull remains recognizable in the Access Port. Survey flights retain their 2.4-second duration but now show departure, cruise and final approach, detailed KX-7 terrain, a shared station exterior, continuous shuttle motion and flight telemetry. Wide opening layouts reserve a separate caption area. Reduced-motion preferences suppress incidental camera shake and star drift. The aftermath text now describes the courier as disabled, consistent with its later repair. All scene transitions, save handling, skip controls and simulation pauses remain unchanged.

## Visual pass 0.9.6: Flight console and station telemetry

A compact, labelled resource console includes power utilization, oxygen remaining, current location and station rank. The gold flight directive can be expanded or collapsed with a dedicated control; selecting an object on a narrow screen collapses it to keep more deck visible. A scrollable inspection panel keeps its primary action separate from upgrade cards, which display level, progress, actual next cost, resource shortages and the existing recommendation. The Station button opens a read-only live deck schematic derived from room and door coordinates, with power/access states, current room, rank, repaired systems and production/defense readings. Simulation continues while the overview is open; it closes on scene changes. Keyboard confirmation uses the enabled primary action, while focused buttons keep native activation. No gameplay, economy, collision or save changes.

## Visual pass 0.9.5: Station atmosphere and restoration lighting

Each of the eight station rooms has a distinct powered color, two mounted service lamps and live instrument panels. Unpowered accessible areas retain dim amber emergency lights; restored rooms ease into steady, colored illumination with staggered lamp warm-up. Inset deck power conduits carry slow traveling highlights when powered. Soft light pools and machine bounce illumination are clipped to room floors beneath the characters and objects. Localized ventilation vapor and grime fade as each room's primary system is repaired (the M-12 uses its final repair stage). The wall fixtures inherit the existing occlusion fade. New ambient movement respects the device's reduced-motion setting at renderer creation. No changes to gameplay, collision, power allocation, saves or expedition art.

## Visual pass 0.9.4: Defenses, drones, courier and Lumen

Arc turrets grow a larger pedestal, capacitor banks and induction rings with local turret upgrades and arc research at levels 3/6/10. Electrical effects originate at the upgraded emitter and follow real zap events. Drones retain the same ivory/orange silhouette but gain wider armored rotors, reinforced shells and upgraded sensor lights at thruster milestones. The M-12 retains the opening's silhouette, with exposed crash damage, visible hull patches, restored engine housings and a violet attuned navigation core. Sector levels 5/15/30 add survey sensors; parked engines no longer fire exhaust inside the station. Lumen develops larger translucent fins, extra tendrils, glowing markings and crown filaments at bond levels 3/6/10, in both station and expedition scenes. Its pulse is drawn at the engineer's gameplay position using the existing pulse range. These are presentation-only changes.

## Visual pass 0.9.3: Industrial processing and manufacturing

The recycler and fabricator now evolve at levels 3, 6 and 10. The recycler gains a taller storage hopper, compression teeth, powered feed conveyor, additional rollers and an optical sorting head. Stored metal and the fill gauge reflect actual hopper capacity; processing stops when the hopper is full. The fabricator gains reinforced rails, material feeds, an articulated second tool head and an inspection scanner, with a single part visibly taking shape during production. The tool motion, progress ring and conveyor use actual production timing from the existing rules. Both machines retain their damaged and idle states, original footprint, gameplay and save compatibility.

## Visual pass 0.9.2: Reactor and drone dock progression

The repaired reactor evolves at output levels 3, 6 and 10, with taller containment vessels, extra circulation lines, armoured cooling modules, circulating plasma and a high-tier induction crown. The drone dock installs a rear expansion rail and one additional magnetic socket for each purchased berth, for three to six sockets. Lit sockets show commissioned drones, not physical occupancy; empty sockets indicate unused capacity. Thruster upgrades at levels 3, 6 and 10 add controller modules and animated charge indicators. All artwork uses the existing upgrade levels and capacity helpers, fits the same machine locations and leaves gameplay, timing and saves unchanged.

## Visual pass 0.7.2: Full-height bulkheads

All station walls are now 58 pixels tall in world-space art units, with 66-pixel pressure doors, reinforced horizontal rails, thicker headers and larger door panels. Foreground walls and door frames smoothly become translucent when their projected silhouettes would obstruct the engineer; other walls remain solid. Faded structures retain base outlines and door status lights. Transparent upper door panels no longer intercept taps behind them, while the lower frame remains selectable. This is a presentation change; room layout, collision, door locks and saves are unchanged.

## Visual pass 0.7.1: Hull-mounted solar wings

Two solar wings are now physically attached to the outer hull of the Comms Deck and Solar Gallery. Bolted mounting saddles, triangulated support trusses, cable runs, rotary joints and central spines connect the segmented photovoltaic leaves to the station. Damaged arrays remain partly folded with cracked cells; restoring the existing solar console deploys both wings and adds a subtle cell sheen. The wings are decorative and do not alter the map, collision, energy costs or save format.

## 1.0: The Expansion

- **A larger station.** A new south wing unseals as your station rank grows. Each new room has a new machine and an upgrade track:
  - **Hydroponics** (rank 3): a **Crystal Garden** that slowly grows crystals, even while you're away.
  - **Storage Vault** (rank 6): a **Salvage Magnet** that pulls in more drifting junk.
  - **Armory** (rank 10): a **Shield Projector** that strengthens the nest's shield.
- **More invasion points.** There are five hull breaches. New ones join as rooms open and swarms grow, and big swarms come from several breaches at once. Four new turret pads cover the new routes. Red markers show where enemies are, even behind walls.
- **Three enemy types:**
  - **Mites**, the basic enemy.
  - Fast, fragile **skitters**, from swarm 3.
  - Slow, armoured **brutes**, from swarm 5. Each brute that reaches the nest takes 3 points off its shield.
- **Four aliens to raise.** Eggs of **Tide**, **Cinder** and **Shade** turn up on expeditions, alongside **Lumen**. You feed them at the nest to hatch them. **Only one companion is with you at a time**, and you can swap from the nest card:
  - **Lumen** pulses at enemies, and adds crystals on expeditions.
  - **Tide** restores the nest's shield during swarms, and makes drones faster.
  - **Cinder** makes turrets stronger, and adds +1 scrap per salvage pile.
  - **Shade** slows nearby enemies, and adds +20 seconds of oxygen.
- **Procedurally generated expeditions.** Every launch charts a new asteroid. Deeper sectors are bigger, richer and more dangerous:
  - **Vents** glow before they erupt. Get caught in one and you lose 8 seconds of oxygen.
  - **Radiation pools** drain your oxygen faster while you stand in them.
  - Your route avoids both when it can.

## 0.9.1.1: Drone cargo fix

- **Scrap that drones are carrying survives a reload.** Before, if the game closed while a drone was flying home with scrap, that scrap was lost, even though the debris was already gone. Now each drone's load is saved and added to your scrap when you reopen. The drones start again at the dock, empty, so the same cargo can't be counted twice. Each load is capped at what one drone trip can carry: a full recycler hopper or the largest junk piece. Older saves load unchanged.
- **Known for future tiers:** enemy health keeps growing slowly forever, while defenses max out. A fully upgraded station still beats swarm 151, but at some very high swarm count, health will outgrow the best possible defense. That should be addressed when the next progression tier is designed. No rebalance in this release.

## 0.9.1: Stabilization

- **Expedition hauls survive a reload.** If the game closes mid-expedition, you reopen on the station with every crystal you legitimately mined. The amount is checked against the outcrops you actually mined, at your current upgrade levels, so a damaged save can't mint crystals or award the same haul twice. Running out of oxygen still keeps half.
- **Outcrop cards show the real yield**, including Lumen, bond and sector bonuses.
- **Guidance is consistent.** The objective card, the gold marker and the **★ suggested** upgrade button all point at the same thing: the cheapest upgrade you can afford now. If you can't afford any, they point at the cheapest upgrade plus where to get what you're missing (the fabricator for parts, debris or the recycler for scrap, the shuttle for crystals). On the asteroid, the marker keeps you mining while you have the oxygen to reach the next outcrop and still get back to the pod.
- **At full upgrade** (rank 161 with the 1.0 expansion tracks), the objective says so plainly and the marker stays off. Swarms and expeditions continue, and next-tier upgrades are planned.
- **Late swarms stay beatable.** A swarm plateaus at 25 enemies, and enemy health grows more slowly after swarm 30. Swarm counts above 99 are no longer cut back when you reload.
- Drone grabbers animate in time with thruster upgrades.

### Economy tuning (0.9.1)

**Cost curve.** Upgrade costs grew exponentially (`base × growth^L`). They now grow quadratically: the cost of level L+1 is `base × (1 + L) × (1 + quad × L)`, with a different `quad` value for each track in `UPGRADE_TRACKS`. Level 1 costs are unchanged, so early restoration plays the same.

**Income grows too:**
- Each recycler cycle yields **+1 scrap for every 3 recycler levels**.
- Drifting junk is worth **+1 scrap for every 8 station ranks**.
- Guided expeditions now mine the whole rock when there's oxygen for it.

**Assumptions:**
- A guided expedition, as measured by `node tools/economy.mjs` with the real rules, mines all 7 outcrops of KX-7 in about 17 seconds of walking and work time.
- Yield per outcrop is 2, plus 1 for Lumen, plus 1 for every 3 bond levels, plus the sector level.
- Swarm rewards and garden income aren't counted, so real play is a little faster.
- The "old" haul is an estimate: the old guidance headed home once you'd mined 8 crystals.

**Targets:** 1–3 trips per sector early on, and 3–6 later. These are starting points for playtesting.

#### Sector charting (crystals). Buying level L+1 at level L; Lumen hatched, bond = min(9, L/2).

| Level L | Old cost | New cost | Guided haul per trip (old → new guidance) | Trips old | Trips new |
|---|---|---|---|---|---|
| 1 | 17 | 21 | 8 → 28 | 3 | 1 |
| 5 | 142 | 81 | 8 → 56 | 18 | 2 |
| 10 | 2,016 | 187 | 14 → 98 | 144 | 2 |
| 20 | 406,423 | 504 | 26 → 182 | 15,632 | 3 |
| 49 | 1,958,831,807,773 | 2,215 | 55 → 385 | 35,615,123,778 | 6 |

#### Reactor output (scrap) vs recycler income at the same level

| Level L | Old scrap cost | New scrap cost | Recycler scrap/min old | Recycler scrap/min new | Minutes of recycler old | Minutes new |
|---|---|---|---|---|---|---|
| 1 | 19 | 29 | 12.5 | 12.5 | 1.5 | 2.3 |
| 5 | 107 | 144 | 22.5 | 45.0 | 4.8 | 3.2 |
| 9 | 620 | 336 | 32.5 | 130.0 | 19.1 | 2.6 |

**Measured pacing:** in the extended autoplay test, following the guidance from a fresh start reaches rank 65 in about 1 hour of game time. It used to stall around rank 33 under the exponential costs.

## Milestone 0.9: Endless Orbit

Hollow Orbit has no ending. It's a long-term progression game, and there's always another level to build.

- **Every system levels up.** You buy upgrades from each machine's card, and each level costs more than the last:
  - **Reactor:** +1 power per level.
  - **Recycler:** faster, and holds more scrap.
  - **Fabricator:** makes parts faster.
  - **Drone Dock:** faster drones, and more drone berths.
  - **Shuttle:** bigger oxygen tanks.
  - **Research Bench:** stronger turrets, a faster cutter, and a deeper bond with Lumen.
- **Station rank** is the sum of all your upgrade levels. Reaching certain ranks unlocks new tracks: **Drone berths** at rank 5, and **sector charting** at rank 8.
- **Your M-12 courier**, crashed in the **Access Port** (north of the Cargo Hold, opened by Lumen's hum after your first trip to KX-7 together), is repaired in three stages: hull plating, fusion drive and a Lumen-attuned navigation core. Once it's repaired, it scouts **deeper sectors of KX-7**. Each sector adds +1 crystal to every outcrop, and there are up to 50 sectors.
- Swarms keep growing, and their rewards grow with them, so the defense upgrades always matter.
- The objective card always shows your next affordable upgrade and the next rank unlock, and the gold marker leads you there.

## Milestone 0.7: Lumen

After three swarms, the egg starts cracking. **Feed it crystals** at its cradle in the Launch Bay (3 crystals, three times). It hatches into **Lumen**, a small luminous creature that stays by your side.

- **On the station:** during swarms, Lumen pulses at any mite within about two tiles of you. Standing near the mites' route makes you a mobile turret.
- **On KX-7:** Lumen resonates with the crystals, so every outcrop yields **+1 crystal**.
- The mites keep coming for the nest, so keep your turrets up.

## Opening 0.6.7: Emergency Arrival

New games start with a skippable 23-second prologue. The solo engineer's M-12 personal courier suffers propulsion failure, discovers the unresponsive orbital station and crash-lands at an emergency access port. The aftermath leads straight into the existing reactor-room start and a survival briefing. The later KX-07 survey shuttle is a separate craft discovered aboard the station. Captions, synthesized sound cues, and a title screen with an explicit Begin flight button establish the story; Skip leads to the same briefing. The simulation is paused during the prologue, and `introSeen` is saved only when Begin repairs is confirmed. Existing played saves do not replay it automatically; use Menu → Replay opening to watch without altering progress. An intentional restart starts the story again. No map, resource or save schema changes.

## Visual pass 0.6.6: Grounded engineer locomotion

The engineer walks using an alternating world-space foot-placement rig. Each planted boot remains stationary on the deck while the other boot lifts, swings forward and lands along the actual route. Knees bend, directional boot soles follow the ground, arms counter-swing, the upper body shifts weight independently, and the helmet/torso turn toward the travel direction. The first stride is shorter; stops settle the boots, corners anticipate the next tile and rapid reversals recover the swinging foot without teleporting. Footstep sounds follow contact rather than tile boundaries. The same rig works on KX-7 and preserves mining, salvage and repair poses. No movement speed, collision, pathfinding, save format or progression changes.

## Visual pass 0.6.5: Mining, flight and animated space

Crystal mining uses a dedicated pickaxe with two overhead downstrokes, violet mineral sparks and impact feedback. The station overlooks a banded ringed planet and moving moon; KX-7 has a violet nebula, distant planet and drifting asteroid silhouettes. Both backgrounds feature twinkling parallax star layers and slowly moving cloud bands. Outbound and return shuttle flights are short, skippable 2.4-second screen-space cinematics with the same KX-07 craft, engine trails, exterior station and asteroid silhouettes. Scene changes are saved before the film, and the simulation is paused until control resumes, including oxygen and swarm timers. Drones descend, extend mechanical grippers, close them during work, lift scrap after the existing collection award and carry it home. No resource, collision, movement or save schema changes.

## Visual pass 0.6.4: Drones, alien life and asteroid KX-7

Maintenance drones share an ivory-and-orange chassis with ducted rotors, grippers, visible cargo and a work beam aimed at the assigned salvage target. Mites have animated jointed legs, segmented violet armor, red sensory eyes and a route-aligned body. The hull breach has torn decking and organic residue. The egg has a pearlescent, veined membrane with a pulsing core, an ancient stone pedestal on KX-7 and a station cradle with a scan-arc shield. Crystal deposits have asymmetric faceted shards and visible mined remnants. The expedition surface uses continuous-toned rock, impact craters, mineral seams, layered cliff faces, faceted boulders and a landing-zone treatment. All decorative details retain the existing grid, collision, oxygen, resource, drone, shield and swarm rules. No new dependencies or save data.

## Visual pass 0.6.3: Salvage, equipment and survey craft

Scrap resembles torn hull plates, damaged circuit boards, conduits and loose hardware, with stable tile-based variation for both fixed and drifting debris. Station equipment has distinct silhouettes and layered metal casings: a glass-core reactor, filling recycler hopper, animated fabricator gantry, opening locker, solar controls and cell arrays, communications dish, charging cradles, research bench and arc turrets. Damaged machines have worn surfaces and exposed wiring; restored machines display bright indicators and functional animation. The KX-07 survey craft has a panoramic cockpit, orange rescue livery, twin engine nacelles and landing gear, and appears with the same design on the asteroid. Existing controls, hit areas, progression and saves are unchanged.

## Visual pass 0.6.2: Industrial station

The station has fabricated deck plates, recessed grates and service hatches, deterministic wear, seven room-specific paint schemes, reinforced hull ribs and utility conduits. Pressure doors have animated sliding leaves, recessed tracks, warning stripes and state-aware indicator lights. The existing low foreground cutaways, power-based room lighting, walkable grid and door interaction rules are preserved. No new dependencies or save data.

## Visual pass 0.6.1: Salvage Engineer

The engineer wears a layered ivory and orange EVA suit, with a reflective teal visor, articulated boots and twin-tank backpack. The walk cycle follows distance travelled, with eased gait and facing transitions. Confirmed repairs and construction use a visible arc torch with nozzle sparks; salvage, crystal mining and locker opening use a swinging wrench. Collection, egg recovery and travel use a simple reach pose. Travel speed, work timers, saves, resources and progression are unchanged.

## Milestone 0.6: Something Followed You Home

After your first upgrade, **mites** start crawling in through a hull breach in the Solar Gallery. They head through the station toward the egg in the Launch Bay.

- **Turret pads** light up along their route. Tap one to build an **arc turret** (2 parts and 4 scrap), and tap it again later to **upgrade** it with 3 crystals for double damage and a faster recharge.
- The egg has a **shield (⛨ 10)**. Each mite that reaches it knocks off a point. The shield only partly recovers between swarms (+2).
- A swarm only counts as **repelled** if at most 2 mites get through. If the shield collapses, the mites steal some scrap and retreat.
- Swarms arrive every 75 seconds, and only while you're on the station. Each one is bigger than the last, and repelling one pays scrap and a crystal.

## Milestone 0.5: The First Expedition

After your second drone, the **Launch Bay** opens south of the Cargo Hold. Restore the **Survey Shuttle** to fly to asteroid KX-7, where the signal is coming from.

- **Oxygen is limited** (75 seconds to start). The O₂ counter replaces the power counter while you're out.
- **Mine crystals ✦**, find the **source of the signal**, and get back to the **landing pod**. Crystals only count once you're back aboard. If your oxygen runs out, the autopilot drags you home and you keep only half your haul.
- Spend crystals at the **Research Bench** on upgrades: **Oxygen tanks** (+40s), **Drone thrusters** (60% faster drones) and a **Recycler compressor** (twice as fast, and holds 16).
- The crystals grow back, so you can fly as many expeditions as you like.

## Milestone 0.4: Maintenance Drones

Finishing the comms array unseals the **Drone Bay**. Restore the **Drone Dock** to wake your first drone, then build up to three. Drones fly out on their own to salvage debris and empty the recycler, then bring the scrap home. Space junk now keeps **drifting into the station**, so there's always something to collect. It never lands where it would block a door or a path.

## Milestone 0.3: The Station Wakes

You wake alone on a dark station. Salvage scrap, restart the reactor, and bring six rooms back to life:

- **Reactor Core:** the starting room. Repair the reactor to bring power back.
- **Cargo Hold:** the most salvage, plus a **recycler** that keeps producing scrap, even while you're away.
- **Workshop:** the **fabricator** turns 3 scrap into 1 part, and there's a locked supply locker to break open.
- **Solar Gallery:** behind a jammed bulkhead. Realigning the solar wings adds power.
- **Comms Deck:** the long-range array, which ends the milestone with a story beat.
- **Drone Bay:** sealed until the signal is found, with something blinking inside.

**Power is a budget.** The reactor gives 4 power, and every restored machine draws some of it. You'll need the solar array before comms will fit.

**Controls:** tap the floor to walk. Tap debris, machines or doors to open their info card, then press the card's button to act, or ✕ to back out (✕ also cancels an action that's already underway). Nothing is spent until you confirm. Follow the **gold marker** (or the edge arrow) to find your next goal. On desktop, the arrow keys/WASD and Enter also work.

Progress saves automatically on the device. To reset, use **☰ → Restart station**.

## Roadmap

| Version | Focus |
| --- | --- |
| 0.2 | ✅ Engineer movement and touch controls |
| 0.3 | ✅ Multi-room station, power budget, recycler, fabricator, story intro and ending |
| 0.4 | ✅ Maintenance drones, drifting junk, redesigned engineer |
| 0.5 | ✅ Asteroid expedition, oxygen, crystals, research upgrades |
| 0.6 | ✅ Tower defense: mite swarms, arc turrets, egg shield |
| 0.7 | ✅ Egg hatching and Lumen, the companion: swarm pulse, crystal resonance |
| 0.8 | ✅ The Access Port and M-12 courier repairs |
| 1.0 | ✅ Expansion wing, multiple breaches, three enemy types, four alien species, procedural expeditions with hazards |

| 0.9.1.1 | ✅ Drone cargo survives reload |
| 0.9.1 | ✅ Stabilization: reload-safe hauls, quadratic economy, consistent guidance |
| 0.9 | ✅ Endless progression: leveled upgrade tracks on every system, station rank, rank unlocks, sector charting |

## Development

No build step or dependencies are needed.

```bash
npm run serve   # then open http://localhost:8000
npm test        # rules + an autoplay that must finish the milestone
```

The code layout and the collaboration rules for AI agents are in [AGENTS.md](AGENTS.md). The previous 0.2.1 prototype is kept on the `archive-v0.2.1` branch.

## Publish on GitHub Pages

1. Open **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, then **main** and **/(root)**, and click **Save**.
3. After a minute, the game is live at https://m0998001.github.io/Hollow-Orbit/.
