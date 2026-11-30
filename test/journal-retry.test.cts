// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {Journal,dayOf}=require('../dist/runtime/journal.cjs');
const time=new Date(2026,10,10,12).getTime();
const row=(id,kind='chat')=>({id,time,kind,role:'user',text:'合成 '+id+' 🐾'});
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'b03-journal-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return {root,j:new Journal(root),file:path.join(root,dayOf(time)+'.jsonl')};}
for(const mode of ['none','partial','complete'])test('rejected append '+mode+' retries exactly once, including a reopened writer',async t=>{
  const {j,root,file}=await fixture(t);await j.append(row('old'));
  const append=fs.appendFile;let fail=true;
  fs.appendFile=async function(name,text,...args){
    if(name===file&&fail){fail=false;if(mode==='complete')await append(name,text,...args);if(mode==='partial')await append(name,text.split('\n')[0]+'\n{"broken":"半',...args);throw Error('owned append fault');}
    return append(name,text,...args);
  };t.after(()=>{fs.appendFile=append;});
  await assert.rejects(j.append([row('A'),row('B')]));assert.ok(j.error);await j.flush();assert.equal(j.error,'');assert.equal(j.pending.size,0);
  await new Journal(root).append([row('A'),row('B')]);
  assert.deepEqual((await j.list()).items.map(r=>r.id),['B','A','old']);
  if(mode==='partial')assert.ok((await fs.readdir(root)).some(n=>n.includes('.damaged-')));
});
test('failed rows survive later append failure, successful clear removes only the requested pending kind',async t=>{
  const {j,root}=await fixture(t);const blocked=path.join(root,'blocked');await fs.writeFile(blocked,'x');j.root=blocked;
  await assert.rejects(j.append(row('chat')));await assert.rejects(j.append(row('event','event')));await j.flush();assert.ok(j.error);assert.equal(j.pending.size,2);
  j.root=path.join(root,'repaired');await j.clearKind('chat');assert.equal(j.pending.size,1);assert.ok(j.error);await j.flush();assert.equal(j.error,'');
  assert.deepEqual((await j.list()).items.map(r=>r.id),['event']);
});
test('cross-day partial success retains only unfinished records and a later append recovers them',async t=>{
  const {j,file}=await fixture(t),append=fs.appendFile;let fail=true;
  fs.appendFile=async function(name,...args){if(name!==file&&fail){fail=false;throw Error('second day fault');}return append(name,...args);};t.after(()=>{fs.appendFile=append;});
  await assert.rejects(j.append([row('day1'),{...row('day2'),time:time+86400000}]));assert.equal(j.pending.size,1);assert.ok(j.error);
  await j.append(row('later'));assert.equal(j.error,'');assert.equal(j.pending.size,0);assert.equal((await j.list()).items.length,3);
});
