// DOM heads-up display. Reads state, never changes game rules.
import { ROOMS, DOORS, MACHINES, COURIER_STAGES, EGG_SHIELD } from './data.js';
import { roomAt, isDoorOpen } from './map.js';
import { currentObjective, objectiveProgress, powerCap, powerUsed, describe, stationRank,
  level, trackById, nextCost, trackBlocked, roomAccessible, roomLit, isRestored,
  hopperCap, maxDrones, maxOxygen } from './systems.js';
import { SPECIES } from './data.js';

const $ = id => document.getElementById(id);
const wideLayout = () => window.innerWidth>=700 || (window.innerWidth>=560 && window.innerWidth>window.innerHeight && window.innerHeight<=500);
const clamp = n => Math.max(0,Math.min(1,n));
const roomNames={core:'Core',cargo:'Cargo',workshop:'Workshop',solar:'Solar',comms:'Comms',drones:'Drones',hangar:'Launch',port:'Access'};
const resourceNames={scrap:'Scrap',parts:'Parts',crystals:'Crystals'};
export function resourceReadout(s){
  const cap=powerCap(s),used=powerUsed(s),ex=s.scene==='asteroid'?s.expedition:null;
  return {away:!!ex, power:ex?`${Math.max(0,Math.ceil(ex.o2))}s`:`${used}/${cap}`,
    fraction:ex?clamp(ex.o2/(ex.maxO2||maxOxygen(s))):cap?clamp(used/cap):0,
    low:!!ex&&ex.o2<20,off:!ex&&cap===0,
    crystals:ex&&ex.haul?`${s.crystals}+${ex.haul}`:String(s.crystals),
    showCrystals:!!(s.crystals||ex||s.machines.shuttle)};
}
export function upgradeReadout(s,u){
  const track=trackById(u.id);
  if(!track)return null;
  const lvl=level(s,u.id),blocked=trackBlocked(s,track),maxed=lvl>=track.max;
  return {name:track.name,level:lvl,max:track.max,maxed,desc:track.desc,blocked,
    costs:blocked?[]:Object.entries(nextCost(s,track)).map(([id,amount])=>({id,amount,missing:(s[id]||0)<amount})),
    recommended:u.recommended,enabled:u.enabled};
}
export function stationOverview(s){
  const here=s.scene==='station'?roomAt(s.player.x,s.player.y):null;
  const rooms=ROOMS.map(r=>({id:r.id,name:r.name,here:here===r.id,powered:roomLit(s,r.id),accessible:roomAccessible(s,r.id)}));
  const systems=MACHINES.filter(m=>m.kind!=='pad'&&m.kind!=='locker');
  const repaired=systems.filter(m=>m.id==='courier'?s.courierStage>=COURIER_STAGES.length:isRestored(s,m.id)).length;
  const readings=[['Power used',`${powerUsed(s)}/${powerCap(s)}`],['Scrap',String(s.scrap)],['Parts',String(s.parts)]];
  if(s.machines.shuttle||s.crystals||s.scene==='asteroid')readings.push(['Crystals',String(s.crystals)]);
  if(isRestored(s,'recycler'))readings.push(['Recycler hopper',`${s.hopper}/${hopperCap(s)}`]);
  if(isRestored(s,'fabricator'))readings.push(['Fabricator',s.craft.queue?`${s.craft.queue} queued`:'Idle']);
  if(isRestored(s,'dock'))readings.push(['Drone fleet',`${s.droneCount}/${maxDrones(s)}`]);
  if(s.flags.mites)readings.push(['Swarms repelled',String(s.swarmsCleared)],['Cradle shield',`${s.eggShield}/${EGG_SHIELD}`]);
  if(s.flags.hatched)readings.push(['Lumen bond',`Level ${level(s,'lumen')}`]);
  if(s.courierStage>=COURIER_STAGES.length)readings.push(['Charted sector',String(level(s,'sector')+1)]);
  return {rank:stationRank(s),repaired,total:systems.length,rooms,doors:DOORS.map(d=>({id:d.id,open:isDoorOpen(s,d)})),
    readings,away:s.scene==='asteroid'};
}
const make=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};

export function createUI(handlers) {
  const el=Object.fromEntries(['scrap','parts','power','crystals','chipCrystals','powerIcon','powerLabel','powerMeter',
    'chipScrap','chipParts','chipPower','objective','objStep','objTitle','objDetail','objProgress','objToggle','objBody','objMeter',
    'banner','bannerName','bannerSub','toast','bottom','topbar','topStack','location',
    'inspClose','inspector','inspKind','inspTitle','inspDesc','inspMeta','inspAction','inspScroll','upgradeSection','upgradeCount','inspUpgrades',
    'menu','soundBtn','restartBtn','intro','complete','hatch','overview','overviewBtn','overviewClose','overviewReturn','overviewStats','stationMap','overviewSystems','overviewNote'].map(id=>[id,$(id)]));
  let last={},toastTimer=0,bannerTimer=0,collapseTimer=0,lastObjective=null,restartArmed=0,lastUpg='',lastSelection='',latest=null,lastOverview='',lastScene=null;
  let layoutPending=false;
  function requestLayout(){
    if(layoutPending)return;layoutPending=true;
    requestAnimationFrame(()=>{layoutPending=false;handlers.onLayout();});
  }
  if(typeof ResizeObserver!=='undefined'){
    const observer=new ResizeObserver(requestLayout);observer.observe(el.topStack);observer.observe(el.inspector);
  }
  function set(node,key,value){
    if(last[key]===value)return false;last[key]=value;node.textContent=value;return true;
  }
  function pop(chip){chip.classList.remove('pop');void chip.offsetWidth;chip.classList.add('pop');setTimeout(()=>chip.classList.remove('pop'),180);}
  function collapse(value){
    el.objective.classList.toggle('collapsed',value);el.objBody.hidden=value;el.objToggle.setAttribute('aria-expanded',String(!value));requestLayout();
  }
  el.objToggle.addEventListener('click',()=>{clearTimeout(collapseTimer);collapse(!el.objBody.hidden);});
  el.inspAction.addEventListener('click',()=>handlers.onAction());
  el.inspClose.addEventListener('click',()=>handlers.onDeselect());
  $('menuBtn').addEventListener('click',()=>{el.menu.hidden=false;disarmRestart();});
  $('menuClose').addEventListener('click',()=>{el.menu.hidden=true;});
  el.menu.addEventListener('click',e=>{if(e.target===el.menu)el.menu.hidden=true;});
  el.soundBtn.addEventListener('click',()=>handlers.onToggleSound());
  $('howBtn').addEventListener('click',()=>{el.menu.hidden=true;el.intro.hidden=false;});
  $('replayIntroBtn').addEventListener('click',()=>{el.menu.hidden=true;handlers.onReplayIntro();});
  el.restartBtn.addEventListener('click',()=>{
    if(Date.now()-restartArmed<4000){el.menu.hidden=true;disarmRestart();handlers.onRestart();return;}
    restartArmed=Date.now();el.restartBtn.classList.add('confirm');el.restartBtn.textContent='Tap again to erase progress';
  });
  $('introStart').addEventListener('click',()=>{el.intro.hidden=true;handlers.onIntroClosed();});
  $('completeClose').addEventListener('click',()=>{el.complete.hidden=true;});
  $('hatchClose').addEventListener('click',()=>{el.hatch.hidden=true;});
  function disarmRestart(){restartArmed=0;el.restartBtn.classList.remove('confirm');el.restartBtn.textContent='Restart station';}

  // Schematic uses the real rectangles and door coordinates, not an invented map.
  const roomNodes=new Map(),doorNodes=new Map();
  for(const r of ROOMS){
    const node=make('div','map-room'),name=make('b','',roomNames[r.id]||r.id),status=make('small','','');
    node.style.gridColumn=`${r.x} / span ${r.w}`;node.style.gridRow=`${r.y} / span ${r.h}`;
    node.append(name,status);el.stationMap.append(node);roomNodes.set(r.id,{node,status});
  }
  for(const d of DOORS){
    const node=make('div','map-door');node.style.gridColumn=String(d.x);node.style.gridRow=String(d.y);
    el.stationMap.append(node);doorNodes.set(d.id,node);
  }
  function renderOverview(s){
    const model=stationOverview(s),key=JSON.stringify(model);
    if(key===lastOverview)return;lastOverview=key;
    el.overviewStats.replaceChildren(...[['Rank',model.rank],['Systems repaired',`${model.repaired}/${model.total}`],['Powered rooms',`${model.rooms.filter(r=>r.powered).length}/${model.rooms.length}`]].map(([label,value])=>{
      const n=make('div','stat');n.append(make('span','',label),make('b','',String(value)));return n;
    }));
    for(const r of model.rooms){
      const {node,status}=roomNodes.get(r.id);const condition=r.powered?'Powered':r.accessible?'No power':'Sealed';
      node.className='map-room '+(r.powered?'powered':r.accessible?'unpowered':'sealed')+(r.here?' here':'');
      status.textContent=condition;node.setAttribute('aria-label',r.name+', '+condition+(r.here?', current room':''));
    }
    for(const d of model.doors){const n=doorNodes.get(d.id);n.classList.toggle('open',d.open);n.setAttribute('aria-label',d.id+' door '+(d.open?'open':'closed'));}
    el.overviewSystems.replaceChildren(...model.readings.map(([k,v])=>{const n=make('div','system-row');n.append(make('span','',k),make('b','',v));return n;}));
    el.overviewNote.textContent=model.away?'Live readout. Expedition oxygen continues to run while this panel is open.':'Live readout only. Production and defenses continue while you inspect the station.';
  }
  function closeOverview(focus=true){
    if(el.overview.hidden)return;
    el.overview.hidden=true;if(focus)el.overviewBtn.focus({preventScroll:true});
  }
  el.overviewBtn.addEventListener('click',()=>{
    if(!latest)return;renderOverview(latest);el.overview.hidden=false;el.overviewClose.focus({preventScroll:true});
  });
  el.overviewClose.addEventListener('click',()=>closeOverview());
  el.overviewReturn.addEventListener('click',()=>closeOverview());
  el.overview.addEventListener('click',e=>{if(e.target===el.overview)closeOverview();});
  document.addEventListener('keydown',e=>{
    if(el.overview.hidden)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeOverview();}
    else if(e.key==='Tab'){
      const target=e.shiftKey?el.overviewClose:el.overviewReturn;
      if(document.activeElement===target){e.preventDefault();(e.shiftKey?el.overviewReturn:el.overviewClose).focus();}
    }
  });

  el.inspUpgrades.addEventListener('click',e=>{const b=e.target.closest('button[data-up]');if(b&&!b.disabled)handlers.onUpgrade(b.dataset.up);});
  function renderUpgrades(state,list,busy,selectedKey){
    const cards=(list||[]).map(u=>({id:u.id,...upgradeReadout(state,u)})).filter(u=>u.name);
    const key=JSON.stringify(cards)+busy+selectedKey;
    if(key===lastUpg)return;lastUpg=key;
    const focused=document.activeElement?.dataset?.up;
    el.upgradeSection.hidden=!cards.length;
    el.upgradeCount.textContent=String(cards.length)+' TRACK'+(cards.length===1?'':'S');
    const oldScroll=el.inspScroll.scrollTop;
    const buttons=cards.map(u=>{
      const b=make('button','upg'+(u.recommended?' rec':''));b.type='button';b.dataset.up=u.id;b.disabled=busy||!u.enabled;
      const header=make('span','upg-line');header.append(make('b','',u.name),make('span','upg-level',`LV ${u.level}/${u.max}`));
      const meter=make('span','upg-track'),fill=make('span');meter.setAttribute('aria-hidden','true');fill.style.width=(u.level/u.max*100)+'%';meter.append(fill);
      b.append(header,meter,make('small','',u.desc));
      if(u.costs.length){
        const costs=make('span','upg-costs');
        for(const c of u.costs)costs.append(make('span','upg-cost'+(c.missing?' missing':''),`${c.amount} ${resourceNames[c.id]||c.id}${c.missing?' · short':''}`));
        b.append(costs);
      }
      const status=u.maxed?'Maximum level':u.blocked|| (busy?'Action in progress':u.enabled?`Upgrade to level ${u.level+1} ›`:'Insufficient resources');
      b.append(make('span','upg-status',(u.recommended?'◆ Suggested · ':'')+status));
      return b;
    });
    el.inspUpgrades.replaceChildren(...buttons);
    el.inspScroll.scrollTop=oldScroll;
    const again=buttons.find(b=>b.dataset.up===focused&&!b.disabled);if(again)again.focus({preventScroll:true});
    requestLayout();
  }

  function update(state,selection,busyLabel=null){
    latest=state;
    if(lastScene!==null&&lastScene!==state.scene)closeOverview(false);
    lastScene=state.scene;
    if(last.scrapN!==undefined&&state.scrap>last.scrapN)pop(el.chipScrap);
    if(last.partsN!==undefined&&state.parts>last.partsN)pop(el.chipParts);
    last.scrapN=state.scrap;last.partsN=state.parts;
    set(el.scrap,'scrap',String(state.scrap));set(el.parts,'parts',String(state.parts));
    const res=resourceReadout(state);
    set(el.powerIcon,'pi',res.away?'O₂':'⚡︎');set(el.powerLabel,'pl',res.away?'Oxygen':'Power');
    set(el.power,'power',res.power);el.chipPower.classList.toggle('o2',res.away);
    el.chipPower.title=res.away?'Oxygen remaining / tank capacity':'Power in use / capacity';
    el.chipPower.classList.toggle('low',res.low);el.chipPower.classList.toggle('off',res.off);
    const pct=Math.round(res.fraction*100)+'%';if(last.pct!==pct){last.pct=pct;el.powerMeter.style.width=pct;}
    el.chipCrystals.hidden=!res.showCrystals;set(el.crystals,'crystals',res.crystals);
    const here=state.scene==='asteroid'?'KX-7 · SECTOR '+(level(state,'sector')+1):(ROOMS.find(r=>r.id===roomAt(state.player.x,state.player.y))?.name||'Station passage');
    set(el.location,'loc',here.toUpperCase()+' · RANK '+stationRank(state));
    const obj=currentObjective(state),progress=objectiveProgress(state);
    set(el.objStep,'objStep',obj.id==='goals'?`RANK ${stationRank(state)}`:`${obj.index+1} / ${obj.total}`);
    set(el.objTitle,'objTitle',obj.title);set(el.objDetail,'objDetail',obj.detail);
    set(el.objProgress,'objProgress',progress);el.objMeter.hidden=obj.id==='goals';
    if(!el.objMeter.hidden&&(last.meterIndex!==obj.index||last.meterTotal!==obj.total)){el.objMeter.max=Math.max(1,obj.total);el.objMeter.value=obj.index;last.meterIndex=obj.index;last.meterTotal=obj.total;}
    if(lastObjective!==obj.id){
      const first=lastObjective===null;lastObjective=obj.id;
      collapse(wideLayout()&&window.innerHeight<500);
      if(!first){el.objective.classList.add('flash');setTimeout(()=>el.objective.classList.remove('flash'),1200);}
      clearTimeout(collapseTimer);
      if(!wideLayout())collapseTimer=setTimeout(()=>collapse(true),9000);
    }
    const d=selection?describe(state,selection):null,wasHidden=el.inspector.hidden;
    const key=d?selection.type+':'+selection.id:'';
    el.inspector.hidden=!d;
    if(d){
      if(key!==lastSelection){
        el.inspScroll.scrollTop=0;
        if(!wideLayout()){clearTimeout(collapseTimer);collapse(true);}
      }
      set(el.inspKind,'ik',d.kind);set(el.inspTitle,'it',d.title);set(el.inspDesc,'id',d.desc);set(el.inspMeta,'im',d.meta||'');
      el.inspAction.hidden=!d.action&&!busyLabel;
      if(busyLabel)set(el.inspAction,'ia',busyLabel);else if(d.action)set(el.inspAction,'ia',d.action);
      el.inspAction.disabled=!!busyLabel||d.enabled===false;
      el.inspClose.setAttribute('aria-label',busyLabel?'Cancel':'Close');
      renderUpgrades(state,d.upgrades,!!busyLabel,key);
    }
    lastSelection=key;if(wasHidden!==el.inspector.hidden)requestLayout();
    if(!el.overview.hidden)renderOverview(state);
  }
  function toast(message,kind=''){
    if(!message)return;el.toast.textContent=message;el.toast.className=`toast show ${kind}`;clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>{el.toast.className='toast';},Math.min(9000,4500+message.length*45));
  }
  function banner(name,sub){el.bannerName.textContent=name;el.bannerSub.textContent=sub||'';el.banner.classList.add('show');clearTimeout(bannerTimer);bannerTimer=setTimeout(()=>el.banner.classList.remove('show'),1800);}
  function insets(){
    const narrow=!wideLayout();
    const top=narrow?el.topStack.getBoundingClientRect().bottom:el.topbar.getBoundingClientRect().bottom;
    const bottom=el.inspector.hidden?32:window.innerHeight-el.inspector.getBoundingClientRect().top;
    return {top,bottom:narrow?bottom:32};
  }
  return {update,toast,banner,insets,
    confirmPrimary(){if(!el.inspector.hidden&&!el.inspAction.hidden&&!el.inspAction.disabled){el.inspAction.click();return true;}return false;},
    setSound(on){el.soundBtn.textContent=`Sound: ${on?'on':'off'}`;},
    showIntro(){closeOverview(false);el.intro.hidden=false;},
    showComplete(){closeOverview(false);el.complete.hidden=false;},
    showHatch(species='lumen'){
      closeOverview(false);
      if(species!=='lumen'){
        const sp=SPECIES.find(x=>x.id===species);
        const looks={tide:'long, drifting tendrils the colour of shallow water',cinder:'jagged little fins that shed sparks like embers',shade:'a broad, dusky body that seems to drink the light'}[species]||'glassy fins';
        el.hatch.querySelector('h2').textContent=sp.name;
        const ps=el.hatch.querySelectorAll('p');
        if(ps[0])ps[0].textContent=`The shell splits along its glowing seams. ${sp.name} unfolds with ${looks}, and settles at your shoulder.`;
        if(ps[1])ps[1].textContent='Only one companion can keep up with you at a time. The others rest in the nest, and you can swap any time.';
        if(ps[2])ps[2].textContent=sp.ability;
      }
      el.hatch.hidden=false;
    },
    modalOpen(){return !el.intro.hidden||!el.menu.hidden||!el.complete.hidden||!el.hatch.hidden||!el.overview.hidden;},
    resetCache(){last={};lastObjective=null;lastUpg='';lastSelection='';lastOverview='';lastScene=null;closeOverview(false);}
  };
}
