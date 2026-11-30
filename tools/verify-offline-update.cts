// @ts-nocheck — Existing JavaScript contracts need explicit types.
// A24: ordinary source and ASAR EXE enter the same early verifier/stager, with
// distinct synthetic profiles. No target executable is launched by this tool.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const F=require('../dist/runtime/platform/update-files.cjs'),V=require('../dist/runtime/platform/update-verifier.cjs');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]),packageRoot=path.resolve(process.argv[4]);
if(fs.existsSync(out))throw Error('Choose a new evidence directory');fs.mkdirSync(out,{recursive:true});
const checks=[],launches=[];const check=(name,value)=>{if(!value)throw Error(name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
function inventory(directory){const rows=[];function walk(folder){for(const e of fs.readdirSync(folder,{withFileTypes:true})){const f=path.join(folder,e.name);if(e.isSymbolicLink())throw Error('owned fixture link');if(e.isDirectory())walk(f);else rows.push([path.relative(directory,f),crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')]);}}walk(directory);return rows;}
async function run(binary,args,env,record,crashRoot){
  return new Promise((resolve,reject)=>{const child=spawn(binary,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});record.pid=child.pid;let log='',timedOut=false;const timer=setTimeout(()=>{timedOut=true;record.forced=true;child.kill();},180000);
    const monitor=crashRoot?setInterval(()=>{try{const transactions=path.join(crashRoot,'update-transactions');if(fs.readdirSync(transactions).some(id=>fs.existsSync(path.join(transactions,id,'EXTRACTING.json')))){record.killedAt='EXTRACTING';record.forced=true;clearInterval(monitor);child.kill();}}catch{}},5):null;
    child.stdout.on('data',b=>{log=(log+b).slice(-12000);});child.stderr.on('data',b=>{log=(log+b).slice(-12000);});child.once('error',e=>{clearTimeout(timer);clearInterval(monitor);reject(e);});child.once('exit',(code,signal)=>{clearTimeout(timer);clearInterval(monitor);record.code=code;record.signal=signal;record.timedOut=timedOut;fs.writeFileSync(record.log,log);resolve(code);});});
}
(async()=>{let report;try{
  const source=JSON.parse(fs.readFileSync(path.join(packageRoot,'update-source.json'))),archive=path.join(packageRoot,'offline-update.zip'),packageReport=JSON.parse(fs.readFileSync(path.join(packageRoot,'report.json'))),archiveHash=await F.hashFile(archive),profile=path.join(out,'persistent-profile');fs.mkdirSync(profile);fs.mkdirSync(path.join(profile,'unknown'));fs.writeFileSync(path.join(profile,'state.json'),'synthetic committed bytes');fs.writeFileSync(path.join(profile,'unknown','damaged-original.dat'),'owned damaged original');const before=inventory(profile);
  check('producer archive fingerprint matches verified full-package report',archiveHash===packageReport.archiveSha256);
  const results=[];
  for(const mode of ['source','exe']){
    for(const operation of ['verify','stage','reject']){
      const base=path.join(out,mode+'-'+operation);fs.mkdirSync(base);const installRoot=path.join(out,mode+'-install'),runtime=path.join(base,'runtime'),request={format:'pet-platform-update-request',schemaVersion:1,operation:operation==='reject'?'verify':operation,archive,installRoot,profileRoot:profile,source:operation==='reject'?{...source,buildId:'0'.repeat(64)}:source,report:path.join(base,'update-tool-result.json')};const config=path.join(base,'request.json');fs.writeFileSync(config,JSON.stringify(request));
      const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;for(const [key,folder]of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(base,folder);fs.mkdirSync(env[key],{recursive:true});}
      const record={mode,operation,log:path.join(base,'process.log')};launches.push(record);const code=await run(mode==='source'?require('electron'):exe,[...(mode==='source'?['.']:[]),'--profile-root='+runtime,'--offline-update-tool='+config],env,record);
      check(mode+' '+operation+' writes a complete structured result without a timeout',!record.timedOut&&fs.existsSync(request.report));const result=JSON.parse(fs.readFileSync(request.report));
      check(mode+' '+operation+' exits with its actual verification result',code===(operation==='reject'?1:0)&&result.ok===(operation!=='reject'));
      if(operation==='reject')check(mode+' refuses an unsupported source build before activation',result.reasonCode==='update-source-build'&&result.activationAllowed===false);
      else{const receipt=result.receipt||result;check(mode+' '+operation+' matches the exact signed target and has no launch permission',receipt.targetBuildId===packageReport.targetBuildId&&receipt.activationAllowed===false);if(operation==='stage'){
        const files=JSON.parse(fs.readFileSync(path.join(packageRoot,'package-content','files.json')));check(mode+' independently rechecks the actual staged payload',await V.verifyStaged(path.join(result.stage,'payload'),files));
      }}
      check(mode+' '+operation+' preserves all known/unknown/damaged profile bytes',JSON.stringify(inventory(profile))===JSON.stringify(before));results.push({mode,operation,result});
    }
  }
  const staged=results.filter(r=>r.operation==='stage').map(r=>r.result.receipt);
  check('ordinary source and EXE agree on file count bytes target build and trust key',['files','bytes','targetBuildId','signatureKeyId'].every(key=>staged[0][key]===staged[1][key]));
  for(const mode of ['source','exe']){
    const base=path.join(out,mode+'-interrupt');fs.mkdirSync(base);const installRoot=path.join(out,mode+'-interrupted-install'),runtime=path.join(base,'runtime'),request={format:'pet-platform-update-request',schemaVersion:1,operation:'stage',archive,installRoot,profileRoot:profile,source,report:path.join(base,'update-tool-result.json')},config=path.join(base,'request.json');fs.writeFileSync(config,JSON.stringify(request));
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;for(const [key,folder]of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(base,folder);fs.mkdirSync(env[key],{recursive:true});}
    const record={mode,operation:'interrupt-extraction',log:path.join(base,'process.log')};launches.push(record);await run(mode==='source'?require('electron'):exe,[...(mode==='source'?['.']:[]),'--profile-root='+runtime,'--offline-update-tool='+config],env,record,installRoot);
    check(mode+' is actually terminated during extraction without a normal completion',record.killedAt==='EXTRACTING'&&!record.timedOut&&record.code!==0);
    check(mode+' interrupted extraction has no success receipt',!fs.existsSync(request.report)&&!fs.readdirSync(installRoot,{recursive:true}).some(n=>path.basename(n)==='receipt.json'));
    check(mode+' preserves its orphan lock and profile originals after termination',fs.existsSync(path.join(installRoot,'update-staging.lock'))&&JSON.stringify(inventory(profile))===JSON.stringify(before));
  }
  check('the original signed package remains unchanged',await F.hashFile(archive)===archiveHash);
  report={ok:true,checks,launches,results,sourceBuildId:source.buildId,targetBuildId:packageReport.targetBuildId,activationTested:false,profilePreserved:true,scope:'A verification and staging only; no update activation, health commit, crash recovery or native desktop signoff'};
}catch(error){report={ok:false,error:String(error.stack||error),checks,launches};}
fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:report.ok,checks:checks.length,launches:launches.length,report:path.join(out,'report.json'),error:report.error}));process.exitCode=report.ok?0:1;
})().catch(error=>{console.error(error.message);process.exitCode=1;});
