import test from 'node:test';
import assert from 'node:assert/strict';
import { sectorArt, mineralArtScale } from '../src/render.js';
import { AST, astTileAt, FLOOR, findPath, passable } from '../src/map.js';
import { newState } from '../src/state.js';

test('geological bands follow courier survey milestones',()=>{
  assert.deepEqual([0,4,5,14,15,29,30,50].map(n=>sectorArt(n).name),['Dust shelf','Dust shelf','Basalt rifts','Basalt rifts','Violet geodes','Violet geodes','Luminous fractures','Luminous fractures']);
  const bands=[0,5,15,30].map(sectorArt);
  assert.equal(new Set(bands.map(g=>g.low)).size,4);
  for(let i=1;i<4;i++)assert.ok(bands[i].cliff>bands[i-1].cliff);
});
test('sector artwork does not add obstacles or move mineable nodes',()=>{
  const s=newState();s.scene='asteroid';s.expedition={o2:75,haul:0,mined:[]};
  const baseline=AST.nodes.map(n=>({id:n.id,x:n.x,y:n.y}));
  for(const sector of [0,5,15,30,50]){
    s.upgrades.sector=sector;
    for(const n of AST.nodes){
      assert.equal(astTileAt(n.x,n.y),FLOOR);
      assert.equal(passable(s,n.x,n.y),false);
      const scale=mineralArtScale(sector,n.x,n.y);
      assert.ok(scale>=.78&&scale<=.89);
      assert.equal(scale,mineralArtScale(sector,n.x,n.y));
    }
    assert.deepEqual(AST.nodes.map(n=>({id:n.id,x:n.x,y:n.y})),baseline);
    s.expedition.mined=AST.nodes.map(n=>n.id);
    assert.ok(AST.nodes.every(n=>passable(s,n.x,n.y)));
    assert.ok(AST.nodes.every(n=>findPath(s,AST.spawn,n)));
    s.expedition.mined=[];
  }
});
