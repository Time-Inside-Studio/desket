// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Signed, disposable fixture tests the production network bridge in the EXE.
'use strict';
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 let connections=0;const server=net.createServer(socket=>{connections++;socket.destroy();});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const parent=path.dirname(fixture.project),source=path.join(parent,'network-probe-plugin'),origin='https://127.0.0.1:'+server.address().port;fs.mkdirSync(source);
  fs.writeFileSync(path.join(source,'main.js'),`import {commands,network} from '@pet/sdk';export function start(){commands.register('example.netprobe.test',async args=>{try{await network.request(args.url);return 'unexpected-success';}catch(e){return String(e);}});}`);
  const manifest={packageType:'function-plugin',packageId:'example.netprobe',publisherId:'example.author',version:'1.0.0',name:'网络边界测试',license:'MIT',host:'>=0.3.0-0 <0.4.0',sdk:'^0.1.0',dependencies:[],contentKind:'plugin',entrypoint:'payload/main.js',permissions:[{id:'network.request',purpose:'测试网络边界',required:true,origins:[origin]},{id:'ui.contribute',purpose:'测试命令',required:true}],contributions:[{id:'example.netprobe.test',kind:'command',title:'测试网络'}],data:{readMin:1,readMax:1,write:1}};
  const archive=path.join(parent,'network-probe.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
  await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
  await call('grant',{hash:record.contentHash,permissions:manifest.permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
  const command=url=>call('plugin-command',{hash:record.contentHash,command:'example.netprobe.test',args:{url}});
  check('signed plugin rejects a declared loopback address in the actual EXE',(await command(origin+'/'))==='pkg-network-address');
  check('signed plugin rejects an undeclared HTTPS origin in the actual EXE',(await command('https://example.invalid/'))==='pkg-network-origin');
  check('loopback listener received no connection',connections===0);
  view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
 }finally{await new Promise(resolve=>server.close(resolve));}
};
