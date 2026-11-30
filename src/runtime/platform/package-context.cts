// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path');
const contexts=new Map();
const key=root=>path.resolve(root).toLowerCase();
function register(root,service){contexts.set(key(root),service);return()=>{if(contexts.get(key(root))===service)contexts.delete(key(root));};}
function owned(root){return contexts.get(key(root));}
function libraries(root,{builtinRoot,settings}={}){
 const service=owned(root);if(service)return {library:service.library,content:service.content,manager:service.registry};
 const manager=require('./package-registry.cjs').snapshot(root),{ManagedCharacterLibrary,ManagedContentLibrary}=require('./package-library.cjs');
 const library=new ManagedCharacterLibrary(root,{builtinRoot},manager);return {manager,library,content:new ManagedContentLibrary({library,settings},manager)};
}
module.exports={register,owned,libraries};
