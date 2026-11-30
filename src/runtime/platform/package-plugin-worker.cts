// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Trusted process wrapper. Only QuickJS/WASM evaluates package source; never
// eval/require/import it in this Node process or a browser JavaScript realm.
const path=require('node:path');
const {newQuickJSWASMModuleFromVariant}=require('quickjs-emscripten-core');
const variant={...require('@jitl/quickjs-wasmfile-release-sync').default,
 importModuleLoader:async()=>options=>require('@jitl/quickjs-wasmfile-release-sync/emscripten-module')({...options,wasmBinary:require('node:fs').readFileSync(require.resolve('@jitl/quickjs-wasmfile-release-sync/wasm'))})};
let vm,runtime,timer,deadline=0,jobs=0,seq=0,current=null,stopped=false;
const waiting=new Map();
const MAX_WIRE=16384;
const sdk=`
 const handlers=new Map(),taskHandlers=new Map(),providerHandlers=new Map(),interactionHandlers=new Map();
 const call=(method,args={})=>globalThis.__petBridge(method,JSON.stringify(args)).then(raw=>JSON.parse(raw));
 export const storage=Object.freeze({get:key=>call('storage.get',{key}),set:(key,value)=>call('storage.set',{key,value}),remove:key=>call('storage.remove',{key}),scopes:()=>call('storage.scopes'),scopedGet:(handle,key)=>call('storage.scopedGet',{handle,key}),scopedSet:(handle,key,value)=>call('storage.scopedSet',{handle,key,value}),scopedRemove:(handle,key)=>call('storage.scopedRemove',{handle,key})});
 export const settings=Object.freeze({get:()=>call('settings.get'),set:value=>call('settings.set',{value})});
 export const state=Object.freeze({read:target=>call('state.read',{target})});
 export const network=Object.freeze({request:(url,options={})=>call('network.request',{url,...options})});
 export const commands=Object.freeze({register:(id,handler)=>{if(typeof id!=='string'||typeof handler!=='function'||handlers.has(id))throw Error('invalid-command');handlers.set(id,handler);}});
 export const tasks=Object.freeze({register:(id,handler)=>{if(typeof id!=='string'||typeof handler!=='function'||taskHandlers.has(id))throw Error('invalid-task');taskHandlers.set(id,handler);}});
 export const providers=Object.freeze({register:(id,handler)=>{if(typeof id!=='string'||typeof handler!=='function'||providerHandlers.has(id))throw Error('invalid-provider');providerHandlers.set(id,handler);}});
 export const services=Object.freeze({call:(id,args={})=>call('service.call',{id,args})});
 export const interactions=Object.freeze({register:(id,handler)=>{if(typeof id!=='string'||typeof handler!=='function'||interactionHandlers.has(id))throw Error('invalid-interaction');interactionHandlers.set(id,handler);}});
 export const capabilities=Object.freeze({has:(permission,target)=>call('capabilities.has',{permission,target}),supports:feature=>call('capabilities.supports',{feature})});
 globalThis.__petDispatch=(id,args)=>{const handler=handlers.get(id);if(!handler)throw Error('command-unavailable');return handler(args);};
 globalThis.__petTaskDispatch=(id,input)=>{const handler=taskHandlers.get(id);if(!handler)throw Error('task-unavailable');return input===undefined?handler():handler(input);};
 globalThis.__petProviderDispatch=(id,args)=>{const handler=providerHandlers.get(id);if(!handler)throw Error('provider-unavailable');return handler(args);};
 globalThis.__petInteractionDispatch=(id,args)=>{const handler=interactionHandlers.get(id);if(!handler)throw Error('interaction-unavailable');return handler(args);};
`;
function send(value){if(process.connected)process.send(value);}
function finish(error,value){const op=current;if(!op)return;current=null;send({type:'result',id:op.id,...(error?{error:String(error).slice(0,200)}:{value})});}
function drain(){
 if(stopped||!runtime)return;
 if(current){deadline=Date.now()+100;const result=runtime.executePendingJobs(16);if(result.error){const message=vm.dump(result.error);result.error.dispose();finish(message?.message||'plugin-job-error');}
  else{jobs+=result.value;result.dispose();if(jobs>1000)finish('plugin-job-budget');}}
 if(!stopped)timer=setTimeout(drain,5);
}
async function evaluate(id,code){
 if(current){send({type:'result',id,error:'plugin-busy'});return;}
 current={id};jobs=0;deadline=Date.now()+100;
 try{
  const result=vm.evalCode(code,'host-operation.js');
  if(result.error){const error=vm.dump(result.error);result.error.dispose();finish(error?.message||'plugin-evaluation-error');return;}
  const handle=result.value;
  const settled=await vm.resolvePromise(handle);handle.dispose();
  if(settled.error){const error=vm.dump(settled.error);settled.error.dispose();finish(error?.message||'plugin-promise-error');}
  else{const value=vm.dump(settled.value);settled.value.dispose();const encoded=JSON.stringify(value===undefined?null:value);if(encoded.length>MAX_WIRE)finish('plugin-result-size');else finish(null,JSON.parse(encoded));}
 }catch(error){finish(error.message||'plugin-error');}
}
async function initialize(message){
 const modules=message.modules,entry=message.entrypoint;
 const QuickJS=await newQuickJSWASMModuleFromVariant(variant);runtime=QuickJS.newRuntime();runtime.setMemoryLimit(16*1024*1024);runtime.setMaxStackSize(512*1024);runtime.setInterruptHandler(()=>Date.now()>deadline);
 vm=runtime.newContext();
 runtime.setModuleLoader(name=>{if(name==='@pet/sdk')return sdk;if(!Object.hasOwn(modules,name))throw Error('plugin-module-denied');return modules[name];},(base,name)=>{
  if(name==='@pet/sdk')return name;
  if(!name.startsWith('./')&&!name.startsWith('../'))throw Error('plugin-module-denied');
  const normalized=path.posix.normalize(path.posix.join(path.posix.dirname(base),name));
  if(!normalized.startsWith('payload/')||!Object.hasOwn(modules,normalized))throw Error('plugin-module-denied');return normalized;
 });
 const bridge=vm.newFunction('__petBridge',(methodHandle,argsHandle)=>{
  const method=vm.getString(methodHandle),raw=vm.getString(argsHandle);
  if(raw.length>MAX_WIRE||waiting.size>=4)throw Error('plugin-rpc-limit');
  const promise=vm.newPromise(),id=++seq;waiting.set(id,promise);
  // This operation ID is supplied by the host-owned worker, not plugin code.
  send({type:'rpc',id,operationId:current?.id??null,method,args:raw});return promise.handle;
 });vm.setProp(vm.global,'__petBridge',bridge);bridge.dispose();
 // Use a host-created loader module; the normalizer accepts its one explicit
 // entry through a relative path. Arbitrary bare/native modules stay denied.
 deadline=Date.now()+100;
 const loaded=vm.evalCode(`import * as plugin from ${JSON.stringify('./'+entry)};globalThis.__petPlugin=plugin;`,'bootstrap.js',{type:'module'});
 if(loaded.error){const error=vm.dump(loaded.error);loaded.error.dispose();throw Error(error?.message||'plugin-load-error');}loaded.value.dispose();
 timer=setTimeout(drain,0);await evaluate(0,'globalThis.__petPlugin.start?.()');
}
process.on('message',message=>{
 if(!message||stopped)return;
 if(message.type==='init'){if(runtime)return;initialize(message).catch(error=>send({type:'result',id:0,error:error.message||'plugin-init-error'}));}
 else if(message.type==='rpc-result'){
  const promise=waiting.get(message.id);if(!promise)return;waiting.delete(message.id);
  const text=typeof message.raw==='string'&&message.raw.length<=MAX_WIRE?message.raw:'null';
  const handle=vm.newString(message.error||text);if(message.error)promise.reject(handle);else promise.resolve(handle);handle.dispose();promise.dispose();
 }else if(message.type==='command')evaluate(message.id,`globalThis.__petDispatch(${JSON.stringify(message.command)},${JSON.stringify(message.args||{})})`);
 else if(message.type==='task')evaluate(message.id,`globalThis.__petTaskDispatch(${JSON.stringify(message.task)}${message.input===undefined?'':','+JSON.stringify(message.input)})`);
 else if(message.type==='provider')evaluate(message.id,`globalThis.__petProviderDispatch(${JSON.stringify(message.provider)},${JSON.stringify(message.args)})`);
 else if(message.type==='interaction')evaluate(message.id,`globalThis.__petInteractionDispatch(${JSON.stringify(message.interaction)},${JSON.stringify(message.args)})`);
 else if(message.type==='stop')evaluate(message.id,'globalThis.__petPlugin.stop?.()');
 else if(message.type==='dispose'){
  stopped=true;clearTimeout(timer);for(const promise of waiting.values())promise.dispose();waiting.clear();
  try{vm?.dispose();runtime?.dispose();}finally{process.exit(0);}
 }
});
process.on('disconnect',()=>process.exit(0));
