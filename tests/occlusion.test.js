import test from 'node:test';
import assert from 'node:assert/strict';
import { WALL_H, DOOR_H, hullOccludes, easeHullAlpha } from '../src/render.js';

test('bulkheads and doors have full height',()=>{
  assert.ok(WALL_H>=50);assert.ok(DOOR_H>WALL_H);
});
test('only foreground overlapping silhouettes fade, including exterior walls',()=>{
  const p={x:8,y:8};
  assert.equal(hullOccludes(9,8,p,WALL_H),true);
  assert.equal(hullOccludes(8,9,p,WALL_H),true);
  assert.equal(hullOccludes(7,8,p,WALL_H),false);
  assert.equal(hullOccludes(8,7,p,WALL_H),false);
  assert.equal(hullOccludes(11,8,p,WALL_H),false);
  assert.equal(hullOccludes(13,13,p,WALL_H),false);
  assert.equal(hullOccludes(9,9,p,WALL_H),true);
  assert.equal(hullOccludes(9,8,p,DOOR_H+4,true),true);
});
test('transparency approaches its targets smoothly and initializes correctly',()=>{
  assert.equal(easeHullAlpha(undefined,false,0),1);
  assert.equal(easeHullAlpha(undefined,true,0),.12);
  let a=1;
  for(let i=0;i<30;i++){
    const next=easeHullAlpha(a,true,1/60);assert.ok(next<=a&&next>=.12);a=next;
  }
  assert.ok(a<.15);
  for(let i=0;i<60;i++){
    const next=easeHullAlpha(a,false,1/60);assert.ok(next>=a&&next<=1);a=next;
  }
  assert.equal(a,1);
});
