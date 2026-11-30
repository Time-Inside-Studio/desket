// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
'use strict';
// Owned diagnostic endpoints only; app-specific observation is recorded apart
// from the native mouse/keyboard evidence produced through computer-use.
async function targets(port){return fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(3000)}).then(r=>r.json());}
async function connect(url){
 const socket=new WebSocket(url),pending=new Map(),listeners=new Map();let serial=0;
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Owned CDP connect timeout')),5000);socket.onopen=()=>{clearTimeout(timer);resolve();};socket.onerror=error=>{clearTimeout(timer);reject(error);};});
 socket.onmessage=event=>{const message=JSON.parse(event.data),entry=pending.get(message.id);if(entry){pending.delete(message.id);clearTimeout(entry.timer);message.error?entry.reject(Error(message.error.message)):entry.resolve(message.result);}else if(message.method)for(const fn of listeners.get(message.method)||[])fn(message.params);};
 socket.onclose=()=>{for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(Error('Owned diagnostic target closed'));}pending.clear();};
 function send(method,params={}){return new Promise((resolve,reject)=>{if(socket.readyState!==WebSocket.OPEN)return reject(Error('Owned diagnostic target closed'));const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('Owned CDP timeout'));},30000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});}
 const clientId=require('node:crypto').randomUUID();let evaluation=0;
 return {send,on(method,fn){if(!listeners.has(method))listeners.set(method,[]);listeners.get(method).push(fn);},js:expression=>require('./m3-cdp-evaluate.cts')(send,expression,clientId+':'+(++evaluation)),close(){socket.close();}};
}
module.exports={targets,connect};
