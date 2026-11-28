import test from 'node:test';
import assert from 'node:assert/strict';
import { miningContacts, MINING_CONTACTS, FX_LIMITS, feedbackPalette } from '../src/render.js';
test('mining contacts fire once per stroke across arbitrary frame steps',()=>{
  for(const step of [.01,.05,.13,.4,1]){
    const seen=[];let p=0;
    while(p<1){const next=Math.min(1,p+step);seen.push(...miningContacts(p,next));p=next;}
    assert.deepEqual(seen,[...MINING_CONTACTS]);
  }
  assert.deepEqual(miningContacts(.335,.334),[]);
  assert.deepEqual(miningContacts(.335,.4),[]);
});
test('feedback palette and visual queue budgets stay bounded',()=>{
  assert.equal(new Set(Object.values(feedbackPalette)).size,5);
  assert.ok(FX_LIMITS.particles<=250);
  assert.ok(FX_LIMITS.floaters<=32);
  assert.ok(FX_LIMITS.zaps<=40);
  assert.ok(FX_LIMITS.accents<=32);
});
