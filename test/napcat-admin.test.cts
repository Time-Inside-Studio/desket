// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {NapcatAdmin,adminURL}=require('../dist/runtime/napcat-admin.cjs');
function fixture(t,options={}){
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-napcat-')),file=path.join(folder,'admin.json');
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  fs.mkdirSync(path.join(folder,'napcat'));
  for(const name of ['napcat.bat','node.exe','index.js','napcat/napcat.mjs'])fs.writeFileSync(path.join(folder,name),'fixture only');
  return new NapcatAdmin({electron:{},file,folder,processes:async()=>[],checkURL:async()=>({reachable:false}),getBridgeStatus:async()=>({state:'offline'}),...options});
}
test('NapCat accepts only explicit loopback admin URLs without credentials or tokens',()=>{
  assert.equal(adminURL(),'http://127.0.0.1:6099/webui');
  for(const value of ['http://localhost:6099/webui','https://[::1]:6099/webui'])assert.equal(adminURL(value),value);
  for(const value of ['file:///secret','javascript:alert(1)','https://example.com/webui','http://127.0.0.1.evil.com','http://127.0.0.2:6099','http://127.0.0.1:6099/?token=secret','http://user:secret@localhost:6099','http://localhost:6099/#token=secret'])assert.throws(()=>adminURL(value));
});
test('browser and folder commands only use validated saved targets, never arbitrary renderer paths',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-napcat-')),file=path.join(folder,'admin.json'),calls=[];
  const electron={shell:{openExternal:async url=>calls.push(url),openPath:async target=>{calls.push(target);return '';}}};
  const manager=new NapcatAdmin({electron,file,folder});
  assert.equal(manager.status().downloaded,false);
  await assert.rejects(manager.command('folder'));assert.equal(calls.length,0);
  fs.writeFileSync(path.join(folder,'napcat.bat'),'@echo off');
  await manager.command('save',{url:'http://localhost:6100/webui'});
  await manager.command('open',{url:'https://evil.example'});
  await manager.command('folder',{path:'C:\\Windows'});
  assert.deepEqual(calls,['http://localhost:6100/webui',folder]);
  assert.equal(new NapcatAdmin({electron,file,folder}).status().url,'http://localhost:6100/webui');
  await assert.rejects(manager.command('save',{url:'http://localhost/?token=secret'}));
  assert.equal(manager.status().url,'http://localhost:6100/webui');
  await assert.rejects(manager.command('bounds'));await assert.rejects(manager.command('logout'));
});
test('unsafe saved URLs fall back to the local default without opening anything',()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-napcat-')),file=path.join(folder,'admin.json');
  fs.writeFileSync(file,JSON.stringify({url:'file:///secret'}));
  assert.equal(new NapcatAdmin({electron:{},file,folder}).status().url,'http://127.0.0.1:6099/webui');
});
test('process matching requires the configured Node executable and NapCat entry point',()=>{
  const {matchesProcess}=require('../dist/runtime/napcat-admin.cjs'),folder='C:\\NapCat';
  assert.equal(matchesProcess({ExecutablePath:'c:\\napcat\\node.exe',CommandLine:'"C:\\NapCat\\node.exe" "C:\\NapCat\\index.js"'},folder),true);
  assert.equal(matchesProcess({ExecutablePath:'C:\\other\\node.exe',CommandLine:'C:\\NapCat\\index.js'},folder),false);
  assert.equal(matchesProcess({ExecutablePath:'C:\\NapCat\\node.exe',CommandLine:'worker.js'},folder),false);
});
test('health distinguishes process, management page and authenticated bridge without secrets',async t=>{
  const manager=fixture(t,{processes:async()=>[{ExecutablePath:path.join(manager.folder,'node.exe'),CommandLine:'index.js'}],checkURL:async()=>({reachable:true,status:200}),getBridgeStatus:async()=>({state:'mismatch',bound:true,listening:true})});
  const result=await manager.command('check');assert.equal(result.process.state,'running');assert.equal(result.admin.reachable,true);assert.equal(result.bridge.state,'mismatch');
  assert.equal(JSON.stringify(result).includes('CommandLine'),false);assert.equal(JSON.stringify(result).includes('ExecutablePath'),false);
});
test('launch ignores renderer paths, uses fixed files and coalesces concurrent clicks',async t=>{
  const calls=[];let now=1000;
  const manager=fixture(t,{clock:()=>now,startProcess:async(folder,log)=>{calls.push({folder,log});return 42;}});
  const results=await Promise.all([manager.command('start',{folder:'C:\\Windows',args:['bad']}),manager.command('start')]);
  assert.equal(calls.length,1);assert.equal(calls[0].folder,manager.folder);assert.equal(calls[0].log,path.join(manager.folder,'napcat-launch.log'));assert.ok(results.every(r=>r.starting));
  await manager.command('start');assert.equal(calls.length,1);
  now+=30001;await manager.command('start');assert.equal(calls.length,2);
});
test('a running process or responding service prevents duplicate launch',async t=>{
  let launched=0;const manager=fixture(t,{startProcess:async()=>launched++,checkURL:async()=>({reachable:true})});
  assert.equal((await manager.command('start')).alreadyRunning,true);assert.equal(launched,0);
  manager.checkURL=async()=>({reachable:false});manager.processes=async()=>[{ExecutablePath:path.join(manager.folder,'node.exe'),CommandLine:'napcat.mjs'}];
  assert.equal((await manager.command('start')).alreadyRunning,true);assert.equal(launched,0);
  manager.processes=async()=>[];manager.getBridgeStatus=async()=>({state:'connected'});
  assert.equal((await manager.command('start')).alreadyRunning,true);assert.equal(launched,0);
});
test('failed process check is unknown, not stopped, and blocks unsafe duplicate launch',async t=>{
  const manager=fixture(t,{processes:async()=>{throw Error('access denied');}});
  assert.equal((await manager.command('check')).process.state,'unknown');
  await assert.rejects(manager.command('start'),/无法确认/);
});
test('missing entry files and failed spawn return errors without changing settings',async t=>{
  const manager=fixture(t,{startProcess:async()=>{throw Error('spawn failed');}});
  await assert.rejects(manager.command('start'),/spawn failed/);assert.equal(manager.launchUntil,0);
  fs.unlinkSync(path.join(manager.folder,'index.js'));await assert.rejects(manager.command('start'),/启动文件不完整/);
  assert.equal(fs.existsSync(manager.file),false);
});
test('overlapping checks share a process query and tolerate unavailable services',async t=>{
  let calls=0;const manager=fixture(t,{processes:async()=>{calls++;return [];},checkURL:async()=>{throw Error('offline');},getBridgeStatus:async()=>{throw Error('offline');}});
  const results=await Promise.all([manager.command('check'),manager.command('check')]);assert.equal(calls,1);assert.equal(results[0].admin.reachable,false);assert.equal(results[1].bridge.state,'offline');
});
test('management probe accepts a local auth response without following redirects',async t=>{
  const http=require('node:http'),{probe}=require('../dist/runtime/napcat-admin.cjs');let redirect=false;
  const server=http.createServer((req,res)=>{res.writeHead(redirect?302:401,redirect?{Location:'https://example.com'}:{}).end();});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const url='http://127.0.0.1:'+server.address().port+'/webui';assert.deepEqual(await probe(url),{reachable:true,status:401});
  redirect=true;assert.deepEqual(await probe(url),{reachable:true,status:302});
});
test('native launcher is detached and hidden, with fixed arguments and a local startup log',async t=>{
  const {EventEmitter}=require('node:events'),manager=fixture(t);let call,unref=false;
  t.mock.method(require('node:child_process'),'spawn',(file,args,options)=>{
    call={file,args,options};const child=new EventEmitter();child.pid=123;child.unref=()=>{unref=true;};queueMicrotask(()=>child.emit('spawn'));return child;
  });
  await manager.command('start',{args:['injected']});
  assert.equal(call.file,path.join(manager.folder,'node.exe'));assert.deepEqual(call.args,[path.join(manager.folder,'index.js')]);
  assert.equal(call.options.detached,true);assert.equal(call.options.windowsHide,true);assert.equal(call.options.shell,undefined);
  assert.equal(call.options.cwd,manager.folder);assert.equal(unref,true);assert.equal(fs.existsSync(path.join(manager.folder,'napcat-launch.log')),true);
});
test('restart restores only an enabled bound account and respects a persisted opt-out',async t=>{
  const calls=[],manager=fixture(t,{getBoundAccount:()=>'654321',startProcess:async(...args)=>calls.push(args)});
  await manager.restore();assert.equal(calls.length,1);assert.equal(calls[0][2],'654321');
  await manager.command('save',{autoStart:false});
  const restarted=new NapcatAdmin({electron:{},file:manager.file,folder:manager.folder,getBoundAccount:()=>'654321',startProcess:async()=>calls.push('unexpected')});
  assert.equal(restarted.status().autoStart,false);await restarted.restore();assert.equal(calls.length,1);
  await restarted.command('save',{url:'http://localhost:6100/webui'});assert.equal(restarted.status().autoStart,false);
  await assert.rejects(restarted.command('save',{autoStart:'true'}),/设置无效/);
});
test('automatic restore skips unbound or invalid accounts and surfaces startup failures',async t=>{
  let account='',launches=0;const manager=fixture(t,{getBoundAccount:()=>account,startProcess:async()=>launches++});
  for(account of ['', 'invalid --qq 123456', '1234'])await manager.restore();assert.equal(launches,0);
  account='654321';manager.startProcess=async()=>{throw Error('test startup failed');};
  await manager.restore();assert.equal(manager.status().startupError,'test startup failed');
  manager.startProcess=async()=>launches++;await manager.command('start');assert.equal(manager.status().startupError,'');assert.equal(launches,1);
});
test('quick login uses the bound account from main, ignoring renderer account overrides',async t=>{
  const {EventEmitter}=require('node:events'),manager=fixture(t,{getBoundAccount:()=>'654321'});let args;
  t.mock.method(require('node:child_process'),'spawn',(file,argv)=>{args=argv;const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child;});
  await manager.command('start',{account:'999999',args:['--qq','999999']});
  assert.deepEqual(args,[path.join(manager.folder,'index.js'),'--qq','654321']);
});
