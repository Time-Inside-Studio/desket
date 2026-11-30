// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Test-only child. The parent supplies an isolated registry and kills this
// process at one of the two publication boundaries.
const path=require('node:path'),fs=require('node:fs');
const {PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs');
const {PackagePluginHost}=require('../../dist/runtime/platform/package-plugin-host.cjs');
const [root,hash,target,phase]=process.argv.slice(2);
const rows=[{target:'platform',label:'平台',generation:'run'}, {target:'character:test.role',label:'角色',generation:'run'}, {target:'profile:11111111-1111-4111-8111-111111111111',label:'档案',generation:'run'}];
async function main(){
 const registry=new PackageRegistry(root,{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry,{scopeCatalogue:()=>rows});
 await host.restore();const command=args=>host.command(hash,'test.plugin.scoped',args),handles=await command({op:'list'}),index=rows.findIndex(row=>row.target===target);
 if(index<0||!handles[index])throw Error('missing test scope');
 const io=require('../../dist/runtime/platform/package-files.cjs').fs,rename=io.renameSync;
 io.renameSync=function(from,to){
  if(path.basename(String(to))!=='store.json')return rename.apply(this,arguments);
  if(phase==='after')rename.apply(this,arguments);
  fs.writeSync(1,'REACHED\n');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);
 };
 await command({op:'set',handle:handles[index].handle,value:'after'});
 throw Error('publication hook did not block');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
