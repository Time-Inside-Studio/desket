// @ts-nocheck — Existing JavaScript contracts need explicit types.
// P0b real-process gate. Can run under Node or as an actual Electron main script;
// owns only its child processes, loopback listener and explicitly named output.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const {PluginProcess}=require('../dist/runtime/platform/package-plugin-process.cjs');
async function verify(output){
 output=path.resolve(output);if(fs.existsSync(output))throw Error('Evidence directory already exists');fs.mkdirSync(output,{recursive:true});
 const report={runtime:{node:process.versions.node,electron:process.versions.electron||null},checks:[],children:[],networkHits:0,startedAt:new Date().toISOString()};
 const server=http.createServer((req,res)=>{report.networkHits++;res.end('loopback-only');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/blocked',live=new Set();
 const create=(source,options={})=>{const started=performance.now(),p=new PluginProcess({modules:{'payload/main.js':source,...options.modules},entrypoint:'payload/main.js',rpc:options.rpc,timeout:options.timeout||3000});live.add(p);const row={pid:p.child.pid,startedAt:new Date().toISOString()};report.children.push(row);p.exited.then(result=>{row.exit=result;row.durationMs=performance.now()-started;live.delete(p);});return p;};
 async function check(name,run){const started=performance.now();try{const detail=await run();report.checks.push({name,ok:true,durationMs:performance.now()-started,...(detail?{detail}:{})});}catch(error){report.checks.push({name,ok:false,reason:error.code||error.message});throw error;}}
 try{
  await check('SDK async bridge and package-relative ES modules',async()=>{
   const p=create('import {commands,state} from "@pet/sdk";import {add} from "./util.js";export function start(){commands.register("gate.read",async()=>add(await state.read("self"),2));}',{modules:{'payload/util.js':'export const add=(a,b)=>a+b;'},rpc:async(method,args)=>{assert.equal(method,'state.read');assert.equal(args.target,'self');return 40;}});
   try{await p.ready;assert.equal(await p.command('gate.read'),42);}finally{await p.stop();}
  });
  await check('native process filesystem DOM and network APIs absent even through Function constructors',async()=>{
   const source=`import {commands} from "@pet/sdk";export function start(){commands.register("gate.globals",()=>({direct:[typeof process,typeof require,typeof Buffer,typeof window,typeof document,typeof fetch,typeof WebSocket,typeof RTCPeerConnection,typeof XMLHttpRequest,typeof navigator],escape:Function("return typeof process")(),bridge:globalThis.__petBridge.constructor("return typeof require")()}));}`;
   const p=create(source);try{await p.ready;const result=await p.command('gate.globals');assert.deepEqual(result.direct,Array(10).fill('undefined'));assert.equal(result.escape,'undefined');assert.equal(result.bridge,'undefined');}finally{await p.close();}
  });
  await check('direct browser network attempts and unauthorized RPC never reach loopback',async()=>{
   const p=create(`import {commands,network} from "@pet/sdk";export function start(){commands.register("gate.network",async()=>{for(const name of ["fetch","WebSocket","RTCPeerConnection"]){try{globalThis[name](${JSON.stringify(url)});}catch{}}try{await network.request(${JSON.stringify(url)});}catch(error){return String(error);}return "bad";});}`);
   try{await p.ready;assert.match(await p.command('gate.network'),/pkg-permission-denied/);assert.equal(report.networkHits,0);}finally{await p.close();}
  });
  for(const specifier of ['node:fs','../../outside.js','https://example.invalid/remote.js'])await check('module denied: '+specifier,async()=>{
   const p=create('import '+JSON.stringify(specifier)+';export function start(){}');try{await assert.rejects(p.ready,/pkg-plugin-runtime/);}finally{await p.close();}
  });
  await check('CPU infinite loop is interrupted and the owned process exits',async()=>{
   const p=create('export function start(){while(true){}}');try{await assert.rejects(p.ready,/pkg-plugin-(runtime|timeout)/);}finally{await p.close();}
  });
  await check('unresolved initialization promise is terminated by wall-clock deadline',async()=>{
   const p=create('export async function start(){await new Promise(()=>{});}',{timeout:500});try{await assert.rejects(p.ready,/pkg-plugin-timeout/);}finally{await p.close();}
  });
  await check('memory and stack exhaustion do not enter the host process',async()=>{
   for(const source of ['export function start(){new ArrayBuffer(128*1024*1024);}','export function start(){function f(){f()}f();}']){const p=create(source);try{await assert.rejects(p.ready,/pkg-plugin-(runtime|timeout|exited)/);}finally{await p.close();}}
  });
  await check('promise microtask storm is bounded',async()=>{
   const p=create('export async function start(){function spin(){Promise.resolve().then(spin)}spin();await new Promise(()=>{});}');try{await assert.rejects(p.ready,/pkg-plugin-(runtime|timeout|exited)/);}finally{await p.close();}
  });
  await check('instances have independent globals and independent SDK authority',async()=>{
   const source='import {commands,state} from "@pet/sdk";globalThis.count=0;export function start(){commands.register("gate.owner",async()=>({owner:await state.read("self"),count:++globalThis.count}));}';
   const a=create(source,{rpc:async()=> 'one'}),b=create(source,{rpc:async()=> 'two'});try{await Promise.all([a.ready,b.ready]);assert.deepEqual(await a.command('gate.owner'),{owner:'one',count:1});assert.deepEqual(await b.command('gate.owner'),{owner:'two',count:1});}finally{await Promise.all([a.close(),b.close()]);}
  });
  await check('cold start command stop repeated without residual owned process',async()=>{
   const samples=[];for(let i=0;i<5;i++){const start=performance.now(),p=create('import {commands} from "@pet/sdk";export function start(){commands.register("gate.ping",()=>"ok");}');try{await p.ready;samples.push(performance.now()-start);assert.equal(await p.command('gate.ping'),'ok');}finally{await p.stop();}}
   return {samplesMs:samples,maxMs:Math.max(...samples),parentRssBytes:process.memoryUsage().rss};
  });
  report.ok=report.networkHits===0&&report.checks.every(c=>c.ok)&&report.children.every(c=>c.exit);assert.equal(report.ok,true);
 }catch(error){report.ok=false;throw error;}
 finally{for(const child of live)await child.close();await new Promise(resolve=>server.close(resolve));report.completedAt=new Date().toISOString();fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');}
 return report;
}
module.exports={verify};
if(require.main===module||process.versions.electron&&process.argv[1]&&path.resolve(process.argv[1])===__filename){
 const run=async()=>{try{const report=await verify(process.argv[2]);console.log('Plugin isolation: '+report.checks.length+' passed, network hits '+report.networkHits);if(process.versions.electron)require('electron').app.exit(0);}catch(error){console.error(error.code||error.message);if(process.versions.electron)require('electron').app.exit(1);else process.exitCode=1;}};
 if(process.versions.electron){const app=require('electron').app,session=path.resolve(process.argv[2]+'.runtime');fs.mkdirSync(session,{recursive:true});app.setPath('userData',session);app.setPath('sessionData',session);app.setPath('crashDumps',session);app.disableHardwareAcceleration();app.whenReady().then(run);}else run();
}
