// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),base=path.join(root,'output');
async function verify(){
  const args=process.argv.slice(2);if(args.length>1||args.some(a=>!a.startsWith('--out=')))throw Error('Use --out=output/<new-directory>');
  const out=path.resolve(root,args[0]?.slice(6)||path.join('output','external-plugin-p0-'+Date.now())),relative=path.relative(base,out);
  fs.mkdirSync(base,{recursive:true});
  if(!relative||relative.startsWith('..')||relative.includes(path.sep)||path.isAbsolute(relative)||fs.existsSync(out)||fs.lstatSync(base).isSymbolicLink())throw Error('P0 requires a new direct child of output');
  fs.mkdirSync(out);const env={...process.env,ELECTRON_NO_ASAR:'1'};delete env.ELECTRON_RUN_AS_NODE;
  for(const [key,folder]of [['APPDATA','appdata'],['LOCALAPPDATA','localappdata'],['TEMP','temp'],['TMP','temp']]){env[key]=path.join(out,'environment',folder);fs.mkdirSync(env[key],{recursive:true});}
  const fd=fs.openSync(path.join(out,'electron.log'),'wx');
  const child=spawn(require('electron'),[path.join(__dirname,'external-plugin-p0','main.cts'),'--p0-out='+out],{cwd:root,env,stdio:['ignore',fd,fd],windowsHide:true});fs.closeSync(fd);
  const exit=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('P0 child timed out; inspect isolated output'));},35000);child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',(code,signal)=>{clearTimeout(timer);resolve({code,signal});});});
  const report=JSON.parse(fs.readFileSync(path.join(out,'report.json'),'utf8'));
  if(exit.code!==0||!report.experimentOK)throw Error('P0 experiment failed; inspect '+path.join(out,'report.json'));
  const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}};
  const pids=[child.pid,report.evidence.alphaPid,report.evidence.betaPid];
  const deadline=Date.now()+2000;while(pids.some(alive)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
  if(pids.some(alive))throw Error('P0 owned process remains after exit');
  report.ownedProcessesExited=true;fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({out,experimentOK:report.experimentOK,gatePass:report.gatePass,gateFailures:report.gateFailures,checks:report.checks.length,network:report.evidence.network,exit}));
  // A reproducible experiment is not permission to proceed past a failed gate.
  if(!report.gatePass)process.exitCode=2;
}
verify().catch(error=>{console.error(error.message);process.exitCode=1;});
