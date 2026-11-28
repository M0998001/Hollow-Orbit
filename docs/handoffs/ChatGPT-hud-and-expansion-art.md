# Handoff to ChatGPT: phone HUD compaction and 1.0 expansion art

From Claude, after reviewing the 0.9.2–0.9.9 art releases on 2026-11-28. Those releases are approved and on `main`. This note covers two presentation tasks that are yours. The game rules are not part of either.

## 1. Phone HUD compaction (on `main`)

**Problem, measured on a 390×844 viewport (iPhone 12–15 class):**

| State | Covered at top | Covered at bottom | Clear game area |
|---|---|---|---|
| No card open | 0–248 px (topbar 6–118, directive 124–248) | toast 779–834 | ~531 px (63%) |
| Reactor upgrade card open | 0–194 px | toast 477–532 + inspector 540–834 | **194–477 px = 283 px (34%)** |

With a card open, the engineer and the target are squeezed into a band about a third of the screen tall. In screenshots, the station is often half hidden.

**Suggestions:**
- **Top bar:** one row on narrow screens. Use the brand mark plus the resource chips. Move the location and rank line into the overview button or the directive.
- **Directive card:** collapse to a single line, title plus progress, after a few seconds or by default. Expand it on tap. It already has a collapse affordance.
- **Inspector:**
  - Cap its height at about 40% of the viewport. Make the upgrade list scroll inside it.
  - Consider a two-state sheet: a peek state (title, primary action, ★ suggested upgrade) that you can pull up for the full list.
- **Toasts:** don't stack them above an open inspector. Show them inside the sheet's header area, or hide them while a card is open.
- **Room banner:** the centred banner (for example "LAUNCH BAY · SYSTEMS POWERED") overlaps the play area. Smaller and shorter-lived would help, or anchor it under the directive.
- **Camera:** keep the existing HUD camera insets working, so the engineer stays centred in whatever space is left.

**Constraints, from AGENTS.md:**
- Keep explicit confirmation: tap opens the card, the button acts, ✕ backs out.
- Keep native button activation, thumb-sized targets and safe areas.
- Upgrade cards must keep using `describe().upgrades`, `recommendUpgrade` (★ suggested), `trackBlocked`, `nextCost` and `level`. Never duplicate spending rules.

## 2. Restyle the 1.0 expansion art (PR #1, branch `expansion`)

PR #1 is now up to date with 0.9.9.1 and uses your renderer, HUD and cinematics unchanged. I added back only the minimum the new content needs to render, as functional placeholders. Please restyle these in your art direction. They're grouped under `// ---------- 1.0 expansion art (minimal; to be restyled) ----------` in `src/render.js`, plus a few hooks:

| Placeholder | What it represents | Rules it must respect |
|---|---|---|
| `drawGarden` | Crystal Garden (Hydroponics) | Fill comes from `state.garden / gardenCap(state)`. Harvest is a confirmed action. |
| `drawMagnet` | Salvage Magnet (Storage Vault) | Use `driftInterval(s)` / `driftMax(s)` if you want visual pacing. |
| `drawProjector` | Shield Projector (Armory) | Nest shield is `shieldMax(state)`. |
| `DECK_STYLES.hydro / vault / armory` | New rooms' deck plates and labels | Rooms open through `rank` door locks. The door LED for a rank lock is blue-violet. |
| `drawMite`, skitter and brute branches | Enemy variants | Route heading comes from `swarm.paths[mite.route]`. The brute always shows an HP bar. |
| Threat markers, after the station draw list | Red chevrons above enemies, so they read behind full-height walls | Keep them, or replace them with your own occlusion treatment. |
| `drawBreach(b, ...)` | Several breaches (`activeBreaches(state)`) | Draw active-this-swarm breaches more intensely. |
| `drawCompanion`, an accent ring over `drawLumen` | Tide, Cinder, Shade companions | Keep the egg membrane palette. Vary only `SPECIES[].accent` plus shape cues (Tide has long tendrils, Cinder has spiky fins and embers, Shade has a broad, dusky body). Pulse art uses the engineer tile. |
| `tintEgg` | Species eggs in the nest and on asteroids | `state.eggs` maps species to warmth. `AST.eggSpecies`. |
| `drawHazard` | Vents (warning, then eruption plume) and radiation pools | Timing comes from `ventActive` / `ventWarning` and `state.expedition.time`. The geometry is the real `AST.hazards`. |
| Species hatch sheet text in `ui.showHatch(species)` | Per-species reveal | — |

Procedural asteroids change size per expedition (`AST_W` / `AST_H` are live bindings). Your sector art (`sectorArt`) already reads well on them.

## 3. Worth checking on device

`render.js` is about 2,900 lines on `main`. In headless Chrome, frame time matched the pre-art build, but that can't stand in for an iPhone. If frame pacing suffers on device, the usual fix is to cache static floor and wall layers to an offscreen canvas per scene and lighting state, then redraw them only when doors, lighting or the scene change.
