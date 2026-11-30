// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),outputRoot=path.join(root,'output');
function alive(pid){if(!Number.isSafeInteger(pid)||pid<1)return false;try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}}
async function verify(){
  const args=process.argv.slice(2);
  if(args.length>1||args.some(arg=>!arg.startsWith('--out=')))throw Error('Use --out=output/<new-directory>');
  const out=path.resolve(root,args[0]?.slice(6)||path.join('output','a06-restart-'+Date.now()));
  const relative=path.relative(outputRoot,out);
  if(!relative||relative.startsWith('..')||relative.includes(path.sep)||path.isAbsolute(relative)||fs.existsSync(out)||fs.lstatSync(outputRoot).isSymbolicLink())throw Error('Restart verification requires a new direct child directory inside output');
  fs.mkdirSync(out);
  const env={...process.env,ELECTRON_NO_ASAR:'1'};delete env.ELECTRON_RUN_AS_NODE;
  for(const [key,folder]of [['APPDATA','appdata'],['LOCALAPPDATA','localappdata'],['TEMP','temp'],['TMP','temp']]){
    env[key]=path.join(out,'environment',folder);fs.mkdirSync(env[key],{recursive:true});
  }
  const fd=fs.openSync(path.join(out,'electron.log'),'wx');
  const child=spawn(require('electron'),[root,'--smoke-test','--platform-empty','--platform-restart-probe','--qa-dir='+out],{cwd:root,env,stdio:['ignore',fd,fd],windowsHide:true});
  fs.closeSync(fd);
  let firstExit,spawnError;child.once('error',error=>spawnError=error);child.once('exit',(code,signal)=>firstExit={code,signal});
  let report;
  const deadline=Date.now()+50000;
  while(Date.now()<deadline){
    const reportFile=path.join(out,'restart-report.json');
    if(fs.existsSync(reportFile)){try{report=JSON.parse(fs.readFileSync(reportFile,'utf8'));}catch{}}
    if(spawnError)throw Error('Unable to launch isolated Electron verifier');
    if(report&&firstExit&&(!report.ok||!alive(report.processes?.[1])))break;
    if(firstExit&&firstExit.code!==0)throw Error('Initial isolated Electron process failed; inspect electron.log');
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!report){child.kill();throw Error('Restart verification timed out; inspect the isolated output directory');}
  if(firstExit?.code!==0||!report.ok||alive(report.processes?.[1]))throw Error('Restart verification failed; inspect restart-report.json');
  // The second process publishes completion only after app's will-quit event.
  if(report.processes?.[0]!==child.pid||report.processes?.[1]===child.pid)throw Error('Restart did not create the expected new process');
  console.log(JSON.stringify({ok:true,out,processes:report.processes,checks:report.checks.length,rendererErrors:report.rendererErrors},null,2));
}
verify().catch(error=>{console.error(error.message);process.exitCode=1;});
