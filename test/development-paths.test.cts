// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {APP_NAME,configure}=require('../dist/runtime/development-paths.cjs');
test('unpackaged development uses only project-owned paths and no original AppData lookup',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-paths-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const paths=new Map();let name;
  configure({isPackaged:false,setName:value=>name=value,setPath:(key,value)=>paths.set(key,value),getPath:()=>{throw Error('Original AppData must not be read');}},root);
  assert.equal(name,APP_NAME);assert.notEqual(name,'ExampleCharacterPet');
  for(const key of ['appData','temp','sessionData','crashDumps']){const folder=paths.get(key);assert.ok(folder.startsWith(path.join(root,'output','platform-dev-data')+path.sep));assert.ok(fs.statSync(folder).isDirectory());}
});
test('packaged candidate has a distinct namespace without writing into the installation',()=>{
  let name;configure({isPackaged:true,setName:value=>name=value,setPath:()=>{throw Error('No installation writes');}},'unused');
  assert.equal(name,APP_NAME);assert.notEqual(name,'ExampleCharacterPet');
  const main=fs.readFileSync(path.join(__dirname,'../dist/runtime/main.cjs'),'utf8');assert.match(main,/path\.join\(app\.getPath\('appData'\),DevelopmentPaths\.APP_NAME\)/);
});
test('explicit packaged profile binds app data, Chromium session, temporary files and logs before startup',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-explicit-profile-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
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
test('candidate launcher quotes an explicit profile argument and refuses to overwrite an old launcher',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-launcher-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const folder=path.join(root,'candidate with spaces'),exe=path.join(folder,'ExampleCharacterPet-win32-x64','ExampleCharacterPet.exe');fs.mkdirSync(path.dirname(exe),{recursive:true});fs.writeFileSync(exe,'fixture');
  const {create}=require('../tools/create-candidate-launcher.cts'),launcher=create(folder),bytes=fs.readFileSync(launcher,'utf8');
  assert.match(bytes,/"%~dp0ExampleCharacterPet-win32-x64\\ExampleCharacterPet\.exe" "--profile-root=%~dp0local-profile"/);
  assert.throws(()=>create(folder),{code:'EEXIST'});assert.equal(fs.readFileSync(launcher,'utf8'),bytes);
  const fallback=create(folder,{softwareRendering:true}),fallbackBytes=fs.readFileSync(fallback,'utf8');
  assert.match(fallbackBytes,/"--profile-root=%~dp0local-profile" "--software-rendering"/);
  assert.notEqual(fallback,launcher);assert.equal(fs.readFileSync(launcher,'utf8'),bytes);
});
