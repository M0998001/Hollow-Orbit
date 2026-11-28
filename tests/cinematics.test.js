import test from 'node:test';
import assert from 'node:assert/strict';
import { cinematicStage, courierApproach, flightMoment } from '../src/render.js';
test('opening art leaves a separate caption region on wide screens',()=>{
  const tall=cinematicStage(390,844);assert.equal(tall.side,false);assert.ok(tall.height<844);
  const wide=cinematicStage(844,390);assert.equal(wide.side,true);assert.ok(wide.width<844*.6);
  assert.ok(wide.unit>0);
});
test('courier nose meets the port at contact for different scales and angles',()=>{
  for(const scale of [.4,.9,2])for(const angle of [.8,1.1,2]){
    const port={x:260,y:180},p=courierApproach(port.x,port.y,scale,angle,0);
    assert.ok(Math.abs(p.x+Math.sin(angle)*67*scale-port.x)<1e-8);
    assert.ok(Math.abs(p.y-Math.cos(angle)*67*scale-port.y)<1e-8);
    const far=courierApproach(port.x,port.y,scale,angle,50);
    assert.ok(Math.abs(Math.hypot(far.x-p.x,far.y-p.y)-50)<1e-8);
  }
});
test('travel phases cover the entire film with bounded fades',()=>{
  assert.equal(flightMoment(0).phase,'departure');
  assert.equal(flightMoment(.5).phase,'cruise');
  assert.equal(flightMoment(.9).phase,'arrival');
  for(let i=0;i<=100;i++){const f=flightMoment(i/100);assert.ok(f.local>=0&&f.local<=1.00000001);assert.ok(f.fade>=0&&f.fade<=1.00000001);}
  assert.equal(flightMoment(-1).p,0);assert.equal(flightMoment(2).p,1);
});
