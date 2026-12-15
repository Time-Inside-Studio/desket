const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

function loadPlugin(file,modules):any{
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/plugins',file+'.cjs'),'utf8');
  const context={module:{exports:{}},require:name=>{
    if(!Object.hasOwn(modules,name))throw Error('Unexpected module: '+name);
    return modules[name]();
  }};
  vm.runInNewContext(source,context);
  return context.module.exports;
}

test('relationship graph initializes on first use and stale capabilities remain closed',async()=>{
  let loads=0,closed=0,graph,profiles;
  const plugin=loadPlugin('relationship-graph',{
    './relationship-graph-runtime.cjs':()=>{
      loads++;
      return {createGraphService:()=>({open:target=>({target}),read:command=>command,write:value=>value,close:()=>{closed++;}})};
    },
  })();
  const instance=plugin.create({dependency:()=>({library:{},content:{}}),signal:new AbortController().signal,
    registerGraph:value=>{graph=value;return ()=>{};},registerGraphProfiles:value=>{profiles=value;return ()=>{};}});
  instance.start();
  assert.equal(loads,0);
  assert.equal(graph.open('role').target,'role');
  assert.equal(graph.read('group'),'group');
  assert.equal(profiles.write('edit'),'edit');
  assert.equal(loads,1);
  await instance.stop();
  assert.equal(closed,1);
  assert.throws(()=>graph.open(),/插件已停用/);
});

test('scene service loads only on open and stays closed after shutdown',async()=>{
  let loads=0,closed=0,scene;
  const plugin=loadPlugin('scene',{
    'desket-host':()=>({BrowserWindow:function(){},screen:{}}),
    './scene-runtime.cjs':()=>{loads++;return {createSceneRuntime:()=>({open:value=>value,close:()=>{closed++;}})};},
  })({root:'test',sourceDir:'test'});
  const instance=plugin.create({dependency:()=>({}),registerScene:value=>{scene=value;return ()=>{};}});
  instance.start();
  assert.equal(loads,0);
  assert.equal(scene.open('scene'),'scene');
  assert.equal(scene.open('again'),'again');
  assert.equal(loads,1);
  await instance.stop();
  assert.equal(closed,1);
  assert.equal(scene.open('late').error,'场景插件正在停止');
});
