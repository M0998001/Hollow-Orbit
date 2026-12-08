import test from 'node:test';
import assert from 'node:assert/strict';
import { newState } from '../src/state.js';
import { describe, maxOxygen, nextCost, trackById } from '../src/systems.js';
import { resourceReadout, upgradeReadout, stationOverview } from '../src/ui.js';
import { COURIER_STAGES, ROOMS } from '../src/data.js';

test('flight console shows real power usage and expedition oxygen',()=>{
  const s=newState();assert.equal(resourceReadout(s).power,'0/0');assert.equal(resourceReadout(s).off,true);
  s.machines.reactor=true;s.machines.recycler=true;
  assert.equal(resourceReadout(s).power,'1/4');assert.equal(resourceReadout(s).fraction,.25);
  s.upgrades.oxygen=3;s.scene='asteroid';s.expedition={o2:15,maxO2:maxOxygen(s),haul:7,mined:[]};s.crystals=9;
  const r=resourceReadout(s);assert.equal(r.power,'15s');assert.equal(r.crystals,'9+7');assert.equal(r.low,true);assert.equal(r.fraction,15/maxOxygen(s));
});
test('upgrade cards use the same eligibility and cost as the rules',()=>{
  const s=newState();s.machines.reactor=true;s.upgrades.reactor=3;
  const u=describe(s,{type:'machine',id:'reactor'}).upgrades[0],r=upgradeReadout(s,u);
  assert.equal(r.level,3);assert.equal(r.enabled,u.enabled);
  assert.deepEqual(Object.fromEntries(r.costs.map(c=>[c.id,c.amount])),nextCost(s,trackById('reactor')));
  assert.ok(r.costs.every(c=>c.missing));
  s.scrap=1000;s.parts=1000;
  const a=upgradeReadout(s,describe(s,{type:'machine',id:'reactor'}).upgrades[0]);assert.ok(a.enabled);assert.ok(a.costs.every(c=>!c.missing));
  s.upgrades.reactor=10;const m=upgradeReadout(s,describe(s,{type:'machine',id:'reactor'}).upgrades[0]);assert.equal(m.maxed,true);assert.equal(m.costs.length,0);
});
test('station telemetry differentiates power, access, repairs and away location',()=>{
  const s=newState();let o=stationOverview(s);
  assert.equal(o.rooms.length,ROOMS.length);assert.equal(o.rooms.filter(r=>r.here).length,1);assert.equal(o.rooms.filter(r=>r.powered).length,0);
  assert.equal(o.rooms.find(r=>r.id==='solar').accessible,false);
  s.machines.reactor=true;s.doors.solar=true;s.courierStage=COURIER_STAGES.length;s.upgrades.reactor=3;
  o=stationOverview(s);assert.equal(o.rank,3);assert.equal(o.repaired,2);assert.equal(o.rooms.find(r=>r.id==='solar').powered,true);
  s.scene='asteroid';assert.equal(stationOverview(s).rooms.filter(r=>r.here).length,0);assert.equal(stationOverview(s).away,true);
});
