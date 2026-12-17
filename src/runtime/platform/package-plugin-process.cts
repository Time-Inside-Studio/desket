// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path');
const {fork,spawn}=require('node:child_process');
const C=require('./package-contract.cjs');
class PluginProcess{
 constructor({modules,entrypoint,rpc=async()=>{throw C.fault('pkg-permission-denied');},timeout=3000,diagnostics,scope={}}){
  C.relative(entrypoint);C.need(Object.hasOwn(modules,entrypoint)&&Object.entries(modules).every(([name,source])=>{C.relative(name);return name.endsWith('.js')&&typeof source==='string'&&Buffer.byteLength(source)<=1024*1024;}),'pkg-plugin-source');
  C.need(Buffer.byteLength(JSON.stringify(modules))<=8*1024*1024,'pkg-plugin-source');
  this.pending=new Map();this.seq=0;this.rpc=rpc;this.timeout=timeout;this.closed=false;this.requests=[];this.inflight=0;this.diagnostics=diagnostics;this.scope=scope;
  const childOptions={windowsHide:true,serialization:'json',stdio:['ignore','ignore','ignore','ipc'],
    env:{SystemRoot:process.env.SystemRoot||'',TEMP:process.env.TEMP||'',TMP:process.env.TMP||''}};
  const host=globalThis[Symbol.for('desket.host')],standaloneRoot=globalThis[Symbol.for('desket.runtimeRoot')];
  this.child=host||standaloneRoot
    ?spawn(process.execPath,['--desket-plugin-worker'],{...childOptions,cwd:host?require('desket-host').app.getAppPath():standaloneRoot})
    :fork(path.join(__dirname,'package-plugin-worker.cjs'),[],{...childOptions,execPath:process.execPath,
      env:childOptions.env});
  this.log('plugin.worker.started',{status:'started'});
  this.exited=new Promise(resolve=>{this.child.once('exit',(code,signal)=>{const expected=this.closed||this.stopOperationId!=null;this.log('plugin.worker.exited',{level:expected?'info':'error',status:expected?'stopped':'failed',detached:true,details:{...(Number.isInteger(code)&&code>=0?{exitCode:code}:{}),...(signal?{reason:signal}:{})}});this.closed=true;for(const item of this.pending.values()){clearTimeout(item.timer);item.controller?.abort();item.reject(C.fault('pkg-plugin-exited'));}this.pending.clear();resolve({code,signal});});});
  this.child.on('error',error=>{this.log('plugin.worker.failed',{level:'error',status:'failed',detached:true,error});this.close().catch(()=>{});});
  this.child.on('message',message=>this.receive(message));
  this.ready=this.wait(0);void this.ready.then(()=>this.log('plugin.worker.ready'),()=>{});this.child.send({type:'init',modules,entrypoint});
 }
 log(code,options={}){this.diagnostics?.event(code,{module:'plugin',category:options.level==='error'?'error':'system',scope:this.scope,...options});}
 wait(id){return new Promise((resolve,reject)=>{const controller=new AbortController(),timer=setTimeout(()=>{this.log('plugin.worker.timeout',{level:'error',status:'failed',detached:true,details:{timeoutMs:this.timeout,count:id}});this.pending.delete(id);controller.abort();reject(C.fault('pkg-plugin-timeout'));this.close().catch(()=>{});},this.timeout);this.pending.set(id,{resolve,reject,timer,controller});});}
 async receive(message){
  if(this.closed||!message||typeof message!=='object')return;
  if(message.type==='result'){
   const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);clearTimeout(pending.timer);pending.controller.abort();
   if(message.error){this.log('plugin.call.failed',{level:'error',status:'failed',details:{reason:'worker-error'}});pending.reject(C.fault('pkg-plugin-runtime'));}else if(Buffer.byteLength(JSON.stringify(message.value??null))>16384){this.log('plugin.call.failed',{level:'error',status:'failed',details:{reason:'result-size'}});pending.reject(C.fault('pkg-plugin-result-size'));}else pending.resolve(message.value);
  }else if(message.type==='rpc'){
   const now=Date.now();this.requests=this.requests.filter(at=>now-at<1000);
   if(!Number.isInteger(message.id)||typeof message.method!=='string'||typeof message.args!=='string'||Buffer.byteLength(message.args)>16384||this.inflight>=4||this.requests.length>=32){this.close().catch(()=>{});return;}
   this.requests.push(now);this.inflight++;
   try{C.need(Number.isInteger(message.operationId)&&this.pending.has(message.operationId),'pkg-permission-denied');const args=C.parse(Buffer.from(message.args)),value=await this.rpc(message.method,args,{operationId:message.operationId}),raw=JSON.stringify(value??null);C.need(Buffer.byteLength(raw)<=16384,'pkg-plugin-rpc-size');if(!this.closed)this.child.send({type:'rpc-result',id:message.id,raw});}
   catch(error){this.log('plugin.rpc.failed',{level:'warn',status:'failed',details:{method:message.method},error});if(!this.closed)this.child.send({type:'rpc-result',id:message.id,error:typeof error.code==='string'&&error.code.startsWith('pkg-')?error.code:'pkg-plugin-rpc-failed'});}
   finally{this.inflight--;}
  }
 }
 async command(id,args={}){await this.ready;C.need(!this.closed,'pkg-plugin-exited');C.need(typeof id==='string'&&Buffer.byteLength(JSON.stringify(args))<=16384,'pkg-plugin-command');const seq=++this.seq,result=this.wait(seq);this.child.send({type:'command',id:seq,command:id,args});return result;}
 async task(id,input){await this.ready;C.need(!this.closed,'pkg-plugin-exited');C.need(typeof id==='string'&&(input===undefined||input&&typeof input==='object'&&Buffer.byteLength(JSON.stringify(input))<=1024),'pkg-plugin-task');const seq=++this.seq,result=this.wait(seq);this.child.send({type:'task',id:seq,task:id,...(input===undefined?{}:{input})});return result;}
 async provider(id,args,onStart){await this.ready;C.need(!this.closed,'pkg-plugin-exited');C.need(typeof id==='string'&&Buffer.byteLength(JSON.stringify(args))<=16384,'pkg-plugin-provider');const seq=++this.seq;onStart(seq);const result=this.wait(seq);this.child.send({type:'provider',id:seq,provider:id,args});return result;}
 async interaction(id,args,onStart){await this.ready;C.need(!this.closed,'pkg-plugin-exited');C.need(typeof id==='string'&&Buffer.byteLength(JSON.stringify(args))<=16384,'pkg-plugin-interaction');const seq=++this.seq;onStart(seq);const result=this.wait(seq);this.child.send({type:'interaction',id:seq,interaction:id,args});return result;}
 async stop(){if(this.closed)return this.exited;try{await this.ready;const id=++this.seq,result=this.wait(id);this.stopOperationId=id;this.child.send({type:'stop',id});await result;}catch(error){await this.close();throw error;}finally{this.stopOperationId=null;}return this.close();}
 async close(){if(this.closed)return this.exited;this.closed=true;for(const item of this.pending.values()){clearTimeout(item.timer);item.controller?.abort();item.reject(C.fault('pkg-plugin-exited'));}this.pending.clear();
  if(this.child.connected)this.child.send({type:'dispose'});const kill=setTimeout(()=>this.child.kill(),300);await this.exited;clearTimeout(kill);return this.exited;}
}
module.exports={PluginProcess};
