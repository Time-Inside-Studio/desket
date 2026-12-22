// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs'),UI=require('../../dist/runtime/platform/ui-contributions.cjs');
function repository(){let data={},revision=0;return {core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=next;revision++;}};}
const setting=(id,block,section,scope='role')=>({id,kind:'settings',scope,block,section,label:id});
function plugin(id,ui,create){return {id,name:id,version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['ui.contributions'],ui,create:create||(()=>({start(){},stop(){},dispose(){}}))};}
test('UI contributions carry owners, withdraw before asynchronous cleanup, and reject stale reenabled forms',async()=>{
  let finish;const source=plugin('test.ui',[setting('routine','routine','behavior')],()=>({start(){},stop(){return new Promise(r=>finish=r);},dispose(){}}));
  const host=new PluginHost({repository:repository(),plugins:[source]});await host.ready;
  const initial=host.ui();assert.equal(initial.items[0].owner,source.id);initial.items[0].block='scene';assert.equal(host.ui().items[0].block,'routine');
  const stopping=host.toggle(source.id,false,host.view().revision);await new Promise(r=>setImmediate(r));assert.deepEqual(host.ui().items,[]);
  assert.throws(()=>UI.guard(host.ui(),'role-save',{section:'behavior',patch:{autoSleep:true}}),/停用/);
  finish();await stopping;await host.toggle(source.id,true,host.view().revision);
  assert.throws(()=>UI.guard(host.ui(),'role-save',{uiRevision:initial.revision,section:'behavior',patch:{autoSleep:true}}),/入口已改变/);
  assert.doesNotThrow(()=>UI.guard(host.ui(),'role-save',{section:'behavior',patch:{autoSleep:true}}));
  const end=host.dispose();await new Promise(r=>setImmediate(r));finish();await end;
});
test('failed start and duplicate UI slots cannot leave visible contributions or revoke another owner',async()=>{
  const a=plugin('test.a',[setting('a','worldbook','content')]),b=plugin('test.b',[setting('b','worldbook','content')]);
  const host=new PluginHost({repository:repository(),plugins:[a,b]});await host.ready;assert.equal(host.view().items[1].status,'failed');assert.deepEqual(host.ui().items.map(i=>i.owner),['test.a']);await host.dispose();
  const broken=plugin('test.broken',[setting('valid','routine','behavior'),{id:'bad',kind:'navigation',scope:'role',page:'file:///x',label:'bad'}]);
  const other=new PluginHost({repository:repository(),plugins:[broken]});await other.ready;assert.deepEqual(other.ui().items,[]);assert.equal(other.instances.size,0);await other.dispose();
});
test('UI settings authorization preserves host sections and rejects revoked blocks and old direct IPC',()=>{
  const empty={revision:3,items:[]};
  for(const [command,input] of [['defaults',{patch:{voiceVolume:10}}],['role-save',{section:'desktop',patch:{}}],['role-save',{section:'character',patch:{appearance:{}}}],['role-save',{section:'content',patch:{content:{}}}],['role-save',{section:'content',patch:{automaticMemory:false}}],['worldbook-preview',{}],['open-content',{tab:'library'}]])assert.throws(()=>UI.guard(empty,command,input),/撤销|停用/);
  for(const input of [{section:'behavior',patch:{careMode:'light'}},{section:'character',patch:{character:{address:'a'}}}])assert.throws(()=>UI.guard(empty,'role-save',input),/停用/);
  const voice={revision:4,items:[setting('voice','voice','desktop')]};assert.deepEqual(UI.guard(voice,'role-save',{section:'desktop',patch:{voiceVolume:10}}),{desktopFields:['voiceSound','voiceVolume']});
  assert.deepEqual(UI.guard(voice,'role-save',{changes:{desktop:{voiceVolume:10}}}),{desktop:{desktopFields:['voiceSound','voiceVolume']}});
  assert.throws(()=>UI.guard(voice,'role-save',{changes:{desktop:{voiceVolume:10},behavior:{autoSleep:false}}}),/停用/);
});
test('unauthorized dynamic registration, invalid scopes and callback injection are rejected',async()=>{
  const bad={...plugin('test.bad',[]),capabilities:[],create:s=>({start(){s.registerUI(setting('routine','routine','behavior'));},stop(){},dispose(){}})};
  const host=new PluginHost({repository:repository(),plugins:[bad]});await host.ready;assert.deepEqual(host.ui().items,[]);assert.equal(host.view().items[0].status,'failed');await host.dispose();
  for(const value of [{id:'x',label:'x',kind:'settings',scope:'platform',block:'worldbook',section:'content'},{id:'x',label:'x',kind:'action',scope:'platform',command:'library'},{id:'x',label:'x',kind:'navigation',scope:'platform',page:'plugins'}])assert.throws(()=>UI.validate(value));
});

test('global API settings and probes are available with all business plugins stopped',()=>{const ui={revision:1,items:[]};for(const command of ['api-save','models-list','model-test','vision-test'])assert.doesNotThrow(()=>UI.guard(ui,command,{purpose:'chat'}));assert.throws(()=>UI.guard(ui,'role-save',{section:'models',patch:{models:{chat:{}}}}),/设置 → AI 聊天/);});
