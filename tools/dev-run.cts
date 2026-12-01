// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Bun starts the development commands. Electron's embedded Node runs checks and
// packaging tools that need the same runtime as the desktop application.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const commands={dev:['.','--frontend-dev'],start:['.'],test:['tools/run-tests.cts'],check:['tools/check-syntax.cts'],build:['tools/build.cts'],portable:['tools/package-portable.cts'],privacy:['tools/verify-private-zip.cts'],'platform-restart':['tools/verify-platform-restart.cts'],'platform-failure':['tools/verify-platform-failure.cts'],'platform-connections':['tools/verify-platform-connections.cts'],'platform-resources':['tools/verify-platform-resources.cts']};
const name=process.argv[2],command=name==='build'&&process.argv.includes('--source')?['tools/package-source.cts']:commands[name];
if(!command){console.error('Unknown development command');process.exitCode=1;}
else{
  if(name!=='portable'&&(name!=='build'||command[0]==='tools/package-source.cts'))require('./build-electron.cts').build();
  if(['start','check','test'].includes(name)){
    const frontend=spawnSync('bun',[path.join(__dirname,'build-frontend.cts')],{cwd:root,stdio:'inherit',windowsHide:true});
    if(frontend.status!==0){process.exitCode=frontend.status??1;return;}
  }
  if(name==='check')for(const script of ['typecheck','lint','format:check']){
    const result=spawnSync('bun',['run',script],{cwd:root,stdio:'inherit',windowsHide:true});
    if(result.status!==0){process.exitCode=result.status??1;return;}
  }
  const data=path.join(root,'output','platform-dev-data');
  const folders=Object.fromEntries(['temp','appdata','localappdata','electron-cache'].map(key=>[key,path.join(data,key)]));
  // Keep runtime temporary files outside the source tree. Electron's embedded
  // Node can mis-handle recursive cleanup of extended Unicode Windows paths.
  // No business data is relocated; appdata and localappdata keep their roots.
  folders.temp=path.join(require('node:os').tmpdir(),'pet-dev-'+crypto.createHash('sha256').update(root).digest('hex').slice(0,12),'temp');
  for(const folder of Object.values(folders))fs.mkdirSync(folder,{recursive:true});
  const env={...process.env,TEMP:folders.temp,TMP:folders.temp,APPDATA:folders.appdata,LOCALAPPDATA:folders.localappdata,ELECTRON_CACHE:folders['electron-cache'],ELECTRON_NO_ASAR:'1'};
  const desktop=name==='start'||name==='dev';
  if(desktop)delete env.ELECTRON_RUN_AS_NODE;else env.ELECTRON_RUN_AS_NODE='1';
  if(name==='dev')env.NODE_ENV='development';
  const args=[...command,...process.argv.slice(3)];
  const child=spawn(require('electron'),args,{cwd:root,env,stdio:'inherit',windowsHide:!desktop});
  child.once('error',()=>{console.error('Unable to start the project Electron runtime; install locked dependencies first.');process.exitCode=1;});
  child.once('exit',(code,signal)=>{process.exitCode=code??1;if(signal)console.error('Development command terminated: '+signal);});
}
