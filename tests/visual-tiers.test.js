import test from 'node:test';
import assert from 'node:assert/strict';
import { machineVisualTier, reactorArtHeight, dockBerthLayout, recyclerArtHeight, fabricatorArtHeight, processingPhase, turretEmitterHeight, courierSensorTier, lumenArtScale } from '../src/render.js';
import { newState } from '../src/state.js';
import { maxDrones } from '../src/systems.js';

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
