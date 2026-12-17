// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs'),Care=require('../../dist/runtime/plugins/care.cjs');
const {createCareRuntime}=require('../../dist/runtime/plugins/care-runtime.cjs'),{createCareHandle}=require('../../dist/runtime/platform/care-service.cjs');
const State=require('../../dist/runtime/state.cjs'),UI=require('../../dist/runtime/platform/ui-contributions.cjs');
const {pack,canon}=require('../fixtures/companion.cts');
const HOUR=3600000,now=new Date(2026,10,9,12).getTime();
function repo(){let data={},revision=0;return {core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=next;revision++;}};}
function context(care,id='care.a'){
  const daily=require('../../dist/runtime/daily-factory.cjs').createDaily({behavior:pack.read('behavior'),canon});
  const dialogue={action:(_state,key)=>({text:key}),context:(_state,key,base)=>({...base,text:key}),part:(_state,part)=>({text:part,part,scene:'home',outfit:'default'})};
  return State.createStateContext({characterId:id,adapter:pack.manifest.runtime.adapter,appearance:pack.read('appearance'),persona:pack.read('persona'),appearanceRules:pack.read('appearanceRules'),services:{canon,dialogue,daily},care});
}
const baseline=context();
test('care owns settings and per-role services, withdraws on stop, and invalidates old forms',async()=>{
  const repository=repo(),host=new PluginHost({repository,plugins:[Care]});await host.ready;
  const before=host.ui(),service=host.get('character.care','care'),a=service.create(),b=service.create();
  assert.notEqual(a.owner,b.owner);assert.equal(before.items.length,2);
  UI.guard(before,'role-save',{section:'behavior',patch:{careMode:'standard'}});
  await host.toggle(Care.id,false,host.view().revision);assert.equal(a.enabled,false);assert.equal(b.enabled,false);
  assert.throws(()=>UI.guard(host.ui(),'role-save',{section:'behavior',patch:{careMode:'light'}}),/停用/);
  assert.throws(()=>UI.guard(host.ui(),'role-save',{section:'character',patch:{character:{relationship:'changed'}}}),/停用/);
  assert.doesNotThrow(()=>UI.guard(host.ui(),'role-save',{section:'character',patch:{persona:{notes:'keep'},story:{}}}));
  await host.toggle(Care.id,true,host.view().revision);assert.ok(repository.core().data.careResumedAt>0);
  assert.notEqual(host.get('character.care','care'),service);
  assert.throws(()=>a.apply(baseline.defaults(now),'feed',now),/停止/);
  assert.throws(()=>UI.guard(host.ui(),'role-save',{uiRevision:before.revision,section:'behavior',patch:{careMode:'light'}}),/改变/);
  await host.dispose();
});
test('cold enabled loading honors persisted resume boundary but retains normal offline progression',()=>{
  const provider=createCareRuntime(),handle=createCareHandle(()=>provider,{epoch:()=>now-HOUR,clock:()=>now}),S=context(handle);
  const s=S.defaults(now-50*HOUR);s.settings.autoSleep=false;s.settings.careMode='standard';
  S.advance(s,now,true);assert.equal(s.hunger,73);assert.equal(s.energy,82.8);
  const snapshot=handle.status(s,{bath:3600000});assert.equal(snapshot.cooldowns.feed,0);
  S.interact(s,'feed',now);assert.equal(handle.status(s).cooldowns.feed,60000);
  handle.dispose();S.dispose();provider.close();
});
test('disabled loading freezes low values and resumes from the new epoch without charging paused time',()=>{
  let provider=null,time=now,epoch=0;
  const handle=createCareHandle(()=>provider,{clock:()=>time,epoch:()=>epoch}),S=context(handle),s=S.defaults(now-HOUR*50);
  s.hunger=5;s.energy=3;s.cleanliness=2;s.settings.autoSleep=false;
  S.advance(s,now,true);assert.deepEqual([s.hunger,s.energy,s.cleanliness],[5,3,2]);
  s.interactions.feed=now-1000;
  assert.equal(S.partInteract(s,'abdomen',now).touchOverride,undefined);
  assert.equal(S.interact(s,'feed',now).carePaused,true);assert.equal(s.hunger,5);
  s.hunger=50;time=now+24*HOUR;epoch=time;provider=createCareRuntime();handle.refresh();
  S.advance(s,time,true);assert.deepEqual([s.hunger,s.energy,s.cleanliness],[50,3,2]);
  const firstOwner=handle.owner;time+=HOUR;S.advance(s,time);assert.equal(s.hunger,48.5);
  provider.close();provider=null;handle.refresh();assert.equal(handle.owner,null);
  provider=createCareRuntime();handle.refresh();assert.notEqual(handle.owner,firstOwner);
  handle.dispose();S.dispose();provider.close();
});
test('enabled state preserves original hourly rates, action rewards and independent cooldowns',()=>{
  const provider=createCareRuntime(),handle=createCareHandle(()=>provider,{clock:()=>now}),S=context(handle),s=S.defaults(now);
  s.settings.autoSleep=false;s.settings.careMode='standard';
  S.advance(s,now+HOUR);assert.equal(s.hunger,73);assert.equal(s.energy,82.8);assert.equal(s.cleanliness,83);
  S.interact(s,'feed',now+HOUR);assert.equal(s.hunger,93);S.interact(s,'feed',now+HOUR+1000);assert.equal(s.hunger,93-3/3600);
  const clean=s.cleanliness;assert.equal(S.interact(s,'bath',now+HOUR+1000).applied,true);assert.equal(s.cleanliness,Math.min(100,clean+35));
  const after=s.cleanliness;assert.equal(S.interact(s,'bath',now+HOUR+1000).applied,false);assert.equal(s.cleanliness,after);
  handle.dispose();S.dispose();provider.close();
});
test('stop settlement remains owned and retryable when persistence fails, without a second reward or advance',()=>{
  const provider=createCareRuntime();let time=now+HOUR,saves=0,fail=true;
  const s=baseline.defaults(now);s.settings.autoSleep=false;
  const a=provider.create({state:()=>s,sleeping:()=>false,clock:()=>time,save(){saves++;if(fail)throw Error('disk unavailable');}});
  assert.throws(()=>provider.close(),/disk unavailable/);assert.equal(provider.view().sessions,1);assert.equal(s.hunger,74.5);
  time+=HOUR;fail=false;provider.close();assert.equal(saves,2);assert.equal(s.hunger,74.5);assert.equal(a.enabled,false);assert.equal(provider.view().sessions,0);
});
test('separate role handles and aborted leases cannot mutate another role or resurrect a stopped owner',()=>{
  const provider=createCareRuntime(),abort=new AbortController();
  const a=createCareHandle(()=>provider,{signal:abort.signal,clock:()=>now}),b=createCareHandle(()=>provider,{clock:()=>now});
  const A=context(a,'care.a'),B=context(b,'care.b'),sa=A.defaults(now),sb=B.defaults(now);
  const owner=a.owner;A.interact(sa,'play',now);assert.equal(sa.energy,78);assert.equal(sb.energy,84);assert.notEqual(owner,b.owner);
  abort.abort();assert.equal(a.enabled,false);A.interact(sa,'feed',now);assert.equal(sa.hunger,73);B.interact(sb,'feed',now);assert.equal(sb.hunger,96);
  a.dispose();b.dispose();A.dispose();B.dispose();provider.close();
});
