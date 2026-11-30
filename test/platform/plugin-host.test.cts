// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
function repository(){let data={plugins:{}},revision=0;return {core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=next;return ++revision;}};}
test('worldbook plugin actually registers, stops and restores its prompt contribution',async()=>{
  const repo=repository(),host=new PluginHost({repository:repo}),book={entries:[{title:'test'}]};
  await host.ready;assert.deepEqual(host.context('core.worldbook',book),book);const first=host.view();assert.equal(first.items[0].status,'running');
  await host.toggle('core.worldbook',false,first.revision);assert.equal(host.context('core.worldbook',book),null);assert.equal(host.contributions.size,0);
  const reopened=new PluginHost({repository:repo});await reopened.ready;assert.equal(reopened.view().items[0].status,'disabled');await reopened.toggle('core.worldbook',true,reopened.view().revision);assert.deepEqual(reopened.context('core.worldbook',book),book);await reopened.dispose();assert.equal(reopened.contributions.size,0);assert.equal(reopened.instances.size,0);
});
test('failed plugin startup withdraws contributions and leaves core usable without retry storms',async()=>{
  let attempts=0;const plugin={id:'test.failure',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['prompt.context'],create:services=>({start(){attempts++;services.registerContext('test.failure',v=>v);throw Error('test');},stop(){},dispose(){}})};
  const host=new PluginHost({repository:repository(),plugins:[plugin]});await host.ready;assert.equal(host.view().items[0].status,'failed');assert.equal(host.view().items[0].status,'failed');assert.equal(attempts,1);assert.equal(host.contributions.size,0);assert.equal(host.instances.size,0);
});
test('stale toggles and undeclared contributions cannot change active plugin state',async()=>{
  const host=new PluginHost({repository:repository()});await host.ready;await assert.rejects(host.toggle('core.worldbook',false,-1),/改变/);assert.equal(host.view().items[0].status,'running');
});

function definition(id,options={}){return {id,name:id,version:'1.0.0',apiVersion:1,scope:'platform',capabilities:[],create:()=>({start(){},stop(){},dispose(){}}),...options};}
const dependency=id=>({[id]:{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'}});
test('dependencies start before consumers, enable together and block unsafe dependency removal',async()=>{
  const sequence=[],repo=repository();repo.writeCore({plugins:{'test.base':false,'test.consumer':false}},0);
  const base=definition('test.base',{create:()=>({async start(){await Promise.resolve();sequence.push('base');},stop(){sequence.push('stop-base');},dispose(){}})});
  const consumer=definition('test.consumer',{dependencies:dependency(base.id),create:()=>({start(){sequence.push('consumer');},stop(){sequence.push('stop-consumer');},dispose(){}})});
  const host=new PluginHost({repository:repo,plugins:[consumer,base]});await host.ready;assert.equal(host.instances.size,0);
  await host.toggle(consumer.id,true,host.view().revision);assert.deepEqual(sequence,['base','consumer']);assert.equal(repo.core().data.plugins[base.id],true);
  await assert.rejects(host.toggle(base.id,false,host.view().revision),/先停用/);assert.equal(host.instances.size,2);
  await host.dispose();assert.deepEqual(sequence,['base','consumer','stop-consumer','stop-base']);
});
test('missing, cyclic and incompatible dependencies fail locally without executing plugin code',async()=>{
  for(const plugins of [
    [definition('test.a',{dependencies:dependency('test.missing')})],
    [definition('test.a',{dependencies:dependency('test.b')}),definition('test.b',{dependencies:dependency('test.a')})],
    [definition('test.a',{dependencies:dependency('test.b')}),definition('test.b',{version:'2.0.0'})]
  ]){
    const host=new PluginHost({repository:repository(),plugins});await host.ready;assert.equal(host.view().items.find(i=>i.id==='test.a').status,'failed');assert.equal(host.instances.has('test.a'),false);await host.dispose();
  }
});
test('failed writes restore the previous contributions and do not persist activation',async()=>{
  const repo=repository(),host=new PluginHost({repository:repo});await host.ready;repo.writeCore=()=>{throw Error('disk unavailable');};
  await assert.rejects(host.toggle('core.worldbook',false,host.view().revision),/disk/);assert.deepEqual(host.context('core.worldbook',{entries:[]}),{entries:[]});assert.equal(host.view().items[0].enabled,true);await host.dispose();
});
test('stop failure withdraws contributions, retains resources and permits explicit retry',async()=>{
  let fail=true,disposed=0;
  const plugin=definition('test.cleanup',{capabilities:['prompt.context'],create:s=>({start(){s.registerContext('test.cleanup',v=>v);},async stop(){if(fail)throw Error('cleanup');},dispose(){disposed++;}})});
  const host=new PluginHost({repository:repository(),plugins:[plugin]});await host.ready;
  await assert.rejects(host.toggle(plugin.id,false,host.view().revision));assert.equal(host.view().items[0].status,'stop-failed');assert.equal(host.context(plugin.id,{}),null);assert.equal(disposed,0);assert.equal(host.view().items[0].enabled,true);
  fail=false;await host.toggle(plugin.id,false,host.view().revision);assert.equal(host.instances.size,0);assert.equal(disposed,1);
});
test('late startup cannot contribute after timeout, and pending cleanup is not duplicated',async()=>{
  let complete,stopCount=0,lateRejected=false;
  const plugin=definition('test.late',{capabilities:['prompt.context'],create:s=>({async start(){await new Promise(resolve=>complete=resolve);try{s.registerContext('test.late',v=>v);}catch{lateRejected=true;}},stop(){stopCount++;},dispose(){}})});
  const host=new PluginHost({repository:repository(),plugins:[plugin],timeoutMs:15});await host.ready;assert.equal(host.contributions.size,0);assert.equal(host.view().items[0].status,'stop-failed');
  complete();await new Promise(resolve=>setImmediate(resolve));assert.equal(lateRejected,true);
  await host.toggle(plugin.id,false,host.view().revision);assert.equal(stopCount,1);assert.equal(host.instances.size,0);
});
test('undeclared contributions are rejected and failure cannot remove another owners contribution',async()=>{
  const bad=definition('test.bad',{create:s=>({start(){s.registerContext('test.bad',v=>v);},stop(){},dispose(){}})});
  const host=new PluginHost({repository:repository(),plugins:[require('../../dist/runtime/plugins/worldbook.cjs'),bad]});await host.ready;assert.equal(host.view().items[1].status,'failed');assert.deepEqual(host.context('core.worldbook',{ok:true}),{ok:true});await host.dispose();
});
test('malformed async constructors are observed and cannot leak late contributions',async()=>{
  const plugin=definition('test.constructor',{capabilities:['prompt.context'],async create(s){await Promise.resolve();s.registerContext('test.constructor',v=>v);return {start(){},stop(){},dispose(){}};}});
  const host=new PluginHost({repository:repository(),plugins:[plugin]});await host.ready;assert.equal(host.contributions.size,0);assert.notEqual(host.view().items[0].status,'running');
  await host.toggle(plugin.id,false,host.view().revision);assert.equal(host.instances.size,0);
});
test('runtime use prevents unloading until a successful save and release',async()=>{
  let writable=true,fail=true;
  const plugin=definition('test.desktop',{capabilities:['character.runtime'],create:s=>({start(){s.registerRuntime(()=>({ready:Promise.resolve({phase:'ready',writable:true}),view:()=>({phase:writable?'ready':'stopped',writable}),stop:async()=>{if(fail)return {phase:'save-failed',writable:true};writable=false;return {phase:'stopped',closed:true,writable:false};}}));},stop(){},dispose(){}})});
  const host=new PluginHost({repository:repository(),plugins:[plugin]});await host.ready;const runtime=host.launch({});await runtime.ready;
  await assert.rejects(host.toggle(plugin.id,false,host.view().revision),/运行中的角色/);
  await runtime.stop();await assert.rejects(host.toggle(plugin.id,false,host.view().revision),/运行中的角色/);
  fail=false;await runtime.stop();await host.toggle(plugin.id,false,host.view().revision);assert.equal(host.instances.size,0);assert.throws(()=>host.launch({}),/启用/);
});
