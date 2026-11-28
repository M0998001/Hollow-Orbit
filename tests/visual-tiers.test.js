import test from 'node:test';
import assert from 'node:assert/strict';
import { machineVisualTier, reactorArtHeight, dockBerthLayout } from '../src/render.js';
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
