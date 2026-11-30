// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Only verified build artifacts in this project's output/dist may be retired.
// Candidate parents, profiles, evidence, source and external outputs are never removed.
const fs=require('node:fs'),path=require('node:path');
const LIMIT=3;
const APP_DIR_NAMES=new Set(['Desket-win32-x64','ExampleCharacterPet-win32-x64']);
function executableFor(absolute){
  for(const name of ['Desket.exe','ExampleCharacterPet.exe'])if(fs.existsSync(path.join(absolute,name)))return path.join(absolute,name);
  return null;
}
function managed(workspace,target){
  const root=path.resolve(workspace),absolute=path.resolve(root,target);
  const base=['output','dist'].map(name=>path.join(root,name)).find(dir=>absolute.startsWith(dir+path.sep));
  if(!base)throw Error('Artifact is outside managed output/dist: '+absolute);
  for(let current=absolute;current!==root;current=path.dirname(current)){
    if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink())throw Error('Linked artifact path refused: '+current);
  }
  return absolute;
}
function inspect(workspace,target){
  const absolute=managed(workspace,target),stat=fs.lstatSync(absolute);
  if(stat.isDirectory()){
    if(!APP_DIR_NAMES.has(path.basename(absolute))||!executableFor(absolute)||!fs.existsSync(path.join(absolute,'resources')))throw Error('Not a packaged application: '+absolute);
  }else if(!stat.isFile()||!absolute.endsWith('.zip'))throw Error('Not a portable ZIP: '+absolute);
  return {path:path.relative(workspace,absolute),time:stat.isDirectory()?fs.statSync(executableFor(absolute)).mtimeMs:stat.mtimeMs};
}
function discover(workspace){
  const entries=[];
  function walk(dir,depth){
    if(depth>4||!fs.existsSync(dir))return;
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
      if(!item.isDirectory()||item.isSymbolicLink())continue;
      const child=path.join(dir,item.name);
      if(APP_DIR_NAMES.has(item.name)&&executableFor(child)&&fs.existsSync(path.join(child,'resources')))entries.push(inspect(workspace,child));
      else walk(child,depth+1);
    }
  }
  for(const name of ['output','dist'])walk(path.join(workspace,name),0);
  return entries;
}
function inventory(workspace,target){
  const absolute=managed(workspace,target);let bytes=0;
  function visit(file){
    const stat=fs.lstatSync(file);
    if(stat.isSymbolicLink())throw Error('Linked artifact content refused: '+file);
    if(stat.isDirectory())for(const name of fs.readdirSync(file))visit(path.join(file,name));
    else bytes+=stat.size;
  }
  visit(absolute);return bytes;
}
function pruneUnlocked({workspace=path.resolve(__dirname,'..'),latest,keep,apply=false}={}){
  workspace=path.resolve(workspace);
  const registryFile=path.join(workspace,'output','build-retention.json');
  // A malformed registry must stop cleanup rather than reset the retention order.
  const registry=fs.existsSync(registryFile)?JSON.parse(fs.readFileSync(registryFile,'utf8')):{artifacts:[]};
  // After bootstrap, only registered verified outputs may rotate. An in-progress
  // parallel build must never be discovered and mistaken for an old release.
  const entries=new Map((keep||!fs.existsSync(registryFile)?discover(workspace):[]).map(item=>[item.path,item]));
  for(const item of [...registry.artifacts,...(registry.pending||[])]){
    const absolute=managed(workspace,item.path);
    if(fs.existsSync(absolute))entries.set(item.path,inspect(workspace,absolute));
  }
  let preferred;
  if(keep){
    if(keep.length!==LIMIT)throw Error('Initial retention requires exactly three explicit builds');
    preferred=keep.map(target=>inspect(workspace,target).path);
  }else{
    preferred=[...(latest?[inspect(workspace,latest).path]:[]),...registry.artifacts.map(item=>item.path),
      ...[...entries.values()].sort((a,b)=>b.time-a.time||a.path.localeCompare(b.path)).map(item=>item.path)];
  }
  if(latest){const item=inspect(workspace,latest);entries.set(item.path,item);}
  const retained=[...new Set(preferred)].filter(file=>entries.has(file)).slice(0,LIMIT);
  if(!retained.length)throw Error('No retained builds; refusing cleanup');
  const retired=[...entries.keys()].filter(file=>!retained.includes(file));
  // Resolve and inspect every deletion target before any mutation.
  const planned=retired.map(file=>({path:file,bytes:inventory(workspace,file)}));
  const report={limit:LIMIT,apply,retained,removed:[],failed:[],planned:planned.length,bytes:0};
  if(apply){
    fs.mkdirSync(path.dirname(registryFile),{recursive:true});
    const pending=registryFile+'.tmp';
    fs.writeFileSync(pending,JSON.stringify({limit:LIMIT,artifacts:retained.map(file=>entries.get(file)),pending:planned.map(item=>entries.get(item.path))},null,2)+'\n');
    fs.renameSync(pending,registryFile);
    for(const item of planned){
      try{
        const absolute=managed(workspace,item.path);inspect(workspace,absolute);
        fs.rmSync(absolute,{recursive:true,force:false,maxRetries:2,retryDelay:100});
        if(item.path.endsWith('.zip')&&fs.existsSync(absolute+'.sha256'))fs.unlinkSync(absolute+'.sha256');
        report.removed.push(item.path);report.bytes+=item.bytes;
      }catch(error){report.failed.push({path:item.path,code:error.code||'REFUSED'});}
    }
    fs.writeFileSync(pending,JSON.stringify({limit:LIMIT,artifacts:retained.map(file=>entries.get(file)),pending:report.failed.map(item=>entries.get(item.path))},null,2)+'\n');
    fs.renameSync(pending,registryFile);
  }else report.bytes=planned.reduce((sum,item)=>sum+item.bytes,0);
  return report;
}
function prune(options={}){
  if(!options.apply)return pruneUnlocked(options);
  const workspace=path.resolve(options.workspace||path.resolve(__dirname,'..'));
  const lock=managed(workspace,path.join(workspace,'output','build-retention.lock'));
  fs.mkdirSync(path.dirname(lock),{recursive:true});
  // Fail closed if another publisher is rotating the same project.
  const descriptor=fs.openSync(lock,'wx');
  try{return pruneUnlocked({...options,workspace});}
  finally{fs.closeSync(descriptor);fs.unlinkSync(lock);}
}
function afterVerified(target){
  const workspace=path.resolve(__dirname,'..');
  try{managed(workspace,target);}catch{console.log('Retention: external/staging output left to its caller');return;}
  const report=prune({workspace,latest:target,apply:true});
  fs.writeFileSync(path.join(workspace,'output','build-retention-last.json'),JSON.stringify(report,null,2)+'\n');
  console.log(`Retention: kept ${report.retained.length}, removed ${report.removed.length}, failed ${report.failed.length}; freed ${report.bytes} bytes`);
  if(report.failed.length)throw Error('Some old builds could not be removed; see output/build-retention-last.json');
  return report;
}
module.exports={managed,discover,prune,afterVerified};
if(require.main===module){
  try{
    const args=process.argv.slice(2);
    if(args.some(arg=>arg!=='--apply'&&!arg.startsWith('--keep=')))throw Error('Supported: [--apply] [--keep=<application> (three times)]');
    const keep=args.filter(arg=>arg.startsWith('--keep=')).map(arg=>arg.slice(7));
    const report=prune({apply:args.includes('--apply'),...(keep.length?{keep}:{})});
    fs.writeFileSync(path.resolve(__dirname,'../output/build-retention-last.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({...report,removed:report.removed.length},null,2));
    if(report.failed.length)process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=1;}
}
