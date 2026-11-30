// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const States=require('../dist/runtime/substate-catalog.cjs'),P=require('../dist/runtime/resource-presets.cjs');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),{CharacterSession}=require('../dist/runtime/character-state.cjs');
function session(outfit='work',pose='standing',surface='desktop'){return new CharacterSession({...S.defaults().settings,outfit,pose,adultMode:true,shoes:false},'home',pose,surface);}
function run(s,action){const plan=s.prepareTurn('turn-'+s.revision,null,{...s.versions},P,s.epoch,action);if(plan)for(const event of plan.events){assert.ok(s.validateEvent(event,P));assert.ok(s.commit(event.id,event.revision));}return plan;}
function name(s){return States.current(P,s.settings)?.name;}

test('every built-in, original and workshop default is accounted for and resolves complete assets',()=>{
  const rows=States.report(P),count=Object.values(P.substates).reduce((n,items)=>n+items.length,0);
  assert.equal(count,412);assert.equal(rows.filter(r=>r.id!=='original'&&r.id!=='default').length,count);
  assert.equal(new Set(rows.map(r=>r.scope+':'+r.id)).size,rows.length);
  for(const r of rows){assert.equal(r.available,true,r.scope+' '+r.name+' '+r.reason);assert.equal(r.filesPresent,true,r.scope+' '+r.name);assert.ok(r.category);}
});

test('all 412 presets can be explicitly prepared, committed and preserved on an ordinary turn',()=>{
  for(const [scope,items]of Object.entries(P.substates))for(const item of items){
    const [pose,outfit]=scope.split(':'),s=session(outfit,pose);
    const event=s.prepare('explicit',{signal:'neutral',basis:'action',substate:item.id},{...s.versions},P);
    assert.ok(event,scope+' '+item.name);assert.equal(event.substate.id,item.id);
    assert.ok(s.validateEvent(event,P));assert.ok(s.commit(event.id,event.revision));
    assert.equal(C.activeSubstate(P,s.settings),item.id);
    const held=s.prepare('hold',{signal:'neutral',basis:'present'},{...s.versions},P);
    assert.ok(held,scope+' '+item.name+' hold');assert.equal(C.activeSubstate(P,held.settings),item.id);
  }
});

test('every complete menu name is selectable from the actual action field, including parenthesized names',()=>{
  for(const row of States.report(P)){
    const [pose,outfit]=row.scope.split(':'),s=session(outfit,pose),plan=run(s,'切换到'+row.name);
    assert.ok(plan,row.scope+' '+row.name);assert.equal(C.activeSubstate(P,s.settings),row.id,row.scope+' '+row.name);
  }
});

for(const surface of ['desktop','scene'])test(surface+': exact zipper actions are independent of body reactions and close reversibly',()=>{
  const s=session('work','standing',surface);
  assert.ok(run(s,'拉下他的裤链'));assert.equal(name(s),'张开（正常）');assert.equal(s.body.arousal,'normal');
  assert.ok(run(s,'拉上示例角色的裤链'));assert.equal(name(s),'全装（原版）');
  assert.ok(run(s,'切换成勃起'));assert.equal(s.body.arousal,'aroused');
  assert.ok(run(s,'拉下他的裤链'));assert.equal(name(s),'张开（勃起）');
  assert.ok(run(s,'拉上他的裤链'));assert.equal(s.body.arousal,'aroused');assert.equal(States.current(P,s.settings).traits.opening,'closed');
  assert.ok(run(s,'切换成正常状态'));assert.equal(s.body.arousal,'normal');assert.equal(States.current(P,s.settings).traits.opening,'closed');
});

for(const surface of ['desktop','scene'])for(const pose of ['standing','sitting'])test(surface+' '+pose+': short zipper actions work without an explicit actor',()=>{
  const s=session('work',pose,surface);
  assert.ok(run(s,'拉下裤链'));assert.equal(name(s),'张开（正常）');assert.equal(s.body.arousal,'normal');
  assert.ok(run(s,'拉上裤链'));assert.equal(States.current(P,s.settings).traits.opening,'closed');
});

test('multiple real actions form a validated chain and do not mutate before playback',()=>{
  const s=session(),plan=s.prepareTurn('chain',null,{...s.versions},P,s.epoch,'拉下他的裤链；拉上他的裤链');
  assert.equal(plan.events.length,2);assert.equal(s.revision,0);assert.equal(States.current(P,s.settings).traits.opening,'closed');
  assert.ok(s.validatePlan(plan.events,P));assert.equal(plan.events[1].revision,1);
  for(const e of plan.events){assert.ok(s.validateEvent(e,P));assert.ok(s.commit(e.id,e.revision));assert.equal(s.commit(e.id,e.revision),false);}
  assert.equal(States.current(P,s.settings).traits.opening,'closed');
});

test('the actual zipper action survives a later request to close it',()=>{
  for(const suffix of ['，并让他拉上裤链','并让他拉上裤链']){
    const s=session(),plan=run(s,'（偷偷拉开示例角色的裤链'+suffix+'）');
    assert.ok(plan,suffix);assert.equal(plan.events.length,1);assert.equal(name(s),'张开（正常）');
    assert.equal(s.body.arousal,'normal','opening alone does not imply a body reaction');
  }
  const rows=States.available(P,session().settings);
  for(const text of ['让他拉下裤链','叫示例角色拉开裤链','让对方切换到张开（正常）','让他把裤链拉下'])assert.deepEqual(States.actions(text,rows),[],text);
});

for(const surface of ['desktop','scene'])for(const pose of ['standing','sitting'])test(surface+' '+pose+': explicit causal body changes combine with opening and preserve it on later turns',()=>{
  for(const text of ['（偷偷拉开示例角色的裤链，并让他勃起）','拉下裤链并让他勃起','使示例角色勃起，并拉开裤链']){
    const s=session('work',pose,surface),plan=run(s,text);
    assert.ok(plan,text);assert.equal(plan.events.length,1);assert.equal(name(s),'张开（勃起）');assert.equal(s.body.arousal,'aroused');
    assert.ok(run(s,'让他恢复常态'));assert.equal(name(s),'张开（正常）');
    assert.ok(run(s,'让他勃起'));assert.equal(name(s),'张开（勃起）');
    assert.ok(run(s,'拉上裤链'));assert.equal(States.current(P,s.settings).traits.opening,'closed');assert.equal(s.body.arousal,'aroused');
  }
  const s=session('work',pose,surface);assert.ok(run(s,'拉下裤链'));assert.equal(name(s),'张开（正常）');
});

test('body causes keep sequential boundaries and ignore wishes, questions and noncurrent statements',()=>{
  const s=session(),plan=run(s,'拉下裤链，然后让他勃起');assert.equal(plan.events.length,2);
  assert.equal(plan.events[0].body.arousal,'normal');assert.equal(plan.events[1].substate.name,'张开（勃起）');
  const rows=States.available(P,session().settings);
  for(const text of ['想让他勃起','试图让他勃起','让他勃起吗','不要让他勃起','假如让他勃起','明天让他勃起','“让他勃起”','让示例角色B勃起'])assert.deepEqual(States.actions(text,rows),[],text);
});

test('noncurrent actions, requests, other actors and other zippers do not execute locally',()=>{
  const rows=States.available(P,session().settings);
  for(const action of ['不要拉下他的裤链','没有拉下他的裤链','假如拉下他的裤链','昨天拉下他的裤链','明天拉下他的裤链','准备拉下他的裤链','“拉下他的裤链”','拉下我的裤链','拉开他的背包拉链','让示例角色拉上裤链','可以拉下裤链吗','拉下示例角色B的裤链'])assert.deepEqual(States.actions(action,rows),[],action);
});

test('all names, raw material names and custom names resolve exactly without leaking guessed semantics',()=>{
  const edits=structuredClone(P),s=session(),item=edits.substates['standing:work'].find(x=>x.name==='张开（正常）');
  item.name='My custom open state';const row=States.named(States.available(edits,s.settings),item.name);assert.equal(row.id,item.id);
  assert.equal(States.actions('切换到My custom open state',States.available(edits,s.settings))[0].substate,item.id);
  edits.substates['standing:work']=edits.substates['standing:work'].filter(x=>x.id!==item.id);
  assert.equal(States.named(States.available(edits,s.settings),item.id),null);
  const r=States.list(P,session('zenra').settings);
  assert.equal(r.find(x=>x.name==='材质 · 射精_勃起').traits.phase,'emission');
  assert.equal(r.find(x=>x.name==='材质 · 忍耐').traits.phase,'restraint');
  const work=States.list(P,s.settings);assert.equal(work.find(x=>x.name==='材质 · 长裤_渗湿').traits.surface,'dry');assert.equal(work.find(x=>x.name==='材质 · 长裤_渗湿').traits.stain,'fluid');
});

test('locks, missing combinations and disabled permissions hold without silent substitutions',()=>{
  const s=session();s.manual({pause:true},P);assert.equal(run(s,'拉下他的裤链'),null);
  const back=session('work','back-standing');assert.equal(run(back,'拉下他的裤链'),null);
  const restricted=session();restricted.settings.adultMode=false;assert.equal(run(restricted,'拉下他的裤链'),null);
  const edited=structuredClone(P),row=States.available(edited,session().settings).find(r=>r.name==='张开（正常）');
  edited.entries[C.editKey('work','standing',row.id)].states[0].layers[0].x=19;
  assert.equal(States.validate(row,edited,session().settings),false);
  delete edited.entries[C.editKey('work','standing',row.id)];
  assert.equal(States.list(edited,session().settings).find(r=>r.id===row.id).available,false,'missing named projects cannot inherit the normal default');
});

test('audited aroused menu recipes contain aroused source material, including shirtless and restored legacy entries',()=>{
  for(const row of States.report(P).filter(r=>r.name==='勃起'||r.name==='张开（勃起）'||r.name.startsWith('脱上衣 · 勃起'))){
    assert.equal(row.traits.arousal,'aroused',row.scope+' '+row.name);
    if(row.name==='张开（勃起）')assert.equal(row.traits.opening,'open',row.scope);
  }
});

test('an outfit lock preserves clothes while allowing compatible body substates',()=>{
  const s=session();s.manual({outfit:'work'},P);s.manual({lock:'outfit'},P);assert.ok(s.locks.outfit);assert.ok(run(s,'拉下他的裤链'));assert.equal(name(s),'张开（正常）');
  assert.equal(run(s,'切换到脱上衣 · 勃起'),null);
});

test('new sessions inherit the selected recipe body and preserve all catalog states on a neutral turn',()=>{
  for(const row of States.report(P)){
    const [pose,outfit]=row.scope.split(':'),settings={...session(outfit,pose).settings,shoes:row.traits.shoes,outfitSubstates:{[outfit]:{[pose]:row.id}}};
    const s=new CharacterSession(settings,'home',pose);
    assert.deepEqual(s.body,{arousal:row.traits.arousal,surface:row.traits.surface},row.scope+' '+row.name);
    const held=s.prepare('hold',{signal:'neutral',basis:'present'},{...s.versions},P);
    assert.ok(held,row.scope+' '+row.name);assert.equal(C.activeSubstate(P,held.settings),row.id,row.scope+' '+row.name);
  }
});

for(const surface of ['desktop','scene'])for(const pose of ['standing','sitting'])test(surface+' '+pose+': compound events retain repeated dimensions and body resets preserve opening',()=>{
  const s=session('work',pose,surface),plan=run(s,'拉下裤链，并让他勃起，拉上裤链');
  assert.equal(plan.events.length,2);assert.equal(plan.events[0].substate.name,'张开（勃起）');
  assert.equal(plan.events[1].substate.traits.opening,'closed');assert.equal(s.body.arousal,'aroused');
  assert.ok(run(s,'拉下裤链'));
  for(const text of ['使示例角色恢复常态','令他恢复到正常','让对方软下来']){
    assert.ok(run(s,'让他勃起'));
    const restored=run(s,text);assert.equal(restored.events.length,1,text);assert.equal(name(s),'张开（正常）',text);
  }
  const row=States.available(P,s.settings).find(r=>r.name==='张开（勃起）');
  const entered=new CharacterSession({...s.settings,outfitSubstates:{work:{[pose]:row.id}}},'home',pose,surface);
  assert.ok(run(entered,'拉上裤链'));assert.equal(entered.body.arousal,'aroused');
  assert.equal(States.current(P,entered.settings).traits.opening,'closed');
});

test('explicit selection supports paired quotes and custom names without interpreting the label as another action',()=>{
  const rows=States.available(P,session().settings),row=rows.find(r=>r.name==='张开（正常）');
  for(const [open,close] of [['“','”'],['「','」'],['『','』'],['"','"']]){
    const plan=run(session(),'切换到'+open+row.name+close);assert.equal(plan.events.length,1);assert.equal(plan.events[0].substate.id,row.id);
  }
  const renamed=rows.map(r=>r.id===row.id?{...r,name:'准备提问'}:r);
  assert.equal(States.actions('切换到准备提问',renamed)[0].substate,row.id);
  assert.equal(States.actions('准备提问',renamed)[0].substate,row.id);
  for(const text of ['不要切换到张开（正常）','他说“切换到张开（正常）”','切换到“张开（正常）','切换到张开（正常）？'])assert.deepEqual(States.actions(text,rows),[],text);
});

test('questions and quoted multi-sentence actions stay inert while a later completed action still runs',()=>{
  const rows=States.available(P,session().settings);
  for(const text of ['拉下裤链？','拉下裤链?','他说“先休息；拉下裤链；回去”','“先休息。拉下裤链。回去”','「先休息！拉下裤链！回去」'])assert.deepEqual(States.actions(text,rows),[],text);
  const actions=States.actions('拉下裤链？拉上裤链。',rows);assert.equal(actions.length,1);assert.equal(actions[0].opening,'closed');
  const quoted=States.actions('他说“先休息；拉下裤链；回去”；拉上裤链',rows);assert.equal(quoted.length,1);assert.equal(quoted[0].opening,'closed');
});
