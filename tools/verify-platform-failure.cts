// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),outputRoot=path.join(root,'output');
function alive(pid){if(!Number.isSafeInteger(pid)||pid<1)return false;try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}}
async function scenario(out,mode){
  const folder=path.join(out,mode);fs.mkdirSync(folder);
  const env={...process.env,ELECTRON_NO_ASAR:'1'};delete env.ELECTRON_RUN_AS_NODE;
  for(const [key,name]of [['APPDATA','appdata'],['LOCALAPPDATA','localappdata'],['TEMP','temp'],['TMP','temp']]){
    env[key]=path.join(folder,'environment',name);fs.mkdirSync(env[key],{recursive:true});
  }
  const fd=fs.openSync(path.join(folder,'electron.log'),'wx');
  const child=spawn(require('electron'),[root,'--smoke-test','--platform-empty','--platform-failure-probe','--failure-mode='+mode,'--qa-dir='+folder],{cwd:root,env,stdio:['ignore',fd,fd],windowsHide:true});
  fs.closeSync(fd);
  let exited,spawnError,report;
  child.once('error',error=>spawnError=error);child.once('exit',(code,signal)=>exited={code,signal});
  const deadline=Date.now()+55000;
  while(Date.now()<deadline){
    const file=path.join(folder,'failure-report.json');
    if(fs.existsSync(file))try{report=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}
    if(spawnError)throw Error('Unable to launch isolated failure verifier');
    if(report&&exited&&(!report.ok||!alive(report.processes?.[1])))break;
    if(exited&&exited.code!==0)throw Error(mode+': Electron failed; inspect electron.log');
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!report||!exited||alive(report.processes?.[1])){
    // Kill only the two explicitly recorded verifier processes on timeout.
    child.kill();const stage=path.join(folder,'failure-stage.json');
    if(fs.existsSync(stage))try{const pid=JSON.parse(fs.readFileSync(stage,'utf8')).restartedPid;if(Number.isSafeInteger(pid)&&pid>0)process.kill(pid);}catch{}
    throw Error(mode+': verification timed out; inspect isolated output');
  }
  if(!report.ok||exited.code!==0||report.processes?.[0]!==child.pid||report.processes?.[1]===child.pid)throw Error(mode+': failure verification did not pass');
  return {mode,checks:report.checks.length,rendererErrors:report.rendererErrors,processes:report.processes};
}
async function verify(){
  const args=process.argv.slice(2);
  if(args.length>1||args.some(arg=>!arg.startsWith('--out=')))throw Error('Use --out=output/<new-directory>');
  const out=path.resolve(root,args[0]?.slice(6)||path.join('output','a06-failure-'+Date.now())),relative=path.relative(outputRoot,out);
  fs.mkdirSync(outputRoot,{recursive:true});
  if(!relative||relative.startsWith('..')||relative.includes(path.sep)||path.isAbsolute(relative)||fs.existsSync(out)||fs.lstatSync(outputRoot).isSymbolicLink())throw Error('Failure verification requires a new direct child directory inside output');
  fs.mkdirSync(out);const results=[];
  for(const mode of ['native','startup','frame']){const result=await scenario(out,mode);results.push(result);console.log(JSON.stringify(result));}
  const report={ok:true,out,results};fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
verify().catch(error=>{console.error(error.message);process.exitCode=1;});
