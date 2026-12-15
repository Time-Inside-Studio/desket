// @ts-nocheck — The tests use controlled role state and application receipts.
const test=require('node:test'),assert=require('node:assert/strict');
const {createWardrobeDraft}=require('../dist/runtime/wardrobe-draft.cjs');
const turn=()=>new Promise(resolve=>setImmediate(resolve));

test('one draft shares clothing and expression while preview pose stays separate',async()=>{
  let settings={outfit:'work',pose:'standing',expression:'auto',behaviorMode:'free',walking:true};const applied=[];
  const wardrobe=createWardrobeDraft({current:()=>settings,blocked:()=>'',apply:async patch=>{applied.push(patch);settings={...settings,...patch};return {ok:true};}});
  wardrobe.open('outfit');wardrobe.edit({outfit:'casual'});wardrobe.open('expression');wardrobe.edit({expression:'smile'});wardrobe.pose('sitting');
  assert.equal(wardrobe.candidate().pose,'sitting');assert.equal(settings.outfit,'work');
  wardrobe.confirm();await turn();assert.deepEqual(applied,[{outfit:'casual',expression:'smile'}]);assert.equal(settings.behaviorMode,'free');assert.equal(settings.walking,true);
});

test('a confirmed busy outfit is frozen, replaceable and applied once after readiness',async()=>{
  let busy=true;const applied=[];
  const wardrobe=createWardrobeDraft({current:()=>({pose:'standing'}),blocked:()=>busy?'busy':'',apply:async patch=>{applied.push(patch);return {ok:true};}});
  wardrobe.open();wardrobe.edit({outfit:'a'});wardrobe.confirm();wardrobe.edit({outfit:'b'});
  assert.equal(wardrobe.view().pending.patch.outfit,'a');assert.equal(wardrobe.confirm().status,'replace-required');
  wardrobe.pose('sitting',true);wardrobe.confirm({replace:true});busy=false;
  await Promise.all([wardrobe.check(),wardrobe.check()]);assert.deepEqual(applied,[{outfit:'b',pose:'sitting',behaviorMode:'fixed'}]);assert.equal(wardrobe.view().pending,null);
});

test('cancellation and role disposal discard waiting work without affecting other roles',async()=>{
  let busy=true;const applied=[],make=()=>createWardrobeDraft({current:()=>({pose:'standing'}),blocked:()=>busy?'busy':'',apply:async patch=>{applied.push(patch);return {ok:true};}});
  const first=make(),second=make();first.open();second.open();first.edit({outfit:'a'});second.edit({outfit:'b'});first.confirm();second.confirm();first.cancelPending();second.close();busy=false;
  await Promise.all([first.check(),second.check()]);assert.deepEqual(applied,[{outfit:'b'}]);first.dispose();second.dispose();
});

test('a rejected application waits for review instead of retrying on every tick',async()=>{
  let calls=0;const wardrobe=createWardrobeDraft({current:()=>({pose:'standing'}),blocked:()=>'',apply:async()=>{calls++;return {error:'resource changed'};}});
  wardrobe.open();wardrobe.edit({outfit:'a'});wardrobe.confirm();await turn();await wardrobe.check();
  assert.equal(calls,1);assert.equal(wardrobe.view().pending.status,'needs-review');assert.equal(wardrobe.view().pending.error,'resource changed');
});
