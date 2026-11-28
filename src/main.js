// Entry point: owns the game loop and connects state, input, renderer, HUD and audio.
import { ROOMS } from './data.js';
import { load, save, clear, newState } from './state.js';
import { findPath, pathToAdjacent, isAdjacent, passable, roomAt } from './map.js';
import {
  interact, tick, syncDoors, applyOffline, workTime, targetPos, isInteractive,
  objectiveTarget, roomLit, currentObjective, describe, level,
} from './systems.js';
import { createRenderer, sectorArt, miningContacts, feedbackPalette } from './render.js?v=100';
import { createWalkRig, advanceWalk } from './gait.js?v=100';
import { createUI } from './ui.js?v=100';
import { sfx, unlock, isMuted, setMuted } from './audio.js?v=100';
import { createIntro, advanceIntro, introMoment, needsIntro, INTRO_DURATION } from './intro.js?v=100';

const storage = (() => { try { return window.localStorage; } catch (_) { return null; } })();
const canvas = document.getElementById('game');

let state = load(storage);
const offline = applyOffline(state);
syncDoors(state);

const eng = makeEngineer(state.player);
let selection = null;
let lastRoom = null;
let lastBeacon = null, deselectTimer = 0, lastScene = state.scene;
let dirty = false, saveClock = 0, lastT = 0, workFx = 0, completeTimer = null;
let travel = null, opening = null;
const openingEl = Object.fromEntries(['opening','openingLabel','openingTitle','openingSpeaker','openingLine','openingPrimary','openingSkip','openingProgress','openingControls'].map(id=>[id,document.getElementById(id)]));
const reducedOpening = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const TRAVEL_SECONDS = 2.4;
const travelOverlay = document.getElementById('travelOverlay');
const travelTitle = document.getElementById('travelTitle');
const travelSub = document.getElementById('travelSub');
const travelSkip = document.getElementById('travelSkip');

function makeEngineer(tile) {
  return { x: tile.x, y: tile.y, tile: { ...tile }, path: [], pending: null, work: null, facing: 1, back: false, heading: 0, walkRig: createWalkRig(tile, 0) };
}

const renderer = createRenderer(canvas);
const ui = createUI({
  onAction: () => { if (!opening && !travel && selection && !busyWith(selection)) useTarget({ type: selection.type, id: selection.id }); },
  onDeselect: () => { cancelAction(); selection = null; },
  onToggleSound: () => { setMuted(!isMuted()); ui.setSound(!isMuted()); },
  onRestart: restart,
  onReplayIntro: () => { if(!opening&&!travel)beginOpening(true); },
  onIntroClosed: () => { unlock(); },
  onUpgrade: id => { if (!opening && !travel && selection && !busyWith(selection)) useTarget({ ...selection, upgrade: id }); },
  onLayout: () => requestAnimationFrame(() => renderer.resize(ui.insets())),
});
ui.setSound(!isMuted());

// ---------- persistence ----------
function persist() { state.player = { ...eng.tile }; save(storage, state); dirty = false; }
function restart() {
  renderer.fx.clearEffects();
  clear(storage);
  state = newState();
  Object.assign(eng, makeEngineer(state.player));
  selection = null; lastRoom = null; lastScene = state.scene;
  travel = null; travelOverlay.hidden = true; document.body.classList.remove('in-transit');
  renderer.snap();
  ui.resetCache();
  persist();
  ui.update(state,null);
  beginOpening();
}

// ---------- opening / presentation ----------
function beginOpening(replay=false){
  renderer.fx.clearEffects();
  opening=createIntro();
  opening.replay=replay;
  if(replay){opening.previewState=newState();opening.previewEng=makeEngineer(opening.previewState.player);}
  renderer.snap();
  document.body.classList.add('in-opening');
  openingEl.opening.hidden=false;
  setOpeningCopy('title');
}
function setOpeningCopy(phase,beat=null){
  const o=openingEl;
  o.opening.dataset.phase=phase;
  o.openingPrimary.hidden=phase==='playing';
  o.openingSkip.hidden=phase==='briefing';
  o.openingControls.hidden=phase!=='briefing';
  o.openingProgress.hidden=phase!=='playing';
  if(phase==='title'){
    o.openingLabel.textContent='SECTOR 07 // EMERGENCY ARRIVAL';
    o.openingTitle.textContent='HOLLOW ORBIT';
    o.openingSpeaker.textContent='A salvage engineer. Alone.';
    o.openingLine.textContent='A routine journey into uncharted space is about to become a fight for survival.';
    o.openingPrimary.textContent='Begin flight';
    o.openingSkip.textContent='Skip cinematic';
    o.opening.dataset.beat='';
  }else if(phase==='briefing'){
    o.openingLabel.textContent='05 / STRANDED · REACTOR CORE';
    o.openingTitle.textContent='No way home. Yet.';
    o.openingSpeaker.textContent='ENGINEER';
    o.openingLine.textContent='I made it through the emergency hatch. My ship is wrecked, and there’s no sign of the crew. I need to get this station running before my suit reserves fail.';
    o.openingPrimary.textContent=opening.replay?'Return to game':'Begin repairs';
    o.opening.dataset.beat='';
  }else{
    o.openingLabel.textContent=beat.label;
    o.openingTitle.textContent=beat.title;
    o.openingSpeaker.textContent=beat.speaker;
    o.openingLine.textContent=beat.line;
    o.openingProgress.value=opening.elapsed/INTRO_DURATION;
    o.opening.dataset.beat=beat.id;
  }
}
function playOpening(){
  if(!opening||opening.phase!=='title')return;
  unlock();opening.phase='playing';
  const m=introMoment(0);opening.index=m.index;
  setOpeningCopy('playing',m.beat);sfx.introCruise();
  openingEl.openingSkip.focus({preventScroll:true});
}
function openingBriefing(){
  if(!opening)return;
  opening.phase='briefing';renderer.snap();setOpeningCopy('briefing');
  openingEl.openingPrimary.focus({preventScroll:true});
}
function finishOpening(){
  if(!opening||opening.phase!=='briefing')return;
  unlock();const replay=opening.replay;opening=null;
  if(!replay){state.introSeen=true;persist();}
  openingEl.opening.hidden=true;document.body.classList.remove('in-opening');
  renderer.snap();ui.resetCache();ui.update(state,null);renderer.resize(ui.insets());
  if(replay)ui.toast(currentObjective(state).detail);
  else {ui.banner('Reactor Core','Emergency systems only');ui.toast('Recover 6 scrap, then restart the reactor. Follow the gold marker.');}
  canvas.focus({preventScroll:true});
}
openingEl.openingPrimary.addEventListener('click',()=>{
  if(opening?.phase==='title')playOpening();else finishOpening();
});
openingEl.openingSkip.addEventListener('click',()=>{unlock();openingBriefing();});
function renderOpeningFrame(t,dt){
  if(!opening)return false;
  if(opening.phase==='title')renderer.drawIntro(t,'title',0,reducedOpening());
  else if(opening.phase==='playing'){
    const m=advanceIntro(opening,document.hidden?0:dt);
    if(m.changed){
      setOpeningCopy('playing',m.beat);
      if(m.beat.id==='failure')sfx.introFailure();
      if(m.beat.id==='distress')sfx.introRadio();
      if(m.beat.id==='aftermath')sfx.introAftermath();
    }
    if(m.done)openingBriefing();
    else{
      openingEl.openingProgress.value=opening.elapsed/INTRO_DURATION;
      if(m.beat.id==='impact'&&m.progress>=.55&&!opening.impactSound){opening.impactSound=true;sfx.introImpact();}
      if(m.beat.id!=='aftermath'){
        renderer.drawIntro(t,m.beat.id,m.progress,reducedOpening());
        requestAnimationFrame(frame);return true;
      }
    }
  }
  if(opening.phase==='briefing'||(opening.phase==='playing'&&introMoment(opening.elapsed).beat.id==='aftermath')){
    const previewState=opening.previewState||state,previewEng=opening.previewEng||eng;
    const beacon=objectiveTarget(previewState,previewEng.tile);
    renderer.draw({state:previewState,eng:previewEng,t,dt,selection:null,beacon});
  }
  requestAnimationFrame(frame);return true;
}

// ---------- movement ----------
function anchorTile() { return eng.path.length ? eng.path[0] : { ...eng.tile }; }

function setRoute(route) {
  const moving = eng.path.length > 0;
  eng.path = moving ? [eng.path[0], ...route.slice(1)] : route.slice(1);
}

function walkTo(tile) {
  if(opening||travel)return false;
  eng.work = null; eng.pending = null;
  const route = findPath(state, anchorTile(), tile);
  if (!route) { ui.toast("Can't get there.", 'error'); sfx.error(); return false; }
  setRoute(route);
  return true;
}

/** Tap or action button on an interactable. */
/** Tap on an interactable: open its card. Nothing happens until the player confirms. */
function select(target) {
  if (!isInteractive(state, target)) return;
  clearTimeout(deselectTimer);
  selection = target;
  sfx.tap();
}

/** Is the engineer currently heading to, or working on, this target? */
function busyWith(target) {
  return sameTarget(eng.pending, target) || sameTarget(eng.work?.target, target);
}

/** The ✕ button: stop whatever the engineer was about to do. */
function cancelAction() {
  if (!eng.pending && !eng.work) return;
  eng.pending = null; eng.work = null;
  eng.path = eng.path.slice(0, 1); // finish the current step, then stop
  ui.toast('Cancelled.');
}

/** Confirmed action (card button or Enter): walk over and do it. */
function useTarget(target) {
  if (opening || travel || !isInteractive(state, target)) return;
  selection = target;
  const time = workTime(state, target);
  if (time === 0) {
    // Nothing to do there yet: explain instead of walking over.
    const result = interact(state, target);
    handleEvents(result.events);
    ui.toast(result.message, result.ok ? '' : 'error');
    if (!result.events.some(e => e.type === 'error')) sfx.tap();
    return;
  }
  sfx.tap();
  const pos = targetPos(target, state);
  if (!eng.path.length && isAdjacent(eng.tile, pos)) {
    if (eng.work && sameTarget(eng.work.target, target)) return;
    startWork(target);
    return;
  }
  eng.work = null;
  const route = pathToAdjacent(state, anchorTile(), pos);
  if (!route) { ui.toast("Can't find a way there yet.", 'error'); sfx.error(); return; }
  setRoute(route);
  eng.pending = target;
}

const sameTarget = (a, b) => a && b && a.type === b.type && a.id === b.id;

function startWork(target) {
  const pos = targetPos(target, state);
  face(pos.x - eng.tile.x, pos.y - eng.tile.y);
  const dur = workTime(state, target);
  if (dur <= 0) { resolve(target); return; }
  eng.work = { target, t: 0, dur };
  workFx = 0; // reset feedback cadence for each confirmed action
}

/** Launch or return: commit the new scene first, then present a transient film. */
function syncScene() {
  if (state.scene === lastScene) return;
  lastScene = state.scene;
  renderer.fx.clearEffects();
  Object.assign(eng, makeEngineer(state.player));
  selection = null; lastRoom = null;
  renderer.snap();
  persist(); // even emergency recall is saved at the destination before the film
  travel = { destination: state.scene, elapsed: 0 };
  travelTitle.textContent = state.scene === 'asteroid' ? 'KX-7 · Sector '+(level(state,'sector')+1) : 'Hollow Orbit';
  travelSub.textContent = state.scene === 'asteroid' ? 'Outbound · '+sectorArt(level(state,'sector')).name : 'Inbound · returning to Launch Bay';
  travelOverlay.hidden = false;
  document.body.classList.add('in-transit');
  ui.update(state, null);
}
function finishTravel() {
  if (!travel) return;
  travel = null;
  travelOverlay.hidden = true;
  document.body.classList.remove('in-transit');
  renderer.snap();
  if (state.scene === 'asteroid') ui.banner('KX-7 · Sector '+(level(state,'sector')+1),sectorArt(level(state,'sector')).name+' · O₂ '+Math.round(state.expedition.o2)+'s');
  else ui.banner('Hollow Orbit', 'Launch Bay');
  ui.update(state, null);
  canvas.focus({ preventScroll: true });
}
travelSkip.addEventListener('click', finishTravel);
function renderTravelFrame(t, dt) {
  if (!travel) return false;
  travel.elapsed = Math.min(TRAVEL_SECONDS, travel.elapsed + dt);
  renderer.drawTravel(t, travel.elapsed / TRAVEL_SECONDS, travel.destination,reducedOpening(),level(state,'sector'));
  if (travel.elapsed >= TRAVEL_SECONDS) finishTravel();
  requestAnimationFrame(frame);
  return true;
}

function resolve(target) {
  eng.work = null;
  const result = interact(state, target);
  syncScene();
  handleEvents(result.events);
  handleEvents(syncDoors(state),'station');
  ui.toast(result.message, result.ok ? 'good' : 'error');
  // Leave the card up for a moment so the result can be read, then tidy it away.
  if (sameTarget(selection, target) && (!isInteractive(state, target) || (result.ok && !describe(state, target)?.repeatable))) {
    clearTimeout(deselectTimer);
    deselectTimer = setTimeout(() => { if (sameTarget(selection, target)) selection = null; }, 3500);
  }
  persist();
}

function face(dx, dy) {
  const sx = dx - dy, sy = dx + dy; // screen-space direction
  if (Math.hypot(dx,dy)>1e-7) eng.heading = Math.atan2(dy,dx);
  if (Math.abs(sx) > 0.01) eng.facing = sx > 0 ? 1 : -1;
  if (Math.abs(sy) > 0.01) eng.back = sy < 0; // walking "up" the screen shows the engineer's back
}

function updateMovement(dt) {
  // The walking rig follows travelled distance and actual route; gameplay
  // still moves at the original rate and checks the same grid collisions.
  let travelled = 0, contacts = 0;
  let budget = dt * 3.2; // tiles per second
  while (budget > 0 && eng.path.length) {
    const next = eng.path[0];
    const dx = next.x - eng.x, dy = next.y - eng.y;
    const dist = Math.hypot(dx, dy);
    face(dx, dy);
    if (dist <= budget + 1e-6) {
      eng.x = next.x; eng.y = next.y; eng.tile = { x: next.x, y: next.y };
      eng.path.shift(); budget -= dist; travelled += dist;
      state.player = { ...eng.tile };
      dirty = true;
      // A door could have closed or debris may block: re-check the route.
      if (eng.path.length && !passable(state, eng.path[0].x, eng.path[0].y)) eng.path = [];
      contacts += advanceWalk(eng.walkRig,eng,eng.path,dist,dist/3.2,eng.heading);
    } else {
      eng.x += dx / dist * budget; eng.y += dy / dist * budget; travelled += budget;
      contacts += advanceWalk(eng.walkRig,eng,eng.path,budget,budget/3.2,eng.heading); budget = 0;
    }
  }
  if (travelled<1e-7 && dt>0) advanceWalk(eng.walkRig,eng,eng.path,0,dt,eng.heading);
  if(contacts) sfx.step();
  if (!eng.path.length && eng.pending) {
    const target = eng.pending; eng.pending = null;
    if (isInteractive(state, target) && isAdjacent(eng.tile, targetPos(target, state))) startWork(target);
  }
}

function updateWork(dt) {
  if (!eng.work) return;
  const before = eng.work.t / eng.work.dur;
  eng.work.t += dt;
  if (eng.work.target.type === 'node') {
    // Match the two pickaxe downstrokes in render.js, not a continuous torch spray.
    const progress = eng.work.t / eng.work.dur;
    for (const strike of miningContacts(before,progress)) {
      const p=targetPos(eng.work.target,state);
      if(p)renderer.fx.miningImpact(p);
      sfx.work();
    }
  } else {
    workFx -= dt;
    if (workFx <= 0) {
      workFx = 0.09;
      const p = targetPos(eng.work.target, state);
      if(p)renderer.fx.burst(p,eng.work.target.type==='debris'?feedbackPalette.scrap:feedbackPalette.repair,2,eng.work.target.type==='debris'?'metal':'weld');
      sfx.work();
    }
  }
  if (eng.work.t >= eng.work.dur) resolve(eng.work.target);
}

// ---------- events → feedback ----------
const DOOR_MESSAGES = {
  workshop: 'The Workshop door grinds open to the north.',
  comms: 'Comms Deck pressure lock released, to the north of the solar gallery.',
  drones: 'The Drone Bay doors grind open, south of the reactor.',
};
function handleEvents(events,world=state.scene) {
  for (const e of events) {
    // Station automation continues while away, but its world-space art must
    // not be drawn at the same coordinates on the asteroid.
    if(world!==state.scene&&(e.at||e.from))continue;
    switch (e.type) {
      case 'gain':
        if(!e.at)break;
        renderer.fx.gain(e.at,e.res==='crystals'&&state.scene==='asteroid'?'haul':e.res,e.amount);
        if(e.mite){renderer.fx.accent(e.at,'hit',feedbackPalette.danger);break;}
        if(e.drone){sfx.drone();break;}
        e.res==='scrap'?sfx.gain():sfx.part();
        break;
      case 'restore':
        renderer.fx.repairComplete(e.at);
        sfx.restore();
        break;
      case 'power':
        renderer.fx.gain(e.at,'power',e.amount);
        sfx.power();
        break;
      case 'hopper':
        renderer.fx.accent(e.at,'hopper',feedbackPalette.scrap);
        break;
      case 'door':
        renderer.fx.ring(e.at, '#9fc4ff'); renderer.fx.accent(e.at,'restore','#9fc4ff'); sfx.door();
        if (DOOR_MESSAGES[e.id]) setTimeout(() => ui.toast(DOOR_MESSAGES[e.id], 'good'), 2600);
        break;
      case 'error': sfx.error(); break;
      case 'toast': setTimeout(() => ui.toast(e.message, e.error ? 'error' : 'good'), 300); break;
      case 'egg': renderer.fx.ring(e.at, '#c9a0ff'); renderer.fx.burst(e.at, '#d7b8ff', 30); renderer.fx.addShake(4); sfx.complete(); break;
      case 'scene': sfx.door(); renderer.fx.addShake(5); break;
      case 'zap': renderer.fx.zap(e.from, e.to); sfx.zap(); break;
      case 'courierReady': renderer.fx.ring(e.at, '#e9d8ff'); renderer.fx.burst(e.at, '#d7b8ff', 30); renderer.fx.addShake(5); sfx.power(); break;
      case 'feed': renderer.fx.burst(e.at, '#d7b8ff', 18); renderer.fx.ring(e.at, '#c9a0ff'); sfx.part(); break;
      case 'hatch':
        renderer.fx.burst(e.at, '#f2deff', 40); renderer.fx.ring(e.at, '#e9d8ff'); renderer.fx.addShake(6); sfx.complete();
        setTimeout(() => ui.showHatch(e.species || 'lumen'), 1800);
        break;
      case 'lumenPulse': renderer.fx.lumenPulse(); sfx.zap(); break;
      case 'ventHit': renderer.fx.burst(e.at, '#ffb35c', 24); renderer.fx.addShake(7); sfx.error(); ui.toast('Vent eruption! Scalding gas cost you 8 seconds of oxygen.', 'error'); break;
      case 'shieldUp': renderer.fx.burst(e.at, '#7fe8e0', 8); break;
      case 'bond': renderer.fx.ring(e.at, '#e9d8ff'); renderer.fx.burst(e.at, '#d7b8ff', 16); sfx.part(); break;
      case 'eggHit': renderer.fx.hitEgg(); renderer.fx.burst(e.at, '#ff6b88', 8); sfx.error(); break;
      case 'swarm': renderer.fx.ring(e.at, '#b080ff'); renderer.fx.addShake(6); sfx.alarm(); break;
      case 'drift': renderer.fx.ring(e.at, '#ffd58a'); renderer.fx.burst(e.at, '#ffd58a', 8); break;
      case 'droneGrab': renderer.fx.burst(e.at, feedbackPalette.scrap, 6,'metal'); renderer.fx.ring(e.at, '#8ce7d2'); sfx.drone(); break;
      case 'craftQueued': renderer.fx.burst(e.at, '#9ff7ff', 6); break;
      case 'complete':
        if (!state.completeSeen) {
          state.completeSeen = true;
          clearTimeout(completeTimer);
          completeTimer = setTimeout(() => { sfx.complete(); ui.showComplete(); }, 2400);
        }
        break;
      default: break;
    }
  }
}

// ---------- input ----------
canvas.addEventListener('pointerdown', e => {
  if (e.cancelable) e.preventDefault();
  if (opening || travel) return;
  unlock();
  canvas.focus({ preventScroll: true });
  const hit = renderer.pick(e.clientX, e.clientY, state);
  if (hit?.target) { select(hit.target); return; }
  if (hit?.tile) {
    if (selection) { selection = null; }
    if (passable(state, hit.tile.x, hit.tile.y)) { walkTo(hit.tile); sfx.tap(); }
  }
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => {
  if (opening) { if(e.key==='Escape'&&opening.phase!=='briefing'){e.preventDefault();openingBriefing();} return; }
  if (travel) { if (e.key === 'Escape') { e.preventDefault(); finishTravel(); } return; }
  if (ui.modalOpen()) return;
  // Native button activation must not also confirm the selected world target.
  if (e.target?.closest?.('button, .insp-scroll') && e.key !== 'Escape') return;
  const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] }[e.key];
  if (dir) {
    e.preventDefault();
    const from = anchorTile();
    const next = { x: from.x + dir[0], y: from.y + dir[1] };
    if (passable(state, next.x, next.y)) { selection = null; walkTo(next); }
  } else if ((e.key === 'Enter' || e.key === ' ') && selection) {
    e.preventDefault(); if (!busyWith(selection)) ui.confirmPrimary();
  } else if (e.key === 'Escape') { cancelAction(); selection = null; }
});

window.addEventListener('resize', () => renderer.resize(ui.insets()));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) persist();
  else if(opening){lastT=0;}
  else {
    const got = applyOffline(state);
    if (got?.hopper) ui.toast(`While you were away the recycler produced ${got.hopper} scrap.`, 'good');
    lastT = 0;
  }
});
window.addEventListener('pagehide', persist);

// ---------- loop ----------
function frame(t) {
  const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0;
  lastT = t;

  // Cinematics suspend the simulation so the player never loses oxygen,
  // swarm time, or control time while watching the arrival sequence.
  if (renderOpeningFrame(t,dt)) return;
  if (renderTravelFrame(t, dt)) return;
  updateWork(dt);
  if (renderTravelFrame(t, 0)) return;
  updateMovement(dt);
  const frameEvents=tick(state,dt);
  syncScene();
  handleEvents(frameEvents,'station');
  handleEvents(syncDoors(state),'station');
  if (renderTravelFrame(t, 0)) return;

  const room = state.scene === 'station' ? roomAt(eng.tile.x, eng.tile.y) : null;
  if (room && room !== lastRoom) {
    if (lastRoom !== null) {
      const r = ROOMS.find(rr => rr.id === room);
      ui.banner(r.name, roomLit(state, room) ? 'Systems powered' : 'No power');
    }
    lastRoom = room;
  }

  saveClock += dt;
  if (dirty && saveClock > 3) { persist(); saveClock = 0; }

  const beacon = objectiveTarget(state, eng.tile);
  lastBeacon = beacon;
  renderer.draw({ state, eng, t, dt, selection, beacon });
  ui.update(state, selection, selection && busyWith(selection) ? (eng.work ? 'Working…' : 'On the way…') : null);
  requestAnimationFrame(frame);
}

renderer.resize(ui.insets());
ui.update(state, selection);
if (needsIntro(state)) beginOpening();
else if(!state.introSeen){state.introSeen=true;persist();ui.toast(currentObjective(state).detail);}
else if (offline?.hopper || offline?.parts) {
  const bits = [];
  if (offline.hopper) bits.push(`${offline.hopper} scrap in the recycler`);
  if (offline.parts) bits.push(`${offline.parts} new part${offline.parts > 1 ? 's' : ''}`);
  ui.toast(`While you were away: ${bits.join(' and ')}.`, 'good');
} else ui.toast(currentObjective(state).detail);
requestAnimationFrame(frame);

// Debug hook for automated browser tests.
window.__hollowOrbit = { get state() { return state; }, eng, useTarget, walkTo, toClient: renderer.toClient, get beacon() { return lastBeacon; }, get selection() { return selection; }, get travelling() { return Boolean(travel); }, skipTravel: finishTravel, get openingPhase(){return opening?.phase??null;} };
