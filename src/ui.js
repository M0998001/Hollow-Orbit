// DOM heads-up display. Reads state, never changes game rules.
import { currentObjective, objectiveProgress, powerCap, powerUsed, describe, stationRank } from './systems.js';
import { SPECIES } from './data.js';

const $ = id => document.getElementById(id);

export function createUI(handlers) {
  const el = {
    scrap: $('scrap'), parts: $('parts'), power: $('power'), crystals: $('crystals'), chipCrystals: $('chipCrystals'), powerIcon: $('powerIcon'),
    chipScrap: $('chipScrap'), chipParts: $('chipParts'), chipPower: $('chipPower'),
    objective: $('objective'), objStep: $('objStep'), objTitle: $('objTitle'), objDetail: $('objDetail'), objProgress: $('objProgress'),
    banner: $('banner'), bannerName: $('bannerName'), bannerSub: $('bannerSub'),
    toast: $('toast'), bottom: $('bottom'), topbar: $('topbar'),
    inspClose: $('inspClose'), insp: $('inspector'), inspKind: $('inspKind'), inspTitle: $('inspTitle'), inspDesc: $('inspDesc'), inspMeta: $('inspMeta'), inspAction: $('inspAction'),
    menu: $('menu'), soundBtn: $('soundBtn'), restartBtn: $('restartBtn'),
    intro: $('intro'), complete: $('complete'),
  };
  let last = {}, toastTimer = 0, bannerTimer = 0, collapseTimer = 0, lastObjective = null, restartArmed = 0;

  // ----- wiring -----
  el.inspAction.addEventListener('click', () => handlers.onAction());
  $('inspClose').addEventListener('click', () => handlers.onDeselect());
  $('menuBtn').addEventListener('click', () => { el.menu.hidden = false; disarmRestart(); });
  $('menuClose').addEventListener('click', () => { el.menu.hidden = true; });
  el.menu.addEventListener('click', e => { if (e.target === el.menu) el.menu.hidden = true; });
  el.soundBtn.addEventListener('click', () => handlers.onToggleSound());
  $('howBtn').addEventListener('click', () => { el.menu.hidden = true; el.intro.hidden = false; });
  $('replayIntroBtn').addEventListener('click', () => { el.menu.hidden = true; handlers.onReplayIntro(); });
  el.restartBtn.addEventListener('click', () => {
    if (Date.now() - restartArmed < 4000) { el.menu.hidden = true; disarmRestart(); handlers.onRestart(); return; }
    restartArmed = Date.now();
    el.restartBtn.classList.add('confirm');
    el.restartBtn.textContent = 'Tap again to erase progress';
  });
  $('introStart').addEventListener('click', () => { el.intro.hidden = true; handlers.onIntroClosed(); });
  $('completeClose').addEventListener('click', () => { el.complete.hidden = true; });
  $('hatchClose').addEventListener('click', () => { $('hatch').hidden = true; });
  // Upgrade buttons on a machine card. Each is a confirmed action.
  const upgBox = $('inspUpgrades');
  upgBox.addEventListener('click', e => { const b = e.target.closest('button[data-up]'); if (b && !b.disabled) handlers.onUpgrade(b.dataset.up); });
  let lastUpg = '';
  function renderUpgrades(list, busy) {
    const key = JSON.stringify(list || null) + busy;
    if (key === lastUpg) return;
    lastUpg = key;
    upgBox.hidden = !list || !list.length;
    upgBox.replaceChildren(...(list || []).map(u => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = u.recommended ? 'upg rec' : 'upg'; b.dataset.up = u.id; b.disabled = busy || !u.enabled;
      const t = document.createElement('b'); t.textContent = u.label;
      const m = document.createElement('small'); m.textContent = u.meta;
      b.append(t, m);
      return b;
    }));
  }
  el.objective.addEventListener('click', () => { el.objective.classList.toggle('collapsed'); handlers.onLayout(); });

  function disarmRestart() {
    restartArmed = 0;
    el.restartBtn.classList.remove('confirm');
    el.restartBtn.textContent = 'Restart station';
  }

  function set(node, key, value) {
    if (last[key] === value) return false;
    last[key] = value; node.textContent = value; return true;
  }
  function pop(chip) {
    chip.classList.remove('pop'); void chip.offsetWidth; chip.classList.add('pop');
    setTimeout(() => chip.classList.remove('pop'), 180);
  }

  function update(state, selection, busyLabel = null) {
    const prevScrap = last.scrapN, prevParts = last.partsN;
    set(el.scrap, 'scrap', String(state.scrap));
    set(el.parts, 'parts', String(state.parts));
    if (prevScrap !== undefined && state.scrap > prevScrap) pop(el.chipScrap);
    if (prevParts !== undefined && state.parts > prevParts) pop(el.chipParts);
    last.scrapN = state.scrap; last.partsN = state.parts;
    const cap = powerCap(state), used = powerUsed(state);
    const away = state.scene === 'asteroid' && state.expedition;
    // On the asteroid the power chip becomes an oxygen countdown.
    set(el.powerIcon, 'pi', away ? 'O₂' : '⚡︎');
    set(el.power, 'power', away ? `${Math.max(0, Math.ceil(state.expedition.o2))}s` : `${used}/${cap}`);
    el.chipPower.classList.toggle('o2', Boolean(away));
    el.chipPower.classList.toggle('low', Boolean(away) && state.expedition.o2 < 20);
    el.chipPower.classList.toggle('off', !away && cap === 0);
    const crystals = state.crystals + (away ? state.expedition.haul : 0);
    el.chipCrystals.hidden = !(crystals > 0 || away || state.machines.shuttle);
    set(el.crystals, 'crystals', away && state.expedition.haul ? `${state.crystals}+${state.expedition.haul}` : String(state.crystals));

    const obj = currentObjective(state);
    set(el.objStep, 'objStep', obj.id === 'goals' ? `RANK ${stationRank(state)}` : `${obj.index + 1} / ${obj.total}`);
    set(el.objTitle, 'objTitle', obj.title);
    set(el.objDetail, 'objDetail', obj.detail);
    set(el.objProgress, 'objProgress', objectiveProgress(state));
    if (lastObjective !== obj.id) {
      const isFirst = lastObjective === null;
      lastObjective = obj.id;
      el.objective.classList.remove('collapsed');
      if (!isFirst) { el.objective.classList.add('flash'); setTimeout(() => el.objective.classList.remove('flash'), 1400); }
      clearTimeout(collapseTimer);
      if (window.innerWidth < 700) collapseTimer = setTimeout(() => { el.objective.classList.add('collapsed'); handlers.onLayout(); }, 9000);
      handlers.onLayout();
    }

    // Inspector
    const d = selection ? describe(state, selection) : null;
    const wasHidden = el.insp.hidden;
    el.insp.hidden = !d;
    if (d) {
      set(el.inspKind, 'ik', d.kind);
      set(el.inspTitle, 'it', d.title);
      set(el.inspDesc, 'id', d.desc);
      set(el.inspMeta, 'im', d.meta || '');
      el.inspAction.hidden = !d.action && !busyLabel;
      if (busyLabel) set(el.inspAction, 'ia', busyLabel);
      else if (d.action) set(el.inspAction, 'ia', d.action);
      el.inspAction.disabled = Boolean(busyLabel) || d.enabled === false;
      el.inspClose.setAttribute('aria-label', busyLabel ? 'Cancel' : 'Close');
      renderUpgrades(d.upgrades, Boolean(busyLabel));
    }
    if (wasHidden !== el.insp.hidden) handlers.onLayout();
  }

  function toast(message, kind = '') {
    if (!message) return;
    el.toast.textContent = message;
    el.toast.className = `toast show ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.className = 'toast'; }, Math.min(9000, 4500 + message.length * 45));
  }

  function banner(name, sub) {
    el.bannerName.textContent = name;
    el.bannerSub.textContent = sub || '';
    el.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.banner.classList.remove('show'), 1800);
  }

  /** Screen space covered by HUD at top and bottom, so the camera can center between them. */
  function insets() {
    const objRect = el.objective.getBoundingClientRect();
    const narrow = window.innerWidth < 700;
    const top = narrow ? objRect.bottom : el.topbar.getBoundingClientRect().bottom;
    const bottom = el.insp.hidden ? 40 : window.innerHeight - el.insp.getBoundingClientRect().top;
    return { top, bottom: narrow ? bottom : Math.min(bottom, 60) };
  }

  return {
    update, toast, banner, insets,
    setSound(on) { el.soundBtn.textContent = `Sound: ${on ? 'on' : 'off'}`; },
    showIntro() { el.intro.hidden = false; },
    showComplete() { el.complete.hidden = false; },
    showHatch(species = 'lumen') {
      const sheet = $('hatch');
      if (species !== 'lumen') {
        const sp = SPECIES.find(x => x.id === species);
        const looks = { tide: 'long, drifting tendrils the colour of shallow water', cinder: 'jagged little fins that shed sparks like embers', shade: 'a broad, dusky body that seems to drink the light' }[species];
        sheet.querySelector('h2').textContent = sp.name;
        const ps = sheet.querySelectorAll('p');
        ps[0].textContent = `The shell splits along its glowing seams. ${sp.name} unfolds with ${looks}, and settles at your shoulder.`;
        ps[1].textContent = 'Only one companion can keep up with you at a time. The others rest in the nest, and you can swap any time.';
        ps[2].textContent = sp.ability;
      }
      sheet.hidden = false;
    },
    modalOpen() { return !el.intro.hidden || !el.menu.hidden || !el.complete.hidden || !$('hatch').hidden; },
    resetCache() { last = {}; lastObjective = null; },
  };
}
