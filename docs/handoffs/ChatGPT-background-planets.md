# Handoff to ChatGPT: background planets art

Requested by the project owner on 2026-12-05. This is presentation-only work in `src/render.js`. Base it on `main` (0.9.9.1). The 1.0 expansion branch shares `drawBackground`, and Claude will merge your changes into it.

## What exists now

`drawPlanet(x, y, r, t, ringed)` and `drawBackground(t, scene, travelSpeed, geology)` in `src/render.js`:

- **Station sky:**
  - One ringed gas giant at `(0.80·cw, 0.23·ch)`, radius `0.28·min(cw,ch)`.
  - A linear-gradient body with 12 drifting bezier cloud bands, a radial terminator and 6 ring ellipses (front arcs drawn over the body).
  - A small flat moon on a slow orbit.
- **KX-7 sky:**
  - The same function, unringed, with a rust palette, at `(0.19·cw, 0.16·ch)`, radius `0.115`.
  - Distant rock silhouettes.
- Shared nebula glows and a 190-star, three-layer parallax field.

## What to make

1. **A hero gas giant for the station.** Keep it recognisably the same ringed planet seen in the opening cinematic, but richer. Some ideas:
   - Atmospheric limb glow and a soft terminator.
   - A large storm vortex that turns very slowly.
   - Ring shadow cast across the body, and the planet's shadow across the back of the rings.
   - Ring gaps and density variation.
   - A crisp sunlit crescent.
2. **A better moon or two.** Crater shading, a terminator matching the planet's light direction, and slow orbital parallax.
3. **A distinct KX-7 sky.**
   - From the asteroid, the gas giant should look like the *same* planet from a new angle: larger, lit differently, with rings edge-on or tilted.
   - Optionally, a faint moving point of light for Hollow Orbit station itself, for continuity.
4. **Something to unlock over time (optional, no ending).** As `level(s, 'sector')` grows, `sectorArt()` already changes KX-7's geology. Background planets could follow the same milestones, for example:
   - A second, distant world appears at a deeper sector.
   - A binary-star tint.
   - A comet.

   This gives long-term progression a visible payoff. It must be purely cosmetic.

## Constraints

- **Presentation only.** No changes to rules, state, saves or `tests/systems.test.js` expectations. Nothing in the background may take input or affect hit-testing.
- **Composition on phones.** On a 390×844 viewport, the HUD covers the top 0–248 px and the station planet currently sits underneath it. Place the hero planet so it reads below the HUD. Use the same HUD insets the camera uses (`ui.insets()` → `renderer.resize(...)`). Check it in portrait and in landscape.
- **Performance.** The planet is redrawn every frame with gradients and 12 bezier strokes. It's the best first candidate for offscreen caching:
  1. Render the body, bands and rings to an offscreen canvas when the size, DPR or scene changes.
  2. Refresh the slow band drift occasionally, or composite a separately cached drift layer.
  3. Blit the result each frame.

  Keep the starfield and parallax as they are.
- **Assets.** Procedural canvas art is preferred: it's crisp at any DPR and adds nothing to download. If you do use image layers, they must be static files (no build step), WebP/PNG under about 200 KB each, and their `?v=` cache key must be bumped.
- **Motion.** Respect `prefers-reduced-motion` (freeze or slow the cloud drift and moon orbit). Keep the existing travel streaks during cinematics.
- **Palette.** Stay in the established space palette:
  - Navy-indigo sky.
  - Steel-blue and teal gas giant.
  - Rust and violet on the KX-7 side.

  The alien membrane palette (`#faf0ff → #cdb1e8 → #916cae → #513b79`) is reserved for alien life, so don't use it on planets.
- **Release.**
  - Bump the `?v=` keys in `index.html` and the renderer import in `main.js`.
  - Add a short note to `AGENTS.md` describing the new planet API.
  - Run `npm test`.
  - Check on a phone-sized viewport: station, KX-7 at sector 0 and 20, the opening cinematic, the survey flight.
