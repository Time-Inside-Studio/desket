// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const B=require('../dist/runtime/napcat-bundle.cjs'),{NapcatAdmin}=require('../dist/runtime/napcat-admin.cjs');
const archive=path.resolve(__dirname,'..',B.ARCHIVE);
function location(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-offline-install-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return {root,folder:path.join(root,'napcat-runtime','v'+B.VERSION)};}
test('offline installation is atomic, coalesced, recognized after restart and preserves existing configuration',async t=>{
  const {root,folder}=location(t),installer=new B.NapcatInstaller({archive,folder});let starts=0;
  const options={electron:{},file:path.join(root,'napcat-admin.json'),folder,installer,processes:async()=>[],checkURL:async()=>({reachable:false}),getBridgeStatus:async()=>({state:'offline'}),startProcess:async()=>{starts++;}};
  const manager=new NapcatAdmin(options);assert.equal(manager.status().ready,false);assert.equal(manager.status().bundled,true);
  const pending=manager.command('install',{archive:'arbitrary.zip',folder:'C:\\Windows'});
  await assert.rejects(manager.command('start'),/正在安装/);
  const [first,second]=await Promise.all([pending,manager.command('install')]);
  assert.equal(first.installed,true);assert.equal(second.folder,folder);assert.equal(first.installing,false);assert.equal(manager.status().ready,true);assert.equal(starts,0);
  assert.deepEqual(fs.readFileSync(path.join(folder,'napcat.bat')),Buffer.from('@echo off\nsetlocal\ncd /d "%~dp0" || exit /b 1\n"%~dp0node.exe" "%~dp0index.js" %*\nexit /b %errorlevel%\n'));
  const login=path.join(folder,'napcat/config/webui.json');fs.writeFileSync(login,'PRIVATE_INSTALL_SENTINEL');
  assert.equal((await manager.command('install')).alreadyInstalled,true);assert.equal(fs.readFileSync(login,'utf8'),'PRIVATE_INSTALL_SENTINEL');
  const restarted=new NapcatAdmin({...options,folder:B.selectFolder(folder,[])});assert.equal(restarted.status().ready,true);await restarted.command('start');assert.equal(starts,1);
  assert.deepEqual(require('../dist/runtime/data-backup.cjs').inventory(root).files,[]);
  assert.deepEqual(fs.readdirSync(path.dirname(folder)),['v'+B.VERSION]);
});
test('missing or corrupt bundles and incomplete targets leave existing files untouched',async t=>{
  const {root,folder}=location(t),bad=path.join(root,'bad.zip');fs.writeFileSync(bad,'bad data');
  await assert.rejects(new B.NapcatInstaller({archive:bad,folder}).install(),/校验失败/);assert.equal(fs.existsSync(folder),false);
  await assert.rejects(new B.NapcatInstaller({archive:path.join(root,'missing.zip'),folder}).install(),/未找到/);
  fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'saved.txt'),'KEEP');
  await assert.rejects(new B.NapcatInstaller({archive,folder}).install(),/未覆盖/);assert.equal(fs.readFileSync(path.join(folder,'saved.txt'),'utf8'),'KEEP');
});
test('extraction failure removes only its staging files and permits a later retry',async t=>{
  const {root,folder}=location(t);fs.writeFileSync(path.join(root,'state.json'),'KEEP');
  const original=fs.createWriteStream;let count=0;
  const mock=t.mock.method(fs,'createWriteStream',(...args)=>{if(++count===3)throw Error('simulated disk failure');return original(...args);});
  const installer=new B.NapcatInstaller({archive,folder});await assert.rejects(installer.install(),/解压失败/);mock.mock.restore();
  assert.equal(fs.existsSync(folder),false);assert.deepEqual(fs.readdirSync(path.dirname(folder)),[]);assert.equal(fs.readFileSync(path.join(root,'state.json'),'utf8'),'KEEP');
  assert.equal((await installer.install()).installed,true);
});
test('managed install selection prefers a complete managed folder and never replaces legacy installs',async t=>{
  const {root,folder}=location(t),legacy=path.join(root,'legacy');fs.mkdirSync(legacy);
  for(const file of B.REQUIRED){fs.mkdirSync(path.dirname(path.join(legacy,file)),{recursive:true});fs.writeFileSync(path.join(legacy,file),'fixture');}
  assert.equal(B.selectFolder(folder,[legacy]),legacy);let installs=0;
  const manager=new NapcatAdmin({electron:{},file:path.join(root,'settings.json'),folder:legacy,installer:{status:()=>({bundled:true}),install:async()=>{installs++;}}});
  assert.equal((await manager.command('install')).alreadyInstalled,true);assert.equal(installs,0);
  assert.equal(B.selectFolder(folder,[]),folder);
});
test('Windows archive paths, links and oversized entries are rejected',async()=>{
  for(const fileName of ['../x','/absolute','C:/x','a\\b','folder/../x','CON','a/file.','a/file ','a/x:ads'])assert.throws(()=>B.entryPath({fileName}),/路径/);
  assert.throws(()=>B.entryPath({fileName:'linked',externalFileAttributes:0xa000<<16}),/不支持/);
  assert.throws(()=>B.entryPath({fileName:'big',uncompressedSize:300*1024*1024}),/不支持/);
});

test('case-insensitive duplicate ZIP names cannot pass archive validation',async t=>{
  const {root}=location(t),zip=path.join(root,'duplicate.zip');
  const result=require('node:child_process').spawnSync('python',['-c','import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("dir/File.txt","first"); z.writestr("dir/file.txt","second"); z.close()',zip]);
  assert.equal(result.status,0);await assert.rejects(B.walkArchive(fs.readFileSync(zip),async()=>{}),/检查或解压失败/);
});

test('installation refuses a directory junction instead of writing outside its managed parent',async t=>{
  const {root,folder}=location(t),other=path.join(root,'outside');fs.mkdirSync(other);
  fs.symlinkSync(other,path.dirname(folder),'junction');
  await assert.rejects(new B.NapcatInstaller({archive,folder}).install(),/目录链接/);assert.deepEqual(fs.readdirSync(other),[]);
});
