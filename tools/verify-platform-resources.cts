// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),outputRoot=path.join(root,'output');
async function verify(){
  const args=process.argv.slice(2);
  if(args.length>1||args.some(arg=>!arg.startsWith('--out=')))throw Error('Use --out=output/<new-directory>');
  const out=path.resolve(root,args[0]?.slice(6)||path.join('output','a06-resources-'+Date.now())),relative=path.relative(outputRoot,out);
  fs.mkdirSync(outputRoot,{recursive:true});
  if(!relative||relative.startsWith('..')||relative.includes(path.sep)||path.isAbsolute(relative)||fs.existsSync(out)||fs.lstatSync(outputRoot).isSymbolicLink())throw Error('Resource verification requires a new direct child directory inside output');
  fs.mkdirSync(out);
  const env={...process.env,ELECTRON_NO_ASAR:'1'};delete env.ELECTRON_RUN_AS_NODE;
  for(const [key,name]of [['APPDATA','appdata'],['LOCALAPPDATA','localappdata'],['TEMP','temp'],['TMP','temp']]){env[key]=path.join(out,'environment',name);fs.mkdirSync(env[key],{recursive:true});}
  const fd=fs.openSync(path.join(out,'electron.log'),'wx');
  const child=spawn(require('electron'),[root,'--smoke-test','--platform-empty','--platform-resources-probe','--qa-dir='+out],{cwd:root,env,stdio:['ignore',fd,fd],windowsHide:true});fs.closeSync(fd);
  let exited,spawnError,report;child.once('error',error=>spawnError=error);child.once('exit',(code,signal)=>exited={code,signal});
  const deadline=Date.now()+40000;
  while(Date.now()<deadline){
    const file=path.join(out,'resources-report.json');if(fs.existsSync(file))try{report=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}
    if(spawnError)throw Error('Unable to launch isolated resource verifier');
    if(exited)break;await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!exited){child.kill();throw Error('Resource verifier timed out; inspect isolated output');}
  if(exited.code!==0||!report?.ok||report.pid!==child.pid)throw Error('Resource verification failed; inspect resources-report.json and electron.log');
  console.log(JSON.stringify({ok:true,out,pid:child.pid,checks:report.checks.length,rendererErrors:report.rendererErrors},null,2));
}
verify().catch(error=>{console.error(error.message);process.exitCode=1;});
