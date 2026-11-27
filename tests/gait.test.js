import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalkRig, advanceWalk } from '../src/gait.js';

function simulate(route,dt=1/60,reroute=null) {
  let root={x:0,y:0},heading=0,frames=0,contacts=0,maxReach=0,maxLift=0;
  const rig=createWalkRig(root);
  let path=route.map(p=>({...p}));
  while(path.length&&frames<3000) {
    let budget=dt*3.2;
    while(path.length&&budget>1e-8){
      const q=path[0],dx=q.x-root.x,dy=q.y-root.y,d=Math.hypot(dx,dy);
      if(d<1e-8){path.shift();continue;}
      const n=Math.min(budget,d);
      heading=Math.atan2(dy,dx);
      const before=rig.feet.map(f=>({...f})),swing=rig.step?.i;
      root={x:root.x+Math.cos(heading)*n,y:root.y+Math.sin(heading)*n};
      if(d<=n+1e-8){root={...q};path.shift();}
      budget-=n;
      const landed=advanceWalk(rig,root,path,n,n/3.2,heading);
      contacts+=landed;
      if(swing!==undefined&&!landed){
        const stance=1-swing;
        assert.ok(Math.hypot(rig.feet[stance].x-before[stance].x,rig.feet[stance].y-before[stance].y)<1e-7,'planted boot slid');
      }
      for(const foot of rig.feet){
        assert.ok([foot.x,foot.y,foot.heading,foot.lift].every(Number.isFinite),'invalid foot pose');
        maxReach=Math.max(maxReach,Math.hypot(foot.x-root.x,foot.y-root.y));
        maxLift=Math.max(maxLift,foot.lift);
      }
    }
    frames++;
    if(reroute&&frames===reroute.frame)path=reroute.path.map(p=>({...p}));
  }
  assert.ok(frames<3000,'walk did not finish');
  for(let i=0;i<Math.ceil(.85/dt);i++)advanceWalk(rig,root,[],0,dt,heading);
  assert.equal(rig.weight,0);
  for(const f of rig.feet){
    assert.ok(Math.abs(Math.hypot(f.x-root.x,f.y-root.y)-.135)<.001,'boot did not settle');
    assert.equal(f.lift,0);
  }
  return {root,contacts,maxReach,maxLift};
}

test('four walking directions retain planted feet and complete full strides',()=>{
  for(const end of [{x:6,y:0},{x:-6,y:0},{x:0,y:6},{x:0,y:-6}]){
    const r=simulate([end]);
    assert.deepEqual(r.root,end);
    assert.ok(r.contacts>=7&&r.contacts<=9);
    assert.ok(r.maxReach<.65);
    assert.ok(r.maxLift>5);
  }
});

test('footstep count is distance-based at 30, 60 and 120 fps',()=>{
  const counts=[1/30,1/60,1/120].map(dt=>simulate([{x:6,y:0}],dt).contacts);
  assert.deepEqual(counts,[counts[0],counts[0],counts[0]]);
});

test('corners and mid-walk rerouting preserve stance and settle at destination',()=>{
  const end={x:-1,y:-1};
  const r=simulate([{x:2,y:0},{x:2,y:2},{x:-1,y:2},end]);
  assert.deepEqual(r.root,end);assert.ok(r.maxReach<.8);
  const rerouted=simulate([{x:6,y:0}],1/60,{frame:12,path:[{x:1,y:0},{x:1,y:-2},{x:0,y:-2}]});
  assert.deepEqual(rerouted.root,{x:0,y:-2});assert.ok(rerouted.maxReach<.8);
});

test('short walks and immediate reversals recover the swing foot',()=>{
  assert.deepEqual(simulate([{x:.18,y:0}]).root,{x:.18,y:0});
  const r=simulate([{x:1,y:0},{x:0,y:0}]);
  assert.deepEqual(r.root,{x:0,y:0});assert.ok(r.maxReach<.95);
});

test('idle pose remains still after settling and turning in place',()=>{
  const root={x:3,y:4},rig=createWalkRig(root,0);
  for(let i=0;i<100;i++)advanceWalk(rig,root,[],0,1/60,-Math.PI/2);
  const feet=rig.feet.map(f=>({...f}));
  for(let i=0;i<60;i++)advanceWalk(rig,root,[],0,1/60,-Math.PI/2);
  assert.ok(Math.abs(rig.heading+Math.PI/2)<1e-6);
  for(let i=0;i<2;i++){
    assert.ok(Math.hypot(feet[i].x-rig.feet[i].x,feet[i].y-rig.feet[i].y)<1e-7);
    assert.equal(rig.feet[i].lift,0);
  }
});
