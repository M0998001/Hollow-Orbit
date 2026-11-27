import test from 'node:test';
import assert from 'node:assert/strict';
import { newState } from '../src/state.js';
import { INTRO_BEATS, INTRO_DURATION, introMoment, createIntro, advanceIntro, needsIntro } from '../src/intro.js';

test('opening starts in title and does not advance until flight is selected',()=>{
  const intro=createIntro();
  advanceIntro(intro,10);
  assert.equal(intro.elapsed,0);assert.equal(intro.phase,'title');
});
test('cinematic follows the five story beats and ends at briefing',()=>{
  const intro=createIntro();intro.phase='playing';
  const observed=[];
  for(let i=0;i<Math.ceil(INTRO_DURATION/.05)+2;i++){
    const moment=advanceIntro(intro,.05);
    if(moment.changed)observed.push(moment.beat.id);
  }
  assert.deepEqual(observed,INTRO_BEATS.map(b=>b.id));
  assert.equal(intro.phase,'briefing');
  assert.equal(intro.elapsed,INTRO_DURATION);
  assert.equal(introMoment(INTRO_DURATION).done,true);
});
test('new games show opening; played and migrated games are preserved',()=>{
  const s=newState();assert.ok(needsIntro(s));
  s.introSeen=true;assert.equal(needsIntro(s),false);
  s.introSeen=false;s.machines.reactor=true;assert.equal(needsIntro(s),false);
  s.machines={};s.scrap=1;assert.equal(needsIntro(s),false);
  s.scrap=0;s.cleared=['d1'];assert.equal(needsIntro(s),false);
});
