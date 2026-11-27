// Cosmetic locomotion only. World-space feet stay fixed during stance.
// Tile coordinates use the same axes as the game's map. No saved state here.
const STEP = .88, FIRST_STEP = .43, HALF_WIDTH = .135, LEAD = .42;
const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
const ease = x => {x=clamp(x);return x*x*(3-2*x);};
const mix = (a,b,k) => a+(b-a)*k;
const angleDelta = (a,b) => Math.atan2(Math.sin(b-a),Math.cos(b-a));
const direction = a => ({x:Math.cos(a),y:Math.sin(a)});
const sidePoint = (p,a,side,lead=0) => ({
  x:p.x+Math.cos(a)*lead-Math.sin(a)*side*HALF_WIDTH,
  y:p.y+Math.sin(a)*lead+Math.cos(a)*side*HALF_WIDTH,
  heading:a,lift:0,
});
function anticipate(root,path,distance,heading){
  let x=root.x,y=root.y,a=heading,left=Math.max(0,distance);
  for(const next of path){
    const dx=next.x-x,dy=next.y-y,n=Math.hypot(dx,dy);
    if(n<1e-7)continue;
    a=Math.atan2(dy,dx);
    if(n>=left)return {x:x+dx/n*left,y:y+dy/n*left,heading:a};
    x=next.x;y=next.y;left-=n;
  }
  return {x,y,heading:a};
}
function routeLength(root,path){
  let n=0,p=root;
  for(const q of path){n+=Math.hypot(q.x-p.x,q.y-p.y);p=q;}
  return n;
}
function footTarget(root,path,remaining,heading,side){
  const available=routeLength(root,path);
  // Contact a little ahead of the pelvis on a continuing walk, but never
  // plant past the final destination. Sample the actual route around corners.
  const lead=Math.min(LEAD,Math.max(0,available-remaining));
  const q=anticipate(root,path,remaining+lead,heading);
  return sidePoint(q,q.heading,side);
}
export function createWalkRig(root,heading=0){
  return {heading,root:{x:root.x,y:root.y},feet:[sidePoint(root,heading,-1),sidePoint(root,heading,1)],
    step:null,next:0,settle:null,walking:false,weight:0,phase:0,moveHeading:heading};
}
function beginStep(rig,length,available=Infinity){
  // Absorb a small final remainder into the preceding stride instead of
  // adding an unnatural tiny last step at the destination.
  if(available<=length+.18)length=Math.max(.000001,available);
  const i=rig.next;
  rig.next=1-i;
  rig.step={i,length,done:0,from:{...rig.feet[i]},to:null};
}
function placeSwing(rig,root,path,heading,dt){
  const s=rig.step,side=s.i===0?-1:1;
  const desired=footTarget(root,path,Math.max(0,s.length-s.done),heading,side);
  // A mid-step reroute can move the landing target, but cannot move the
  // planted foot. Track the new destination continuously instead of snapping.
  if(!s.to)s.to=desired;
  else {
    const k=s.done>=s.length?1:1-Math.exp(-dt*25);
    s.to={x:mix(s.to.x,desired.x,k),y:mix(s.to.y,desired.y,k),
      heading:s.to.heading+angleDelta(s.to.heading,desired.heading)*k,lift:0};
  }
  const u=clamp(s.done/s.length),q=ease(u);
  rig.feet[s.i]={x:mix(s.from.x,s.to.x,q),y:mix(s.from.y,s.to.y,q),
    heading:s.from.heading+angleDelta(s.from.heading,s.to.heading)*q,
    lift:Math.max(s.from.lift*(1-q),Math.pow(Math.sin(Math.PI*u),1.25)*5.4)};
  if(u===1)rig.feet[s.i].lift=0;
}
function settleFeet(rig,root,heading,dt){
  // Finish an interrupted swing, then bring the other boot under the hips.
  // A tiny pivot/settling step is preferable to feet sliding with body yaw.
  if(!rig.settle){
    const targets=[sidePoint(root,heading,-1),sidePoint(root,heading,1)];
    const errors=rig.feet.map((p,i)=>Math.hypot(p.x-targets[i].x,p.y-targets[i].y)+p.lift*.025+Math.abs(angleDelta(p.heading,targets[i].heading))*.055);
    const i=errors[0]>=errors[1]?0:1;
    if(errors[i]<.012){
      // Finish both poses exactly when already underfoot.
      rig.feet=targets;return;
    }
    rig.settle={i,from:{...rig.feet[i]},time:0,duration:clamp(.10+errors[i]*.12,.11,.22)};
  }
  const s=rig.settle,i=s.i,target=sidePoint(root,heading,i===0?-1:1);
  s.time+=dt;
  const u=clamp(s.time/s.duration),q=ease(u);
  rig.feet[i]={x:mix(s.from.x,target.x,q),y:mix(s.from.y,target.y,q),
    heading:s.from.heading+angleDelta(s.from.heading,target.heading)*q,
    lift:mix(s.from.lift,0,q)+Math.sin(Math.PI*u)*2.2};
  if(u===1){rig.feet[i]=target;rig.settle=null;}
}
/** Advance by actual distance moved, not frame count. Returns foot contacts. */
export function advanceWalk(rig,root,path,travelled,dt,heading){
  const moved=travelled>1e-7;
  rig.heading+=angleDelta(rig.heading,heading)*(1-Math.exp(-dt*(moved?22:18)));
  rig.heading=Math.atan2(Math.sin(rig.heading),Math.cos(rig.heading));
  let contacts=0;
  if(moved){
    rig.settle=null;
    const reverse=rig.walking&&Math.abs(angleDelta(rig.moveHeading,heading))>2.35;
    rig.moveHeading=heading;
    if(reverse&&rig.step){
      // Reversal during a swing: recover the airborne foot in a short pivot
      // stride. Its current position/lift is the start, never a teleport.
      const i=rig.step.i,length=Math.max(.000001,Math.min(FIRST_STEP,routeLength(root,path)+travelled));
      rig.step={i,length,done:0,from:{...rig.feet[i]},to:null};
    }
    if(!rig.walking){
      // Choose the trailing boot to swing first; half step out of idle.
      const f=direction(heading);
      const fore=rig.feet.map(p=>(p.x-rig.root.x)*f.x+(p.y-rig.root.y)*f.y);
      rig.next=fore[0]<=fore[1]?0:1;
      beginStep(rig,FIRST_STEP,routeLength(root,path)+travelled);rig.walking=true;
    }else if(!rig.step)beginStep(rig,reverse?FIRST_STEP:STEP,routeLength(root,path)+travelled);
    let budget=travelled;
    while(budget>1e-7){
      if(!rig.step)beginStep(rig,STEP,routeLength(root,path)+budget);
      const s=rig.step,d=Math.min(budget,s.length-s.done);
      s.done=Math.min(s.length,s.done+d);budget-=d;
      // When crossing a contact inside this frame, reconstruct the root at
      // that instant and put the remaining displacement back into its path.
      const base=budget>1e-7?{
        x:root.x-Math.cos(heading)*budget,y:root.y-Math.sin(heading)*budget
      }:root;
      const rest=budget>1e-7?[root,...path]:path;
      placeSwing(rig,base,rest,heading,dt);
      rig.phase=(s.i===0?0:Math.PI)+Math.PI*clamp(s.done/s.length);
      if(s.done>=s.length-1e-7){rig.feet[s.i].lift=0;rig.step=null;contacts++;}
    }
  }else{
    rig.step=null;rig.walking=false;
    if(dt>0)settleFeet(rig,root,rig.heading,dt);
  }
  rig.weight=mix(rig.weight,moved?1:0,1-Math.exp(-dt*(moved?15:20)));
  if(rig.weight<.005)rig.weight=0;
  rig.root={x:root.x,y:root.y};
  return contacts;
}
