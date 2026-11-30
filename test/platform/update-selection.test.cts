// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const S=require('../../dist/runtime/platform/update-selection.cjs');
const source='a'.repeat(64),target='b'.repeat(64),revision='c'.repeat(64),installId='11111111-1111-4111-8111-111111111111',transactionId='22222222-2222-4222-8222-222222222222';
function fixture(t){const directory=fs.mkdtempSync(path.join(os.tmpdir(),'update-selection-'));t.after(()=>{for(const f of fs.readdirSync(directory))fs.unlinkSync(path.join(directory,f));fs.rmdirSync(directory);});return {directory,identity:{installId,transactionId,sourceBuildId:source,targetBuildId:target,sourceGeneration:0,profileRevision:revision},current:S.createSelection({installId,buildId:source})};}
test('preselection interruptions keep source; ambiguous selection stops; committed target retains later data writes',t=>{
  const f=fixture(t),records=[];let previous;for(const phase of S.PHASES){previous=S.append(f.directory,previous,phase,f.identity);records.push(previous);const selected=S.PHASES.indexOf(phase)>=S.PHASES.indexOf('SELECTED')?S.nextSelection(f.current,{transactionId,targetBuildId:target}):f.current;
    const result=S.recovery({current:selected,records,profileRevision:revision,writerInactive:true});if(phase==='SELECTED')assert.equal(result.action,'stop');else assert.equal(result.buildId,['COMMITTED','WRITE_GRANTED'].includes(phase)?target:source);
    if(['COMMITTED','WRITE_GRANTED'].includes(phase))assert.equal(S.recovery({current:selected,records,profileRevision:'d'.repeat(64),writerInactive:true}).buildId,target);
    else assert.equal(S.recovery({current:selected,records,profileRevision:'d'.repeat(64),writerInactive:true}).action,'stop');
  }assert.deepEqual(S.history(f.directory),records);
});
test('corrupt selection, missing commit evidence, unknown writer, skipped stages and changed identity fail closed',t=>{
  const f=fixture(t),first=S.append(f.directory,null,'QUIESCING',f.identity),selected=S.nextSelection(f.current,{transactionId,targetBuildId:target});
  assert.equal(S.recovery({current:selected,records:[],writerInactive:true}).action,'stop');
  assert.equal(S.recovery({current:f.current,records:[first],profileRevision:revision,writerInactive:false}).action,'stop');
  assert.throws(()=>S.selection({...selected,buildId:source}));assert.throws(()=>S.append(f.directory,first,'HEALTH_OK',f.identity));
  assert.throws(()=>S.append(f.directory,first,'SAVED',{...f.identity,targetBuildId:'d'.repeat(64)}));
  fs.writeFileSync(path.join(f.directory,'001-SAVED.json'),'broken');assert.throws(()=>S.history(f.directory));
});
test('postcommit switch is program-only and requires both exact builds plus writer exclusion',t=>{
  const f=fixture(t);const request={current:f.current,targetBuildId:target,supportedBuildIds:[source,target],writerInactive:true};assert.equal(S.compatibleSwitch(request).profileAction,'preserve');
  assert.throws(()=>S.compatibleSwitch({...request,writerInactive:false}));assert.throws(()=>S.compatibleSwitch({...request,supportedBuildIds:[target]}));
});
