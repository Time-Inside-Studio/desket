// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{temporary}=require('./fixtures/temporary.cts');
const {APP_NAME,configure}=require('../dist/runtime/development-paths.cjs');
const {parseLaunchOptions}=require('../tools/mygo-launch-options.ts');
test('unpackaged development uses only project-owned paths and no original AppData lookup',t=>{
  const root=temporary(t,'platform-paths-');
  const paths=new Map();let name;
  configure({isPackaged:false,setName:value=>name=value,setPath:(key,value)=>paths.set(key,value),getPath:()=>{throw Error('Original AppData must not be read');}},root);
  assert.equal(name,APP_NAME);assert.notEqual(name,'ExampleCharacterPet');
  for(const key of ['appData','temp','sessionData','crashDumps']){const folder=paths.get(key);assert.ok(folder.startsWith(path.join(root,'output','platform-dev-data')+path.sep));assert.ok(fs.statSync(folder).isDirectory());}
});
test('packaged candidate has a distinct namespace without writing into the installation',()=>{
  let name;configure({isPackaged:true,setName:value=>name=value,setPath:()=>{throw Error('No installation writes');}},'unused');
  assert.equal(name,APP_NAME);assert.notEqual(name,'ExampleCharacterPet');
  const selected=parseLaunchOptions([],path.resolve('fixture-project'));assert.equal(selected.profile,path.join(path.resolve('fixture-project'),'output','platform-dev-data-mygo-v5'));
});
test('explicit packaged profile binds app data, Chromium session, temporary files and logs before startup',t=>{
  const root=temporary(t,'platform-explicit-profile-');
  const paths=new Map(),profile=path.join(root,'local-profile');let logs;
  const app={isPackaged:true,setName(){},setPath:(key,value)=>paths.set(key,value),setAppLogsPath:value=>logs=value,getPath:()=>{throw Error('No system path lookup');}};
  for(let n=0;n<2;n++)configure(app,'unused',['exe','--profile-root='+profile]);
  for(const key of ['appData','sessionData','temp','crashDumps']){assert.ok(paths.get(key).startsWith(profile+path.sep));assert.ok(fs.statSync(paths.get(key)).isDirectory());}
  assert.equal(logs,path.join(profile,'logs'));assert.equal(paths.get('appData'),path.join(profile,'appdata'));
});
test('malformed explicit profile never falls back to the system profile',()=>{
  const app={isPackaged:true,setName(){},setPath(){throw Error('must not write');}};
  for(const args of [['--profile-root'],['--profile-root='],['--profile-root=relative'],['--profile-root='+path.parse(process.cwd()).root],['--profile-root='+process.cwd(),'--profile-root='+process.cwd()]])assert.throws(()=>configure(app,'unused',args),/已停止启动/);
});
test('launcher passes an explicit profile with spaces as one argument and rejects duplicates',t=>{
  const root=temporary(t,'platform-launcher-'),profile=path.join(root,'profile with spaces'),args=['--frontend-dev','--profile-root',profile,'--software-rendering'];
  assert.deepEqual(parseLaunchOptions(args,root),{frontendDev:true,profile,args:['--software-rendering']});
  assert.deepEqual(args,['--frontend-dev','--profile-root',profile,'--software-rendering']);
  assert.equal(parseLaunchOptions(['--profile-root='+profile],root).profile,profile);
  for(const invalid of [['--profile-root'],['--profile-root='],['--profile-root=relative'],['--profile-root='+profile,'--profile-root='+profile]])assert.throws(()=>parseLaunchOptions(invalid,root));
});
