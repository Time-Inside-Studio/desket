// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const W=require('../../dist/runtime/platform/profile-writer.cjs');
test('process writer fails closed on contention and abandoned ownership, without deleting anything',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'profile-writer-'));t.after(()=>fs.rmdirSync(root));const calls=[];
  const native={create:()=>12,wait:()=>258,release:h=>calls.push(['release',h]),close:h=>calls.push(['close',h])};
  assert.throws(()=>W.acquire(root,{native}),/另一进程/);assert.deepEqual(calls,[['close',12]]);calls.length=0;
  native.wait=()=>0x80;assert.throws(()=>W.acquire(root,{native}),/异常退出/);assert.deepEqual(calls,[['release',12],['close',12]]);
  assert.deepEqual(fs.readdirSync(root),[]);
});
test('successful writer retains ownership until explicitly released exactly once',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'profile-writer-'));t.after(()=>fs.rmdirSync(root));let releases=0,closes=0;
  const lease=W.acquire(root,{native:{create:(_s,_o,name)=>{assert.equal(name,W.mutexName(root));return 13;},wait:()=>0,release:()=>releases++,close:()=>closes++}});
  assert.equal(releases,0);lease.close();lease.close();assert.equal(releases,1);assert.equal(closes,1);
});
test('ordinary writer reports readiness only after successful acquisition',{skip:process.platform!=='win32'},t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'profile-writer-'));let ready=0;
  const app={getPath:()=>root,desketProfileReady:()=>ready++};
  assert.throws(()=>W.ordinary(app,['--profile-root']),/资料目录参数无效/);
  assert.equal(ready,0);
  const lease=W.ordinary(app,['--profile-root='+root]);
  t.after(()=>{lease.close();fs.rmdirSync(root);});
  assert.equal(ready,1);
});
test('actual Windows mutex excludes another runtime process and releases on clean close',{skip:process.platform!=='win32'},async t=>{
  const {spawn}=require('node:child_process');const root=fs.mkdtempSync(path.join(os.tmpdir(),'profile-writer-'));t.after(()=>fs.rmdirSync(root));
  const lease=W.acquire(root);t.after(()=>lease.close());
  const script=`let notified=false;try{const w=require(${JSON.stringify(require.resolve('../../dist/runtime/platform/profile-writer.cjs'))}).ordinary({getPath:()=>process.argv[1],desketProfileReady:()=>{notified=true;}},['--profile-root='+process.argv[1]]);w.close();process.exit(notified?0:4);}catch{process.exit(notified?5:3);}`;
  const child=()=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,['-e',script,root],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},windowsHide:true,stdio:'ignore'});p.once('error',reject);p.once('exit',resolve);});
  assert.equal(await child(),3);lease.close();assert.equal(await child(),0);
});
