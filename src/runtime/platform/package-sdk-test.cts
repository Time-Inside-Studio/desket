'use strict';
// Offline SDK harness: use the same package contract, signed installation,
// permissions and QuickJS worker as production, with disposable state only.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),Author=require('./package-author.cjs'),Project=require('./package-project.cjs');
const {PackageRegistry}=require('./package-registry.cjs'),{PackagePluginHost}=require('./package-plugin-host.cjs');
const {createWorldCoordinator}=require('./world-coordinator.cjs');
async function testInteraction(host,record,id,participants){
 const world=createWorldCoordinator({autoTick:false}),turns=[];
 try{
  for(const [index,p] of participants.entries()){
   const row={name:p.name,characterId:p.characterId,bounds:{x:40+index*200,y:200,width:140,height:180},shape:{x:20,y:20,width:80,height:100},area:{x:0,y:0,width:1200,height:600},displayId:'simulated',visible:true,enabled:true,busy:false,locked:false,dragging:false,sleeping:false};
   world.register(p.instanceId,{read:()=>row,apply:()=>{},say:async({text,source})=>{C.need(source==='world-plugin-interaction','pkg-sdk-test-interaction-failed');turns.push({instanceId:p.instanceId,text});return {status:'presented'};}});
  }
  const started=await host.startInteraction(record.contentHash,id,participants.map(p=>p.instanceId),world),deadline=Date.now()+10000;
  while(world.sessions.has(started.sessionId)&&Date.now()<deadline){world.tick();await new Promise(resolve=>setTimeout(resolve,10));}
  const result=world.history.find(row=>row.id===started.sessionId);
  C.need(result?.phase==='completed'&&world.locks.size===0,'pkg-sdk-test-interaction-failed');
  return {status:'completed',simulated:true,turns};
 }finally{world.close();}
}
async function run({projectFile,permissions=[],targets=[],storageTargets=[],dependencies=[],command,task,interaction,participants,args={}}){
 const pattern=require('./package-plugin-scopes.cjs').targetPattern,validScopes=items=>Array.isArray(items)&&items.length<=32&&new Set(items).size===items.length&&items.every(t=>typeof t==='string'&&pattern.test(t));
 C.need([command,task,interaction].filter(Boolean).length<=1&&Array.isArray(permissions)&&Array.isArray(targets)&&validScopes(storageTargets)&&Array.isArray(dependencies)&&dependencies.length<=8,'pkg-sdk-test-input');
 C.need(args&&typeof args==='object'&&!Array.isArray(args)&&Buffer.byteLength(JSON.stringify(args))<=16384,'pkg-sdk-test-input');
 C.need(interaction?Array.isArray(participants)&&participants.length>=2&&participants.length<=4&&new Set(participants.map(p=>p?.instanceId)).size===participants.length&&participants.every(p=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===3&&typeof p.instanceId==='string'&&p.instanceId.length>0&&p.instanceId.length<=100&&!/[\x00-\x1f\x7f]/.test(p.instanceId)&&typeof p.characterId==='string'&&/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(p.characterId)&&p.characterId.length<=140&&typeof p.name==='string'&&p.name.trim().length>0&&[...p.name].length<=80&&!/[\x00-\x1f\x7f]/.test(p.name)):participants===undefined,'pkg-sdk-test-input');
 const project=Project.project(projectFile),projects=[{project,permissions,targets,storageTargets}];
 for(const item of dependencies){C.need(item&&typeof item==='object'&&!Array.isArray(item)&&typeof item.project==='string'&&Array.isArray(item.permissions)&&Array.isArray(item.targets)&&validScopes(item.storageTargets||[])&&Object.keys(item).every(k=>['project','permissions','targets','storageTargets'].includes(k)),'pkg-sdk-test-input');projects.push({project:Project.project(item.project),permissions:item.permissions,targets:item.targets,storageTargets:item.storageTargets||[]});}
 C.need(projects.every(x=>x.project.manifest.packageType==='function-plugin')&&new Set(projects.map(x=>x.project.manifest.packageId)).size===projects.length,'pkg-sdk-test-input');
 const tempRoot=fs.realpathSync(os.tmpdir()),folder=fs.mkdtempSync(path.join(tempRoot,'pet-sdk-test-'));let host;
 try{
  const registry=new PackageRegistry(path.join(folder,'profile'),{hostVersion:require('../../../package.json').version});
  const simulatedScopes=[...new Set(projects.flatMap(item=>item.storageTargets))].map(target=>({target,label:'Simulated '+target,generation:'synthetic-test'}));C.need(simulatedScopes.length<=256,'pkg-sdk-test-input');
  host=new PackagePluginHost(registry,{scopeCatalogue:()=>simulatedScopes,readState:async target=>({simulated:true,target}),fetchImpl:async()=>{throw C.fault('pkg-sdk-test-offline');},setTimer:()=>({unref(){}}),clearTimer:()=>{}});
  const publishers=new Map(),archives=[];
  for(const [index,item] of projects.entries()){
   const publisher=item.project.manifest.publisherId;let signer=publishers.get(publisher);
   if(!signer){const pair=crypto.generateKeyPairSync('ed25519');signer={keyId:'sdk.test.key'+publishers.size,privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})};publishers.set(publisher,signer);host.addPublisher({keyId:signer.keyId,publisherId:publisher,publicKey:pair.publicKey.export({format:'pem',type:'spki'})});}
   const archive=path.join(folder,'fixture-'+index+'.petpkg');await Author.pack({source:item.project.source,manifest:item.project.manifest,output:archive,signing:signer});archives.push(archive);
  }
  await registry.install((await registry.preview(archives)).token);const record=registry.state.records.find(r=>r.manifest.packageId===project.manifest.packageId);C.need(record,'pkg-sdk-test-input');
  const byHash=new Map(registry.state.records.map(r=>[r.contentHash,r])),byId=new Map(projects.map(x=>[x.project.manifest.packageId,x])),ordered=[],visited=new Set(),visiting=new Set();
  function visit(r){if(visited.has(r.contentHash))return;C.need(!visiting.has(r.contentHash),'pkg-dependency-cycle');visiting.add(r.contentHash);for(const lock of r.locks){C.need(lock.packageType==='function-plugin'&&byHash.has(lock.sha256),'pkg-sdk-test-input');visit(byHash.get(lock.sha256));}visiting.delete(r.contentHash);visited.add(r.contentHash);ordered.push(r);}
  visit(record);C.need(visited.size===projects.length,'pkg-sdk-test-unused-dependency');
  for(const r of ordered){const grant=byId.get(r.manifest.packageId);await host.grant(r.contentHash,{permissions:grant.permissions,targets:grant.targets,storageTargets:grant.storageTargets});await host.activate(r.contentHash,registry.state.generation);}
  let result=null;if(command)result=await host.command(record.contentHash,command,args);if(task)result=await host.runTask(host.live.get(C.key(record.manifest)),task);if(interaction)result=await testInteraction(host,record,interaction,participants);
  return {ok:true,offline:true,packageId:record.manifest.packageId,operation:command?'command':task?'task':interaction?'interaction':'start',result};
 }finally{
  try{await host?.close();}finally{
   // Only the directory this invocation created may be removed.
   const resolved=fs.realpathSync(folder),relative=path.relative(tempRoot,resolved);
   C.need(relative.startsWith('pet-sdk-test-')&&!relative.includes(path.sep)&&!path.isAbsolute(relative),'pkg-sdk-test-cleanup');
   fs.rmSync(resolved,{recursive:true,force:true});
  }
 }
}
module.exports={run};
