import test from 'node:test';
import assert from 'node:assert/strict';
import { machineVisualTier, reactorArtHeight, dockBerthLayout, recyclerArtHeight, fabricatorArtHeight, processingPhase, turretEmitterHeight, courierSensorTier, lumenArtScale, atmosphereCondition, roomFixtureLayout, atmosphereLamp } from '../src/render.js';
import { newState } from '../src/state.js';
import { maxDrones } from '../src/systems.js';
import { ROOMS, COURIER_STAGES } from '../src/data.js';
import { tileAt, roomAt, WALL } from '../src/map.js';

test('machine art evolves at levels 3, 6 and 10',()=>{
  assert.deepEqual(Array.from({length:11},(_,n)=>machineVisualTier(n)),[0,0,0,1,1,1,2,2,2,2,3]);
  for(let i=1;i<4;i++)assert.ok(reactorArtHeight(i)>reactorArtHeight(i-1));
});
test('dock has one unique physical socket per purchased berth',()=>{
  const s=newState();
  for(let n=0;n<=3;n++){
    s.upgrades.berths=n;
    const sockets=dockBerthLayout(maxDrones(s));
    assert.equal(sockets.length,3+n);
    assert.equal(sockets.filter(x=>x.rear).length,n);
    assert.equal(new Set(sockets.map(x=>x.x+','+x.y)).size,3+n);
    assert.ok(sockets.every(x=>Math.abs(x.x)<=26&&x.y>=-36&&x.y<=0));
  }
});

test('processing machine heights grow without changing footprint',()=>{
  for(const height of [recyclerArtHeight,fabricatorArtHeight]){
    for(let i=1;i<4;i++)assert.ok(height(i)>height(i-1));
    assert.ok(height(3)<=64);
  }
});
test('processing animation is normalized to the actual production duration',()=>{
  assert.equal(processingPhase(0,3),0);
  assert.equal(processingPhase(1.5,3),.5);
  assert.equal(processingPhase(.5,1),.5);
  assert.equal(processingPhase(4,3),1);
  assert.equal(processingPhase(-1,3),0);
});

test('arc research and local turret upgrades independently change emitter height',()=>{
  for(let t=0;t<4;t++){
    assert.ok(turretEmitterHeight(t,true)>turretEmitterHeight(t,false));
    if(t>0)assert.ok(turretEmitterHeight(t,false)>turretEmitterHeight(t-1,false));
  }
});
test('courier survey sensor milestones and Lumen growth are cosmetic and bounded',()=>{
  assert.deepEqual([0,4,5,14,15,29,30,50].map(courierSensorTier),[0,0,1,1,2,2,3,3]);
  for(let i=1;i<4;i++)assert.ok(lumenArtScale(i)>lumenArtScale(i-1));
  assert.ok(lumenArtScale(3)<1.5);
});

test('room atmosphere fixtures mount on actual inner hull faces, never doors',()=>{
  const keys=new Set();
  for(const r of ROOMS){
    const fs=roomFixtureLayout(r);
    assert.equal(fs.length,2);
    for(const f of fs){
      assert.equal(tileAt(f.x,f.y),WALL);
      assert.equal(roomAt(f.x+(f.side===1?1:0),f.y+(f.side===0?1:0)),r.id);
      const key=f.x+','+f.y+','+f.side;
      assert.ok(!keys.has(key));keys.add(key);
    }
  }
});
test('room atmosphere follows real power, access and repair state',()=>{
  const s=newState();
  assert.equal(atmosphereCondition(s,'core').accessible,true);
  assert.equal(atmosphereCondition(s,'core').powered,false);
  assert.equal(atmosphereCondition(s,'core').repaired,false);
  s.machines.reactor=true;
  assert.equal(atmosphereCondition(s,'core').powered,true);
  assert.equal(atmosphereCondition(s,'core').repaired,true);
  assert.equal(atmosphereCondition(s,'solar').powered,false);
  s.doors.solar=true;
  assert.equal(atmosphereCondition(s,'solar').powered,true);
  assert.equal(atmosphereCondition(s,'solar').repaired,false);
  s.machines.solar=true;
  assert.equal(atmosphereCondition(s,'solar').repaired,true);
  assert.equal(atmosphereCondition(s,'port').repaired,false);
  s.courierStage=COURIER_STAGES.length;
  assert.equal(atmosphereCondition(s,'port').repaired,true);
});
test('service lights warm up gradually and reduced-motion lighting is steady',()=>{
  assert.equal(atmosphereLamp(1,0,0),1);
  assert.equal(atmosphereLamp(1,1,10000),1);
  assert.ok(atmosphereLamp(.1,0,0,true)>atmosphereLamp(.1,1,0,true));
  for(const slot of [0,1])for(const L of [0,.1,.5,1]){
    const v=atmosphereLamp(L,slot,0,true);
    assert.equal(v,atmosphereLamp(L,slot,123456,true));
    assert.ok(v>=0&&v<=1);
  }
});
