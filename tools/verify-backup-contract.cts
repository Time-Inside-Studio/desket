// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Owned fixture evaluation; no implicit profile or external account access.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const B=require('../dist/runtime/data-backup.cjs'),C=require('../dist/runtime/companion-store.cjs'),W=require('../dist/runtime/worldbook.cjs');
const groups=['state','companion','library','art','journal','worldbook','story'];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const pack=a=>zlib.gzipSync(Buffer.from(JSON.stringify(a)));
const syntheticState=()=>({settings:{},hunger:70});
function fixture(root){fs.mkdirSync(root,{recursive:true});
  const values={'state.json':syntheticState(),'companion.json':C.defaults(),'touch-library.json':{version:2,drafts:[],retained:[],usedSpecial:[],specialIds:[]},'expression-labels.json':{label:'snapshot'},'worldbook.json':W.empty('example-work.bunji')};
  for(const [name,value]of Object.entries(values))fs.writeFileSync(path.join(root,name),JSON.stringify(value));
  fs.mkdirSync(path.join(root,'journal'));fs.writeFileSync(path.join(root,'journal/2026-11-10.jsonl'),JSON.stringify({id:'archive-one',text:'合成手记'})+'\n');
  // Contract fixture; the real story factory/checkpoint is exercised in Electron.
  const story={validateLibrary:value=>{if(value.format!=='fixture-story'||!Array.isArray(value.stories))throw Error('invalid story');return value;}};
  fs.writeFileSync(path.join(root,'story-dlc.json'),JSON.stringify({format:'fixture-story',stories:[]}));
  return {story,archive:B.inspect(B.create(root,groups),{story})};
}
function mutate(archive,file,value){const a=structuredClone(archive),row=a.files.find(r=>r.path===file),bytes=Buffer.from(typeof value==='string'?value:JSON.stringify(value));row.data=bytes.toString('base64');row.sha256=hash(bytes);return a;}
function rollbackCase(root){const {story,archive}=fixture(root);archive.files=archive.files.filter(r=>['expression-labels.json','state.json','worldbook.json'].includes(r.path)).sort((a,b)=>['expression-labels.json','state.json','worldbook.json'].indexOf(a.path)-['expression-labels.json','state.json','worldbook.json'].indexOf(b.path));
  const originals={};for(const r of archive.files){const f=path.join(root,r.path),value=r.path==='state.json'?{...syntheticState(),hunger:12}:r.path==='worldbook.json'?{...W.empty('example-work.bunji'),budget:1200}:{label:'current'};fs.writeFileSync(f,JSON.stringify(value));originals[r.path]=fs.readFileSync(f);}
  B.stage(root,archive,groups);return {story,archive,originals};
}
async function evaluate(out,{baseline=false}={}){if(fs.existsSync(out))throw Error('fresh output required');fs.mkdirSync(out,{recursive:true});const checks=[],check=(scenario,name,value)=>{assert.ok(value,name);checks.push({scenario,name});};
  if(baseline){const dir=path.join(out,'rollback'),f=rollbackCase(dir),rename=fs.renameSync,write=fs.writeFileSync;let error;
    try{fs.renameSync=function(from,to){if(String(to)===path.join(dir,'worldbook.json'))throw Error('owned apply failure');return rename.call(this,from,to);};fs.writeFileSync=function(file,...args){if(String(file)===path.join(dir,'state.json'))throw Error('owned rollback failure');return write.call(this,file,...args);};try{B.applyPending(dir,{story:f.story});}catch(e){error=e.message;}}
    finally{fs.renameSync=rename;fs.writeFileSync=write;}
    check('15','baseline: one rollback rejection prevents earlier file rollback',!fs.readFileSync(path.join(dir,'expression-labels.json')).equals(f.originals['expression-labels.json']));
    const result={ok:true,baseline:true,checks,error,files:Object.fromEntries(f.archive.files.map(r=>[r.path,{original:hash(f.originals[r.path]),after:hash(fs.readFileSync(path.join(dir,r.path)))}])),pendingRetained:fs.existsSync(path.join(dir,'restore-pending.json'))};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(result,null,2));return result;
  }
  const dir=path.join(out,'groups'),f=fixture(dir);
  for(const g of groups){const a=B.inspect(B.create(dir,[g]),{story:f.story});check('02','single group export '+g,a.files.length>0&&a.files.every(r=>r.group===g));}
  for(const name of ['platform-settings.json','platform-profiles.json','credential.bin','model-logs.json'])fs.writeFileSync(path.join(dir,name),'synthetic private data');
  check('01','core identity credentials and logs excluded',B.inspect(B.create(dir,groups),{story:f.story}).files.every(r=>groups.includes(r.group)&&!['platform-settings.json','platform-profiles.json','credential.bin','model-logs.json'].includes(r.path)));
  const bad=[];bad.push(Buffer.from('broken gzip'));let a=structuredClone(f.archive);a.files[0].sha256='bad';bad.push(pack(a));a=structuredClone(f.archive);a.files.push(a.files[0]);bad.push(pack(a));
  for(const p of ['../state.json','C:/state.json','platform-profiles.json','credential.bin','journal/../state.json']){a=structuredClone(f.archive);a.files[0].path=p;bad.push(pack(a));}
  for(const [i,b]of bad.entries()){assert.throws(()=>B.inspect(b,{story:f.story}));check('10','reject invalid archive '+i,true);}
  for(const [file,value]of [['state.json',{settings:{},hunger:'bad'}],['companion.json',{}],['worldbook.json',{...W.empty('other.role')}],['story-dlc.json',{format:'wrong'}],['journal/2026-11-10.jsonl','not JSON\n']]){
    assert.throws(()=>B.inspect(pack(mutate(f.archive,file,value)),{story:f.story}));check('11','reject rehashed invalid content '+file,true);
  }
  const weak=B.inspect(pack(mutate(f.archive,'state.json',{settings:{},hunger:5})),{story:f.story});check('11','state preflight is structural; runtime normalization remains a separate boundary',weak.files.some(r=>r.path==='state.json'));
  assert.throws(()=>B.assertCharacter(f.archive,'other.role'));B.assertCharacter(f.archive,'example-work.bunji');check('06','legacy identity remains ExampleCharacter-specific',true);
  const snapshot=Buffer.from(fs.readFileSync(path.join(dir,'state.json')));B.stage(dir,f.archive,['state']);const pending=fs.readFileSync(path.join(dir,'restore-pending.json')),rename=fs.renameSync,write=fs.writeFileSync;
  const open=fs.openSync;
  for(const point of ['write','rename']){let stageFd;try{if(point==='write'){fs.openSync=function(file,...args){const fd=open.call(this,file,...args);if(String(file).includes('restore-pending.json.tmp-'))stageFd=fd;return fd;};fs.writeFileSync=function(file,...args){if(stageFd!==undefined&&file===stageFd)throw Error('owned fault');return write.call(this,file,...args);};}else fs.renameSync=function(from,to){if(String(to).endsWith('restore-pending.json'))throw Error('owned fault');return rename.call(this,from,to);};assert.throws(()=>B.stage(dir,f.archive,['worldbook']));}finally{fs.openSync=open;fs.renameSync=rename;fs.writeFileSync=write;}check('13','pending '+point+' failure preserves old task and originals',fs.readFileSync(path.join(dir,'restore-pending.json')).equals(pending)&&fs.readFileSync(path.join(dir,'state.json')).equals(snapshot));}
  for(const rollbackFails of [false,true]){const r=path.join(out,rollbackFails?'rollback-fault':'apply-fault'),x=rollbackCase(r);let error,stateFd;
    try{fs.openSync=function(file,...args){const fd=open.call(this,file,...args);if(String(file).startsWith(path.join(r,'state.json.restore-tmp-')))stateFd=fd;return fd;};fs.renameSync=function(from,to){if(String(to)===path.join(r,'worldbook.json'))throw Error('owned apply failure');return rename.call(this,from,to);};if(rollbackFails)fs.writeFileSync=function(file,...args){if(file===stateFd&&Buffer.isBuffer(args[0])&&args[0].equals(x.originals['state.json']))throw Error('owned rollback failure');return write.call(this,file,...args);};try{B.applyPending(r,{story:x.story});}catch(e){error=e;}}
    finally{fs.openSync=open;fs.renameSync=rename;fs.writeFileSync=write;}
    const scenario=rollbackFails?'15':'14';check(scenario,'apply failure reports an error and retains pending',!!error&&fs.existsSync(path.join(r,'restore-pending.json')));
    check(scenario,'rollback continues to earlier independent targets',fs.readFileSync(path.join(r,'expression-labels.json')).equals(x.originals['expression-labels.json']));
    if(rollbackFails)check(scenario,'incomplete rollback is explicit',error.code==='restore-rollback-failed');else for(const row of x.archive.files)check(scenario,'rolled back '+row.path,fs.readFileSync(path.join(r,row.path)).equals(x.originals[row.path]));
    const copies=fs.readdirSync(path.join(r,'restore-backups')).map(n=>path.join(r,'restore-backups',n));check(scenario,'original snapshots remain available',x.archive.files.every(row=>copies.some(c=>fs.existsSync(path.join(c,row.path))&&fs.readFileSync(path.join(c,row.path)).equals(x.originals[row.path]))));
    B.applyPending(r,{story:x.story});check(scenario,'after fault removal same pending task can complete',!fs.existsSync(path.join(r,'restore-pending.json')));
  }
  // Junction target and link are both test-owned; never follow an external path.
  const linked=path.join(out,'linked'),target=path.join(out,'owned-link-target');fs.mkdirSync(linked);fs.mkdirSync(target);fs.writeFileSync(path.join(target,'appearance-edits.json'),'{}');fs.symlinkSync(target,path.join(linked,'workshop'),'junction');const aLink=mutate(f.archive,'expression-labels.json',{});aLink.files=aLink.files.filter(r=>r.path==='expression-labels.json');aLink.files[0].path='workshop/appearance-edits.json';aLink.files[0].group='art';assert.throws(()=>B.stage(linked,aLink,['art']));check('10','restore rejects a linked target directory inside the owned fixture',true);
  const result={ok:true,checks,mode:'module-contract',storyFixture:'minimal explicit validator; actual story covered in Electron',noRealProfiles:true};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(result,null,2));return result;
}
if(require.main===module)evaluate(path.resolve(process.argv[2]),{baseline:process.argv.includes('--baseline')}).then(r=>console.log(JSON.stringify({ok:r.ok,checks:r.checks.length}))).catch(e=>{console.error(e);process.exitCode=1;});
module.exports={evaluate,fixture,mutate,pack,rollbackCase};
