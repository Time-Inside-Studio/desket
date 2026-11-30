// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createConfirmation}=require('../dist/runtime/confirmation.cjs');
function windowFixture(){
  const calls=[];
  return {calls,dead:false,visible:true,isDestroyed(){return this.dead;},isVisible(){return this.visible;},focus(){calls.push('window');},webContents:{isDestroyed:()=>false,focus:()=>calls.push('renderer')}};
}
for(const response of [0,1])test('confirmation restores both focus layers after response '+response,async()=>{
  const owner=windowFixture(),confirm=createConfirmation({showMessageBox:async(w,options)=>{
    assert.equal(w,owner);assert.equal(options.cancelId,0);assert.equal(options.defaultId,0);return {response};
  }});
  assert.equal(await confirm(owner,{message:'QA'}),response===1);
  assert.deepEqual(owner.calls,['window','renderer']);
});
test('confirmation restores focus after rejection and allows retry',async()=>{
  const owner=windowFixture();let count=0;
  const confirm=createConfirmation({showMessageBox:async()=>{if(!count++)throw Error('QA');return {response:0};}});
  await assert.rejects(confirm(owner,{}),/QA/);assert.deepEqual(owner.calls,['window','renderer']);
  assert.equal(await confirm(owner,{}),false);assert.equal(count,2);
});
test('a duplicate confirmation fails closed without opening another dialog',async()=>{
  const owner=windowFixture();let resolve,count=0;
  const confirm=createConfirmation({showMessageBox:()=>{count++;return new Promise(r=>resolve=r);}});
  const first=confirm(owner,{});assert.equal(await confirm(owner,{}),false);assert.equal(count,1);
  resolve({response:1});assert.equal(await first,true);
});
test('closed owners cannot approve actions; hidden owners do not steal focus',async()=>{
  const owner=windowFixture(),confirm=createConfirmation({showMessageBox:async()=>{owner.dead=true;return {response:1};}});
  assert.equal(await confirm(owner,{}),false);assert.deepEqual(owner.calls,[]);
  assert.equal(await confirm(owner,{}),false);
  owner.dead=false;owner.visible=false;
  assert.equal(await createConfirmation({showMessageBox:async()=>({response:0})})(owner,{}),false);
  assert.deepEqual(owner.calls,[]);
});
test('renderers never use synchronous browser confirmation',()=>{
  const root=path.join(__dirname,'../src');
  for(const name of fs.readdirSync(root).filter(n=>n.endsWith('.js'))){
    const text=fs.readFileSync(path.join(root,name),'utf8');
    // Workshop's local confirm delegates to async IPC, not window.confirm.
    if(name==='workshop-panel.js'){assert.match(text,/confirm\s*=.*api\.workshopConfirm/);continue;}
    assert.doesNotMatch(text,/(?<![\w.])confirm\s*\(|window\.confirm\s*\(/,name);
  }
});
