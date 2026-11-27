// Opening cinematic timeline; presentation only, no game-state mutations.
export const INTRO_BEATS = [
  { id:'flight', duration:4.2, label:'01 / CRUISE', title:'Sector 07 · Uncharted orbit',
    speaker:'FLIGHT LOG', line:'Solo salvage run. One engineer, one small ship, and nothing but empty space ahead.' },
  { id:'failure', duration:4.4, label:'02 / SYSTEM FAILURE', title:'Propulsion offline',
    speaker:'FLIGHT COMPUTER', line:'Critical power failure. Main drive unresponsive. Emergency reserves failing.' },
  { id:'distress', duration:5.4, label:'03 / NO RESPONSE', title:'An abandoned station',
    speaker:'ENGINEER', line:'Mayday. Anyone receiving? I have lost propulsion. Attempting an emergency landing on your station.' },
  { id:'impact', duration:3.8, label:'04 / EMERGENCY LANDING', title:'Brace for impact',
    speaker:'FLIGHT COMPUTER', line:'Guidance lost. Collision imminent. Brace!' },
  { id:'aftermath', duration:5.2, label:'05 / STRANDED', title:'No crew. No way home.',
    speaker:'SUIT TELEMETRY', line:'Pressure holding. Personal craft beyond repair. Station main power offline. No crew detected.' },
];
export const INTRO_DURATION = INTRO_BEATS.reduce((n,b)=>n+b.duration,0);
export function introMoment(elapsed){
  let left=Math.max(0,Math.min(INTRO_DURATION,Number.isFinite(elapsed)?elapsed:0));
  for(let index=0;index<INTRO_BEATS.length;index++){
    const beat=INTRO_BEATS[index];
    if(left<beat.duration||index===INTRO_BEATS.length-1)
      return {beat,index,progress:Math.min(1,left/beat.duration),done:elapsed>=INTRO_DURATION};
    left-=beat.duration;
  }
}
export function createIntro(){return {phase:'title',elapsed:0,index:-1};}
export function advanceIntro(intro,dt){
  if(intro.phase!=='playing')return {changed:false,done:false};
  intro.elapsed=Math.min(INTRO_DURATION,intro.elapsed+Math.max(0,Number.isFinite(dt)?dt:0));
  const m=introMoment(intro.elapsed),changed=m.index!==intro.index;
  intro.index=m.index;
  if(m.done)intro.phase='briefing';
  return {...m,changed};
}
// A partially played legacy save must not be treated as a new game.
export function needsIntro(state){
  return !state.introSeen&&state.scene==='station'&&!state.cleared.length&&
    !Object.values(state.machines).some(Boolean)&&!Object.values(state.flags).some(Boolean)&&
    !state.scrap&&!state.parts&&!state.crystals;
}
