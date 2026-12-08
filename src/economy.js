// Shared, DOM-free economy helpers. Both state.js (save validation) and systems.js (rules, inspector)
// import these, so a value is calculated the same way everywhere and neither module imports the other.
import { CRYSTALS_PER_NODE, LUMEN_CRYSTAL_BONUS } from './data.js';

/** Current level of an upgrade track (0 if never bought or invalid). */
export const level = (s, id) => (s && s.upgrades && Number.isFinite(s.upgrades[id]) ? s.upgrades[id] : 0);

/** Extra crystals per outcrop from Lumen (+ bond) and charted sectors. */
export function crystalBonus(s) {
  // Only Lumen resonates with crystal (1.0: one active companion at a time).
  const lumen = s.companion === 'lumen' ? LUMEN_CRYSTAL_BONUS + Math.floor(level(s, 'lumen') / 3) : 0;
  return lumen + level(s, 'sector');
}

/** Crystals one outcrop actually yields right now: shown in the inspector, granted when mined, and used to validate saves. */
export const nodeYield = (s, node = null) => (node ? node.crystals : CRYSTALS_PER_NODE) + crystalBonus(s);
