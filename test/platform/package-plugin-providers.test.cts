// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs'),{PackagePluginHost}=require('../../dist/runtime/platform/package-plugin-host.cjs'),Author=require('../../dist/runtime/platform/package-author.cjs'),C=require('../../dist/runtime/platform/package-contract.cjs');
function fixture(t,options={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-provider-test-')),pair=crypto.generateKeyPairSync('ed25519'),registry=new PackageRegistry(path.join(root,'data'),{hostVersion:'0.3.0-preview.8'}),host=new PackagePluginHost(registry,options);
 host.addPublisher({keyId:'provider.test.key',publisherId:'test.author',publicKey:pair.publicKey.export({type:'spki',format:'pem'})});
 t.after(async()=>{await host.close().catch(()=>{});const base=fs.realpathSync(os.tmpdir()),real=fs.realpathSync(root),rel=path.relative(base,real);assert.ok(rel.startsWith('pet-provider-test-')&&!rel.includes(path.sep));fs.rmSync(real,{recursive:true,force:true});});
 return {root,pair,registry,host};
}
async function install(f,{id,permissions,contributions,dependencies=[],code}){
 const source=path.join(f.root,id);fs.mkdirSync(source);fs.writeFileSync(path.join(source,'main.js'),code);
 const manifest={packageType:'function-plugin',packageId:id,publisherId:'test.author',version:'1.0.0',name:id,license:'MIT',host:'*',sdk:'^0.4.0',dependencies,contentKind:'plugin',entrypoint:'payload/main.js',permissions:permissions.map(p=>({id:p,purpose:'测试',required:true})),contributions,data:{readMin:1,readMax:1,write:1}};
 const archive=path.join(f.root,id+'.petpkg');await Author.pack({source,manifest,output:archive,signing:{keyId:'provider.test.key',privateKey:f.pair.privateKey.export({format:'pem',type:'pkcs8'})}});
 await f.registry.install((await f.registry.preview([archive])).token);return f.registry.state.records.find(r=>r.manifest.packageId===id);
}
async function start(f,r,permissions,targets=[]){await f.host.grant(r.contentHash,{permissions,targets});await f.host.activate(r.contentHash,f.registry.state.generation);}
const dependency=[{packageType:'function-plugin',packageId:'test.provider',range:'1.0.0',optional:false}];
test('signed plugins call only active, authorized and locked providers',async t=>{
 const f=fixture(t),provider=await install(f,{id:'test.provider',permissions:['service.provide'],contributions:[{kind:'provider',id:'test.provider.echo',title:'回声'}],code:`import {providers} from '@pet/sdk';export function start(){providers.register('test.provider.echo',args=>({echo:args.text}));}`});
 await start(f,provider,['service.provide']);
 const consumer=await install(f,{id:'test.consumer',permissions:['service.call','ui.contribute'],dependencies:dependency,contributions:[{kind:'command',id:'test.consumer.call',title:'调用'}],code:`import {commands,services} from '@pet/sdk';export function start(){commands.register('test.consumer.call',args=>services.call('test.provider.echo',args));}`});
 await start(f,consumer,['service.call','ui.contribute']);assert.deepEqual(await f.host.command(consumer.contentHash,'test.consumer.call',{text:'hello'}),{echo:'hello'});
 const outsider=await install(f,{id:'test.outsider',permissions:['service.call','ui.contribute'],contributions:[{kind:'command',id:'test.outsider.call',title:'调用'}],code:`import {commands,services} from '@pet/sdk';export function start(){commands.register('test.outsider.call',async()=>{try{return await services.call('test.provider.echo',{})}catch(e){return String(e)}});}`});
 await start(f,outsider,['service.call','ui.contribute']);assert.equal(await f.host.command(outsider.contentHash,'test.outsider.call'), 'pkg-service-unavailable');
 await f.host.revoke(provider.contentHash);await assert.rejects(f.host.command(consumer.contentHash,'test.consumer.call',{text:'again'}),/pkg-plugin-runtime/);
});
test('caller completion cancels a provider operation and prevents its late write',async t=>{
 let callerGate,providerGate,callerReady,providerReady;const cr=new Promise(r=>callerReady=r),pr=new Promise(r=>providerReady=r);
 const f=fixture(t,{readState:target=>{if(target==='caller'){callerReady();return new Promise(r=>callerGate=r);}providerReady();return new Promise(r=>providerGate=r);}});
 const provider=await install(f,{id:'test.provider',permissions:['service.provide','state.read','storage.write','storage.read'],contributions:[{kind:'provider',id:'test.provider.echo',title:'回声'}],code:`import {providers,state,storage} from '@pet/sdk';export function start(){providers.register('test.provider.echo',async()=>{await state.read('provider');await storage.set('late','written');return 1});}`});
 await start(f,provider,['service.provide','state.read','storage.write','storage.read'],['provider']);
 const consumer=await install(f,{id:'test.consumer',permissions:['service.call','ui.contribute','state.read'],dependencies:dependency,contributions:[{kind:'command',id:'test.consumer.call',title:'调用'}],code:`import {commands,services,state} from '@pet/sdk';export function start(){commands.register('test.consumer.call',async()=>{services.call('test.provider.echo',{}).catch(()=>{});await state.read('caller');return 'done'});}`});
 await start(f,consumer,['service.call','ui.contribute','state.read'],['caller']);const running=f.host.command(consumer.contentHash,'test.consumer.call');await Promise.all([cr,pr]);
 await assert.rejects(f.host.rpc(f.host.live.get('function-plugin:test.consumer'),'service.call',{id:'test.provider.echo',args:{}}),/pkg-service-busy/);
 callerGate({});assert.equal(await running,'done');providerGate({});
 await new Promise(r=>setTimeout(r,80));const peer=f.host.live.get('function-plugin:test.provider');assert.equal(new Map(peer.data.entries).get('late'),undefined);
});
test('revoking a provider while it runs cancels the dependent call',async t=>{
 let started,finish;const ready=new Promise(r=>started=r),f=fixture(t,{readState:()=>{started();return new Promise(r=>finish=r);}});
 const provider=await install(f,{id:'test.provider',permissions:['service.provide','state.read'],contributions:[{kind:'provider',id:'test.provider.echo',title:'回声'}],code:`import {providers,state} from '@pet/sdk';export function start(){providers.register('test.provider.echo',async()=>{await state.read('provider');return 'late'});}`});
 await start(f,provider,['service.provide','state.read'],['provider']);
 const consumer=await install(f,{id:'test.consumer',permissions:['service.call','ui.contribute'],dependencies:dependency,contributions:[{kind:'command',id:'test.consumer.call',title:'调用'}],code:`import {commands,services} from '@pet/sdk';export function start(){commands.register('test.consumer.call',()=>services.call('test.provider.echo',{}));}`});
 await start(f,consumer,['service.call','ui.contribute']);const result=f.host.command(consumer.contentHash,'test.consumer.call').then(()=>null,e=>e);await ready;
 await f.host.revoke(provider.contentHash);finish({});assert.ok(await result);assert.equal(f.host.live.has('function-plugin:test.provider'),false);
});
test('provider declarations and caller permission require SDK 0.4',()=>{
 const m=structuredClone(require('../../docs/package-examples/counter/manifest.json'));m.packageFormatVersion=3;m.fileIndex={path:'files.json',sha256:'a'.repeat(64)};m.sdk='^0.4.0';m.permissions.push({id:'service.provide',purpose:'测试',required:true});m.contributions.push({kind:'provider',id:'example.counter.echo',title:'回声'});C.manifest(m);
 assert.throws(()=>C.compatible(m,{hostVersion:'0.3.0-preview.8',platform:'win32',sdkVersion:['0.3.0']}),/pkg-sdk-incompatible/);m.sdk='^0.3.0';assert.throws(()=>C.manifest(m),/pkg-contribution/);
});
