// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs');
const {PluginProcess}=require('./package-plugin-process.cjs');
const ID=/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
class PackagePluginHost{
 memoryWorkers(){
  return [...this.live.values()].flatMap(({record,process})=>process?.child.pid&&!process.closed?[{pid:process.child.pid,name:record.manifest.packageId}]:[]);
 }
 constructor(registry,{readState=async()=>null,scopeCatalogue=()=>[],fetchImpl=null,setTimer=setTimeout,clearTimer=clearTimeout,now=Date.now}={}){
  this.registry=registry;this.readState=readState;this.scopeCatalogue=scopeCatalogue;this.fetch=fetchImpl;this.setTimer=setTimer;this.clearTimer=clearTimer;this.now=now;this.live=new Map();this.grants=new Map();this.grantEpoch=new Map();this.grantChanging=new Set();this.revoked=new Set();this.errors=new Map();this.closed=false;this.closingHost=false;this.backgroundRestarts=new Set();
  this.trustFile=path.join(registry.root,'trust.json');this.grantsFile=path.join(registry.root,'grants.json');
  if(P.fs.existsSync(this.trustFile)){
   const data=C.parse(P.read(this.trustFile));C.need(data.format==='pet-package-manager-trust'&&data.version===1&&Array.isArray(data.keys)&&Array.isArray(data.revoked),'pkg-trust-damaged');
   for(const key of data.keys)this.acceptKey(key);for(const key of data.revoked){C.need(ID.test(key),'pkg-trust-damaged');this.registry.options.revokedKeyIds.add(key);}
  }
  if(P.fs.existsSync(this.grantsFile)){
   const data=C.parse(P.read(this.grantsFile));C.need(data.format==='pet-package-manager-grant'&&data.version===1&&Array.isArray(data.entries)&&data.entries.length<=2048,'pkg-grants-damaged');
   for(const grant of data.entries){C.need(/^[a-f0-9]{64}$/.test(grant.contentHash)&&!this.grants.has(grant.contentHash)&&Array.isArray(grant.permissions)&&grant.permissions.length<=9&&new Set(grant.permissions).size===grant.permissions.length&&grant.permissions.every(p=>['state.read','storage.read','storage.write','ui.contribute','network.request','task.run','service.call','service.provide','interaction.handle'].includes(p))&&Array.isArray(grant.targets)&&grant.targets.length<=32&&new Set(grant.targets).size===grant.targets.length&&grant.targets.every(t=>typeof t==='string'&&t.length>0&&t.length<=160)&&(grant.storageTargets===undefined||Array.isArray(grant.storageTargets)&&grant.storageTargets.length<=32&&new Set(grant.storageTargets).size===grant.storageTargets.length&&grant.storageTargets.every(t=>typeof t==='string'&&t.length>0&&t.length<=160)),'pkg-grants-damaged');this.grants.set(grant.contentHash,grant);}
  }
 }
 acceptKey(key){
  C.need(key&&ID.test(key.keyId)&&ID.test(key.publisherId)&&typeof key.publicKey==='string'&&!key.publicKey.includes('PRIVATE KEY'),'pkg-public-key');
  let publicKey;try{publicKey=crypto.createPublicKey(key.publicKey);C.need(publicKey.asymmetricKeyType==='ed25519','pkg-public-key');}catch{throw C.fault('pkg-public-key');}
  const old=this.registry.options.trustedKeys.get(key.keyId),oldKey=old&&(old.publicKey?.type==='public'?old.publicKey:crypto.createPublicKey(old.publicKey));C.need(!old||old.publisherId===key.publisherId&&oldKey.export({format:'der',type:'spki'}).equals(publicKey.export({format:'der',type:'spki'})),'pkg-key-conflict');
  if (old) return;
  this.registry.options.trustedKeys.set(key.keyId,{publisherId:key.publisherId,publicKey:publicKey.export({format:'pem',type:'spki'})});
 }
 saveTrust(){const keys=[...this.registry.options.trustedKeys].filter(([,key]) => !key.expiresAt).map(([keyId,key])=>({keyId,publisherId:key.publisherId,publicKey:typeof key.publicKey==='string'?key.publicKey:key.publicKey.export({format:'pem',type:'spki'})}));P.atomic(this.trustFile,C.bytes({format:'pet-package-manager-trust',version:1,keys,revoked:[...this.registry.options.revokedKeyIds]}));}
 addPublisher(key){const previous=new Map(this.registry.options.trustedKeys);try{this.acceptKey(key);C.need(!this.registry.options.revokedKeyIds.has(key.keyId),'pkg-publisher-revoked');this.saveTrust();}catch(error){this.registry.options.trustedKeys=previous;throw error;}return {ok:true,keyId:key.keyId};}
 acceptPublishers(keys) {
  const previous = new Map(this.registry.options.trustedKeys);
  try {
   for (const key of keys) {
    C.need(!this.registry.options.revokedKeyIds.has(key.keyId), 'pkg-publisher-revoked');
    this.acceptKey(key);
   }
   this.saveTrust();
  } catch (error) {
   this.registry.options.trustedKeys = previous;
   throw error;
  }
  return () => {
   this.registry.options.trustedKeys = previous;
   this.saveTrust();
  };
 }
 async revokePublisher(keyId){
  C.need(this.registry.options.trustedKeys.has(keyId),'pkg-publisher-missing');this.registry.options.revokedKeyIds.add(keyId);
  let saveError;try{this.saveTrust();}catch(error){saveError=error;}
  for(const [key,context]of this.live)if(context.record.trust.keyId===keyId){await this.closeContext(context);if(this.live.get(key)===context)this.live.delete(key);}
  if(saveError)throw saveError;return {ok:true};
 }
 record(hash){const record=this.registry.state.records.find(r=>r.contentHash===hash&&r.manifest.packageType==='function-plugin');C.need(record,'pkg-plugin-not-installed');return record;}
 saveGrants(){P.atomic(this.grantsFile,C.bytes({format:'pet-package-manager-grant',version:1,entries:[...this.grants.values()]}));}
 async grant(hash,{permissions=[],targets=[],storageTargets=[]}={}){
  this.registry.load();const record=this.record(hash),allowed=new Set(record.manifest.permissions.map(p=>p.id));
  C.need(Array.isArray(permissions)&&new Set(permissions).size===permissions.length&&permissions.every(p=>allowed.has(p))&&Array.isArray(targets)&&targets.length<=32&&targets.every(t=>typeof t==='string'&&t.length>0&&t.length<=160)&&Array.isArray(storageTargets)&&storageTargets.length<=32&&storageTargets.every(t=>typeof t==='string'&&t.length>0&&t.length<=160),'pkg-grant');
  C.need(!this.grantChanging.has(hash),'pkg-permission-changing');this.grantChanging.add(hash);this.grantEpoch.set(hash,(this.grantEpoch.get(hash)||0)+1);
  try{const old=this.grants.get(hash),context=this.live.get(C.key(record.manifest));let saveError;
   this.grants.set(hash,{contentHash:hash,permissions:[...permissions],targets:[...new Set(targets)],...(storageTargets.length?{storageTargets:[...new Set(storageTargets)]}:{})});try{this.saveGrants();}catch(error){if(old)this.grants.set(hash,old);else this.grants.delete(hash);saveError=error;}
   if(context?.record.contentHash===hash){await this.closeContext(context);if(this.live.get(C.key(record.manifest))===context)this.live.delete(C.key(record.manifest));}
   if(saveError)throw saveError;this.revoked.delete(hash);return {ok:true};
  }finally{this.grantChanging.delete(hash);}
 }
 async revoke(hash){
  const record=this.record(hash),context=this.live.get(C.key(record.manifest));C.need(!this.grantChanging.has(hash),'pkg-permission-changing');this.grantChanging.add(hash);this.grantEpoch.set(hash,(this.grantEpoch.get(hash)||0)+1);this.revoked.add(hash);
  try{this.grants.delete(hash);let saveError;try{this.saveGrants();}catch(error){saveError=error;}
   if(context?.record.contentHash===hash){await this.closeContext(context);if(this.live.get(C.key(record.manifest))===context)this.live.delete(C.key(record.manifest));}
   if(saveError)throw saveError;this.revoked.delete(hash);return {ok:true};
  }finally{this.grantChanging.delete(hash);}
 }
 authority(record){
  C.need(!this.closed&&!this.revoked.has(record.contentHash)&&!this.grantChanging.has(record.contentHash),'pkg-permission-denied');
  C.need(record.trust.status==='trusted'&&this.registry.options.trustedKeys.has(record.trust.keyId)&&!this.registry.options.revokedKeyIds.has(record.trust.keyId),'pkg-untrusted-publisher');
  const signer = this.registry.options.trustedKeys.get(record.trust.keyId);
  C.need((!signer.expiresAt || signer.expiresAt > Date.now()) && (!signer.scopes || signer.scopes.includes('plugin')), 'pkg-untrusted-publisher');
  const grant=this.grants.get(record.contentHash);C.need(grant,'pkg-permission-required');C.need(grant.permissions.every(id=>record.manifest.permissions.some(p=>p.id===id)),'pkg-grants-damaged');
  for(const p of record.manifest.permissions)C.need(!p.required||grant.permissions.includes(p.id),'pkg-permission-required');return grant;
 }
 sameAuthority(record,grant,epoch){C.need(!this.closingHost&&this.grantEpoch.get(record.contentHash)===epoch&&this.authority(record)===grant,'pkg-permission-changed');}
 dataFile(reference){C.need(UUID.test(reference),'pkg-plugin-data-reference');return path.join(this.registry.root,'plugin-data',reference,'store.json');}
 loadData(record,reference){
  if(!reference)return {format:'pet-package-manager-plugin-data',version:1,dataVersion:record.manifest.data.write,entries:[],settings:{}};
  const data=C.parse(P.read(this.dataFile(reference)));C.need(data.format==='pet-package-manager-plugin-data'&&data.version===1&&Array.isArray(data.entries)&&data.entries.length<=128&&data.settings&&typeof data.settings==='object','pkg-plugin-data-damaged');
  if(data.scopedEntries!==undefined){const seen=new Set(),pattern=require('./package-plugin-scopes.cjs').targetPattern;C.need(Array.isArray(data.scopedEntries)&&data.scopedEntries.length<=256,'pkg-plugin-data-damaged');for(const row of data.scopedEntries){C.need(Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&pattern.test(row[0])&&!row[0].startsWith('world:')&&!seen.has(row[0])&&Array.isArray(row[1])&&row[1].length<=128,'pkg-plugin-data-damaged');seen.add(row[0]);const keys=new Set();for(const item of row[1]){C.need(Array.isArray(item)&&item.length===2&&typeof item[0]==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(item[0])&&!['__proto__','prototype','constructor'].includes(item[0])&&!keys.has(item[0])&&Buffer.byteLength(JSON.stringify(item[1]))<=8192,'pkg-plugin-data-damaged');keys.add(item[0]);}}}
  C.need(data.dataVersion>=record.manifest.data.readMin&&data.dataVersion<=record.manifest.data.readMax,'pkg-data-incompatible');data.dataVersion=record.manifest.data.write;return data;
 }
 checkContext(context,permission,meta={}){const grant=this.authority(context.record),stopCall=context.closing&&Number.isInteger(meta.operationId)&&meta.operationId===context.process?.stopOperationId&&!context.stopAbort?.signal.aborted;
  const operationValid=!Number.isInteger(meta.operationId)||context.process?.pending.has(meta.operationId);
  const sessionValid=[context.providerSession,context.interactionSession].every(s=>!s||s.operationId!==meta.operationId||!s.signal.aborted);
  C.need(operationValid&&sessionValid&&!context.stopped&&(!context.abort.signal.aborted||stopCall)&&(permission===null||grant.permissions.includes(permission)),'pkg-permission-denied');return grant;}
 persist(context){
  const raw=C.bytes(context.data);C.need(raw.length+(context.worldData?C.bytes([...context.worldData]).length:0)<=128*1024,'pkg-plugin-storage-quota');
  if(!context.trial){const file=this.dataFile(context.reference);P.directory(path.dirname(file));P.atomic(file,raw);}
 }
 async rpc(context,method,args,meta={}){
  C.need(args&&typeof args==='object'&&!Array.isArray(args),'pkg-plugin-rpc');
  if(method==='capabilities.supports'){
   this.checkContext(context,null,meta);C.need(args.feature==='storage.scoped'&&Object.keys(args).length===1,'pkg-capability-query');
   const semver=require('semver'),supported=this.registry.options.sdkVersion;return (Array.isArray(supported)?supported:[supported]).some(v=>semver.gte(v,'0.10.0')&&semver.satisfies(v,context.record.manifest.sdk,{includePrerelease:true}));
  }
  if(method==='capabilities.has'){
   const grant=this.checkContext(context,null,meta),known=C.schemas.manifest.properties.permissions.items.properties.id.enum;
   const semver=require('semver'),supported=this.registry.options.sdkVersion;C.need((Array.isArray(supported)?supported:[supported]).some(v=>semver.gte(v,'0.6.0')&&semver.satisfies(v,context.record.manifest.sdk,{includePrerelease:true}))&&Object.keys(args).every(k=>k==='permission'||k==='target')&&known.includes(args.permission),'pkg-capability-query');
   C.need(args.target===undefined||typeof args.target==='string'&&args.target.length>0&&args.target.length<=200&&['state.read','interaction.handle','network.request'].includes(args.permission),'pkg-capability-query');
   if(!grant.permissions.includes(args.permission))return false;
   if(args.target===undefined)return true;
   if(args.permission==='network.request')return context.record.manifest.permissions.find(p=>p.id==='network.request')?.origins?.includes(args.target)||false;
   if(args.permission==='interaction.handle'&&!args.target.startsWith('character:'))return false;
   return grant.targets.includes(args.target);
  }
  if(method==='storage.scopes'||['storage.scopedGet','storage.scopedSet','storage.scopedRemove'].includes(method)){
   const semver=require('semver'),supported=this.registry.options.sdkVersion;
   C.need((Array.isArray(supported)?supported:[supported]).some(v=>semver.gte(v,'0.10.0')&&semver.satisfies(v,context.record.manifest.sdk,{includePrerelease:true})),'pkg-sdk-incompatible');
   const permission=method==='storage.scopedGet'?'storage.read':method==='storage.scopedSet'||method==='storage.scopedRemove'?'storage.write':null;
   const grant=this.checkContext(context,permission,meta);
   if(method==='storage.scopes'){C.need(grant.permissions.includes('storage.read')||grant.permissions.includes('storage.write'),'pkg-permission-denied');return context.scopeHandles.list(grant.storageTargets||[]);}
   const target=context.scopeHandles.resolve(args.handle,grant.storageTargets||[]);
   C.need(typeof args.key==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(args.key)&&!['__proto__','prototype','constructor'].includes(args.key),'pkg-plugin-storage-key');
   const transient=target.startsWith('world:'),rows=new Map(transient?context.worldData:context.data.scopedEntries||[]),entries=new Map(rows.get(target)||[]);
   if(method==='storage.scopedGet')return entries.has(args.key)?structuredClone(entries.get(args.key)):null;
   if(method==='storage.scopedRemove')entries.delete(args.key);else{const raw=JSON.stringify(args.value);C.need(typeof raw==='string'&&Buffer.byteLength(raw)<=8192,'pkg-plugin-storage-value');entries.set(args.key,JSON.parse(raw));}
   C.need(entries.size<=128,'pkg-plugin-storage-quota');if(entries.size)rows.set(target,[...entries]);else rows.delete(target);C.need(rows.size<=256,'pkg-plugin-storage-quota');
   const before=context.data.scopedEntries;if(!transient)context.data.scopedEntries=[...rows];
   try{C.need(C.bytes(context.data).length+C.bytes([...transient?rows:context.worldData]).length<=128*1024,'pkg-plugin-storage-quota');if(!transient)this.persist(context);else context.worldData=rows;}
   catch(error){if(!transient){if(before===undefined)delete context.data.scopedEntries;else context.data.scopedEntries=before;}throw error;}return {ok:true};
  }
  if(['storage.get','storage.set','storage.remove'].includes(method)){
   this.checkContext(context,method==='storage.get'?'storage.read':'storage.write',meta);
   C.need(typeof args.key==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(args.key)&&!['__proto__','prototype','constructor'].includes(args.key),'pkg-plugin-storage-key');
   const entries=new Map(context.data.entries);
   if(method==='storage.get')return entries.has(args.key)?entries.get(args.key):null;
   const before=structuredClone(context.data);
   if(method==='storage.remove')entries.delete(args.key);else entries.set(args.key,structuredClone(args.value));
   C.need(entries.size<=128,'pkg-plugin-storage-quota');context.data.entries=[...entries];try{this.persist(context);}catch(error){context.data=before;throw error;}return {ok:true};
  }
  if(method==='settings.get'){this.checkContext(context,'storage.read',meta);return structuredClone(context.data.settings);}
  if(method==='settings.set'){
   this.checkContext(context,'storage.write',meta);C.need(args.value&&typeof args.value==='object'&&!Array.isArray(args.value),'pkg-plugin-settings');const before=context.data.settings;context.data.settings=structuredClone(args.value);try{this.persist(context);}catch(error){context.data.settings=before;throw error;}context.settingsRevision++;return {ok:true};
  }
  if(method==='state.read'){
   const grant=this.checkContext(context,'state.read',meta);C.need(typeof args.target==='string'&&grant.targets.includes(args.target),'pkg-target-denied');const result=await this.readState(args.target,{packageId:context.record.manifest.packageId,publisherId:context.record.manifest.publisherId});this.checkContext(context,'state.read',meta);return result;
  }
  if(method==='service.call')return this.callService(context,args,meta);
  if(method==='network.request'){
   this.checkContext(context,'network.request',meta);C.need(!context.trial,'pkg-trial-network-denied');
   let url;try{url=new URL(args.url);}catch{throw C.fault('pkg-network-origin');}
   const permission=context.record.manifest.permissions.find(p=>p.id==='network.request');
   C.need(url.protocol==='https:'&&!url.username&&!url.password&&permission.origins?.includes(url.origin),'pkg-network-origin');
   C.need(args.method===undefined||['GET','POST','PUT','DELETE','PATCH','HEAD'].includes(args.method),'pkg-network-method');
   C.need(args.body===undefined||typeof args.body==='string'&&Buffer.byteLength(args.body)<=8192,'pkg-network-body');
   const headers={};for(const [key,value]of Object.entries(args.headers||{})){C.need(/^(?:accept|content-type|authorization|x-[a-z0-9-]+)$/i.test(key)&&typeof value==='string'&&value.length<=1024&&!/[\r\n]/.test(value),'pkg-network-header');headers[key]=value;}
   const scope=[context.providerSession,context.interactionSession].find(s=>s&&s.operationId===meta.operationId);
   const requestSignal=context.closing?context.stopAbort.signal:scope?scope.signal:context.abort.signal;
   const operationSignal=context.process?.pending.get(meta.operationId)?.controller?.signal;
   const options={method:args.method||'GET',headers,body:args.body,redirect:'manual',credentials:'omit',signal:AbortSignal.any([requestSignal,...(operationSignal?[operationSignal]:[]),AbortSignal.timeout(5000)])};
   if(!this.fetch){const response=await require('./package-plugin-network.cjs').request(url.href,options);this.checkContext(context,'network.request',meta);return response;}
   // Injected transports are for trusted host tests; production always uses
   // the address-checked TLS transport above.
   const response=await this.fetch(url.href,options);
   C.need(response.status<300||response.status>=400,'pkg-network-redirect');let bytes=0;const chunks=[];
   try{if(response.body)for await(const chunk of response.body){bytes+=chunk.length;C.need(bytes<=8192,'pkg-network-size');chunks.push(Buffer.from(chunk));}}catch(error){await response.body?.cancel().catch(()=>{});throw error;}
   this.checkContext(context,'network.request',meta);return {status:response.status,contentType:response.headers.get('content-type'),body:Buffer.concat(chunks).toString('utf8')};
  }
  throw C.fault('pkg-plugin-method');
 }
 async callService(context,args,meta){
  this.checkContext(context,'service.call',meta);const key=C.key(context.record.manifest);
  C.need(!context.trial&&!context.closing&&this.live.get(key)===context&&typeof args.id==='string'&&args.args&&typeof args.args==='object'&&!Array.isArray(args.args),'pkg-service-unavailable');
  let peer;
  for(const lock of context.record.locks){if(lock.packageType!=='function-plugin')continue;const candidate=this.live.get(C.key(lock));
   if(candidate?.record.contentHash===lock.sha256&&candidate.record.manifest.contributions?.some(c=>c.kind==='provider'&&c.id===args.id)){C.need(!peer,'pkg-service-unavailable');peer=candidate;}}
  C.need(peer&&peer!==context&&!peer.trial&&!peer.closing&&!peer.process.closed&&this.registry.state.active[C.key(peer.record.manifest)]===peer.record.contentHash,'pkg-service-unavailable');
  this.checkContext(peer,'service.provide');C.need(!peer.providerBusy&&!peer.taskBusy&&!peer.interactionBusy&&!peer.process.pending.size,'pkg-service-busy');peer.providerBusy=true;
  const scope=[context.providerSession,context.interactionSession].find(s=>s&&s.operationId===meta.operationId),parentSignal=scope?scope.signal:context.abort.signal;
  const operationSignal=context.process?.pending.get(meta.operationId)?.controller?.signal;
  const signal=AbortSignal.any([parentSignal,context.abort.signal,peer.abort.signal,...(operationSignal?[operationSignal]:[])]);let operationId;
  try{
   const result=await peer.process.provider(args.id,args.args,id=>{C.need(!signal.aborted&&!context.closing&&!peer.closing,'pkg-service-unavailable');operationId=id;peer.providerSession={operationId:id,signal};});
   this.checkContext(context,'service.call',meta);this.checkContext(peer,'service.provide');
   C.need(!signal.aborted&&!context.closing&&!peer.closing&&this.live.get(key)===context&&this.live.get(C.key(peer.record.manifest))===peer&&this.registry.state.active[C.key(peer.record.manifest)]===peer.record.contentHash,'pkg-service-unavailable');return result;
  }finally{if(peer.providerSession&&peer.providerSession.operationId===operationId)peer.providerSession=null;peer.providerBusy=false;}
 }
 async lockedDependencies(record,state){
  const external=record.locks.length?await this.registry.available():[];
  for(const lock of record.locks){const dependency=state.records.find(r=>r.contentHash===lock.sha256)||external.find(r=>r.contentHash===lock.sha256);
   C.need(dependency&&C.key(dependency.manifest)===C.key(lock)&&dependency.manifest.version===lock.version&&dependency.manifest.publisherId===lock.publisherId,'pkg-dependency-missing');
   if(!dependency.external)await this.registry.verifyObject(dependency);
   if(lock.packageType==='function-plugin')C.need(state.active[C.key(lock)]===lock.sha256,'pkg-dependency-inactive');
  }
 }
 async spawn(record,{reference,trial}){
  this.authority(record);C.compatible(record.manifest,this.registry.options);C.need(trial||reference,'pkg-plugin-data-reference');await this.lockedDependencies(record,this.registry.state);const root=await this.registry.verifyObject(record),modules={};
  for(const row of record.index)if(row.path.endsWith('.js'))modules[row.path]=P.read(path.join(root,row.path),1024*1024).toString('utf8');
  const context={record,reference,trial,data:this.loadData(record,reference),abort:new AbortController(),stopAbort:new AbortController(),stopped:false,taskTimers:new Map(),taskBusy:false,settingsEpoch:crypto.randomUUID(),settingsRevision:0,scopeHandles:new(require('./package-plugin-scopes.cjs').ScopeHandles)(this.scopeCatalogue),worldData:new Map()};
  context.process=new PluginProcess({entrypoint:record.manifest.entrypoint,modules,rpc:(method,args,meta)=>this.rpc(context,method,args,meta),diagnostics:this.registry.diagnostics,scope:{packageId:record.manifest.packageId,packageVersion:record.manifest.version}});
  try{await context.process.ready;return context;}catch(error){await this.closeContext(context);throw error;}
 }
 async closeContext(context,{graceful=false}={}){
  // Existing operations lose authority immediately; the host-bound stop
  // operation retains its own signal for the SDK 0.1 cleanup hook.
  context.closing=true;context.scopeHandles?.close();for(const timer of context.taskTimers?.values()||[])this.clearTimer(timer);context.taskTimers?.clear();context.abort.abort();
  if(!graceful){context.stopped=true;context.stopAbort?.abort();}
  // A task or provider cannot execute the stop hook concurrently in this
  // single-operation worker; terminate rather than leave a dead live entry.
  try{if(graceful&&!context.taskBusy&&!context.providerBusy&&!context.interactionBusy)await context.process.stop();else await context.process.close();}
  finally{context.stopped=true;context.abort.abort();context.stopAbort?.abort();}
 }
 publishContext(key,context){
  this.live.set(key,context);
  // A worker can exit independently of the host (including on timeout).
  // Revoke its pending host work and timers, but never remove a replacement.
  context.process.exited.then(()=>{
   if(context.closing||this.live.get(key)!==context)return;
   context.stopped=true;context.abort.abort();context.stopAbort.abort();
   for(const timer of context.taskTimers.values())this.clearTimer(timer);
   context.taskTimers.clear();this.live.delete(key);this.errors.set(key,'pkg-plugin-exited');
  });
 }
 async activate(hash,generation){
  let candidate,old,oldReference,oldClosed=false;const record=this.record(hash),key=C.key(record.manifest),grant=this.authority(record),epoch=this.grantEpoch.get(hash);
  try{
   const result=await this.registry.mutate(generation,async next=>{
    old=next.records.find(r=>r.contentHash===next.active[key]);oldReference=next.pluginData?.[key];
    C.need(!this.registry.inUse(record).length,'pkg-in-use');
    if(old&&old.contentHash!==hash)C.need(!require('./package-dependencies.cjs').dependents(next.records.filter(r=>next.active[C.key(r.manifest)]===r.contentHash),old.manifest).length,'pkg-required-by-active');
    await this.lockedDependencies(record,next);
    const previous=this.live.get(key);if(previous){await this.closeContext(previous,{graceful:true});this.live.delete(key);oldClosed=true;}
    candidate=await this.spawn(record,{reference:oldReference,trial:true});this.sameAuthority(record,grant,epoch);const reference=crypto.randomUUID(),file=this.dataFile(reference);P.directory(path.dirname(file));P.writeNew(file,C.bytes(candidate.data),{cleanupOnFailure:true});candidate.reference=reference;
    C.need(!next.pluginDataOwners?.[key]||next.pluginDataOwners[key]===record.manifest.publisherId,'pkg-publisher-conflict');next.pluginData={...next.pluginData,[key]:reference};next.pluginDataOwners={...next.pluginDataOwners,[key]:record.manifest.publisherId};next.active[key]=hash;
   });
   this.sameAuthority(record,grant,epoch);candidate.trial=false;this.publishContext(key,candidate);this.errors.delete(key);this.startTasks(candidate);return result;
  }catch(error){
   this.registry.load();
   if(candidate&&this.registry.state.active[key]===hash&&this.registry.state.pluginData?.[key]===candidate.reference){try{this.sameAuthority(record,grant,epoch);}catch{await this.closeContext(candidate);this.errors.set(key,'pkg-permission-changed');throw C.fault('pkg-plugin-committed-recovery-required');}candidate.trial=false;this.publishContext(key,candidate);throw C.fault('pkg-plugin-committed-recovery-required');}
   if(candidate)await this.closeContext(candidate);
   if(oldClosed&&old){let restored;try{const oldGrant=this.authority(old),oldEpoch=this.grantEpoch.get(old.contentHash);restored=await this.spawn(old,{reference:oldReference,trial:false});this.sameAuthority(old,oldGrant,oldEpoch);C.need(!this.live.has(key)&&this.registry.state.active[key]===old.contentHash&&this.registry.state.pluginData?.[key]===oldReference,'pkg-plugin-restore-failed');this.publishContext(key,restored);this.startTasks(restored);}catch(restore){if(restored)await this.closeContext(restored);this.errors.set(key,restore.code||'pkg-plugin-restore-failed');}}
   throw error;
  }
 }
 async deactivate(hash,generation){
  const record=this.record(hash),key=C.key(record.manifest);
  return this.registry.mutate(generation,async next=>{
   C.need(!require('./package-dependencies.cjs').dependents(next.records.filter(r=>next.active[C.key(r.manifest)]===r.contentHash),record.manifest).length,'pkg-required-by-active');
   const context=this.live.get(key);if(context){await this.closeContext(context,{graceful:true});this.live.delete(key);}if(next.active[key]===hash)delete next.active[key];
  });
 }
 async preemptTask(context){
  const record=context.record,key=C.key(record.manifest),reference=context.reference,grant=this.authority(record),epoch=this.grantEpoch.get(record.contentHash);let replacement;
  try{
   await this.closeContext(context);
   C.need(!this.closed&&!this.closingHost&&this.live.get(key)===context&&this.registry.state.active[key]===record.contentHash&&this.registry.state.pluginData?.[key]===reference,'pkg-command-unavailable');
   this.sameAuthority(record,grant,epoch);replacement=await this.spawn(record,{reference,trial:false});
   C.need(!this.closed&&!this.closingHost&&this.live.get(key)===context&&this.registry.state.active[key]===record.contentHash&&this.registry.state.pluginData?.[key]===reference,'pkg-command-unavailable');
   this.sameAuthority(record,grant,epoch);C.need(!replacement.process.closed,'pkg-plugin-exited');
   this.publishContext(key,replacement);this.errors.delete(key);this.startTasks(replacement);return replacement;
  }catch(error){
   if(replacement)await this.closeContext(replacement);
   if(this.live.get(key)===context){this.live.delete(key);this.errors.set(key,error.code||'pkg-plugin-restore-failed');}
   throw error;
  }
 }
 async command(hash,id,args={}){
  const record=this.record(hash);let context=this.live.get(C.key(record.manifest));this.checkContext(context||{record,stopped:true,abort:new AbortController()},'ui.contribute');
  const contribution=record.manifest.contributions?.find(c=>(c.kind==='command'||c.kind==='menu')&&c.id===id);
  C.need(!context?.closing&&context?.record.contentHash===hash&&contribution,'pkg-command-unavailable');
  const command=contribution.kind==='menu'?contribution.command:contribution.id;
  C.need(record.manifest.contributions.some(c=>c.kind==='command'&&c.id===command),'pkg-command-unavailable');
  if(context.taskBusy)context=await this.preemptTask(context);
  const result=await context.process.command(command,args);
  this.checkContext(context,'ui.contribute');C.need(!context.closing&&this.live.get(C.key(record.manifest))===context,'pkg-command-unavailable');return result;
 }
 async startInteraction(hash,id,instanceIds,world){
  const record=this.record(hash),key=C.key(record.manifest);let context=this.live.get(key);
  let grant=this.checkContext(context||{record,stopped:true,abort:new AbortController()},'interaction.handle');
  C.need(context.record.contentHash===hash&&!context.closing&&record.manifest.contributions?.some(c=>c.kind==='interaction'&&c.id===id),'pkg-interaction-unavailable');
  C.need(Array.isArray(instanceIds)&&instanceIds.length>=2&&instanceIds.length<=4&&new Set(instanceIds).size===instanceIds.length&&instanceIds.every(v=>typeof v==='string'),'pkg-interaction-target');
  C.need(world&&typeof world.read==='function'&&typeof world.reserveExternal==='function'&&typeof world.now==='function'&&world.sessions instanceof Map&&world.locks instanceof Map,'pkg-interaction-unavailable');
  const authorizedRows=()=>{const rows=instanceIds.map(i=>world.read(i));C.need(rows.every(r=>r&&typeof r.characterId==='string'&&typeof r.name==='string'&&grant.targets.includes('character:'+r.characterId)),'pkg-target-denied');return rows;};
  authorizedRows();
  if(context.taskBusy){context=await this.preemptTask(context);grant=this.checkContext(context,'interaction.handle');}
  C.need(!context.providerBusy&&!context.interactionBusy&&!context.process.pending.size,'pkg-interaction-busy');
  const rows=authorizedRows();
  const session=world.reserveExternal({id:crypto.randomUUID(),instanceIds,signal:context.abort.signal,deadline:world.now()+90000,kind:'greet'});session.externalPlugin=true;
  context.interactionBusy=true;
  const interrupted=()=>{if(context.interactionBusy&&!context.closing&&!this.closingHost&&this.live.get(key)===context){const restart=this.preemptTask(context);this.backgroundRestarts.add(restart);void restart.catch(()=>{}).finally(()=>this.backgroundRestarts.delete(restart));}};
  session.controller.signal.addEventListener('abort',interrupted,{once:true});
  void (async()=>{
   try{
    const input={participants:rows.map(r=>({instanceId:r.id,characterId:r.characterId,name:r.name}))};
    const value=await context.process.interaction(id,input,operationId=>{C.need(!session.controller.signal.aborted,'pkg-interaction-unavailable');context.interactionSession={operationId,signal:session.controller.signal};});
    this.checkContext(context,'interaction.handle');C.need(!context.closing&&this.live.get(key)===context&&!session.controller.signal.aborted&&world.sessions.get(session.id)===session,'pkg-interaction-unavailable');
    C.need(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===1&&Array.isArray(value.turns)&&value.turns.length>=1&&value.turns.length<=8,'pkg-interaction-result');
    C.need(value.turns.every(t=>t&&typeof t==='object'&&!Array.isArray(t)&&Object.keys(t).length===2&&instanceIds.includes(t.instanceId)&&typeof t.text==='string'&&t.text.trim().length>0&&[...t.text].length<=160&&!/[\x00-\x1f\x7f]/.test(t.text)),'pkg-interaction-result');
    C.need(instanceIds.every(i=>{const row=world.read(i),expected=session.expected.get(i);return row&&expected&&row.visible&&row.enabled&&!row.busy&&!row.sleeping&&!row.locked&&!row.dragging&&row.generation===expected.generation&&row.revision===expected.revision&&world.locks.get(i)===session.id;}),'pkg-interaction-unavailable');
    session.turns=value.turns.map(t=>({id:t.instanceId,text:t.text.trim(),source:'world-plugin-interaction'}));session.phase='speaking';world.changed();
   }catch{
    session.controller.signal.removeEventListener('abort',interrupted);
    if(world.sessions.get(session.id)===session)world.finish(session,session.controller.signal.aborted?'cancelled':'failed','插件互动未完成');
   }finally{session.controller.signal.removeEventListener('abort',interrupted);context.interactionSession=null;context.interactionBusy=false;}
  })();
  return {ok:true,sessionId:session.id};
 }
 settingsContext(hash,id,write=false){
  const record=this.record(hash),context=this.live.get(C.key(record.manifest));
  this.checkContext(context||{record,stopped:true,abort:new AbortController()},'ui.contribute');
  this.checkContext(context,'storage.read');if(write)this.checkContext(context,'storage.write');
  const group=record.manifest.contributions?.find(c=>c.kind==='settings'&&c.id===id&&c.fields);
  C.need(group&&!context.closing&&!context.process.closed&&context.record.contentHash===hash,'pkg-plugin-settings-unavailable');return {context,group};
 }
 settingsRead(hash,id){
  const {context,group}=this.settingsContext(hash,id),values={},invalidKeys=[];
  for(const field of group.fields){const v=context.data.settings[field.key];if(Object.hasOwn(context.data.settings,field.key)&&!C.settingValue(field,v))invalidKeys.push(field.key);values[field.key]=C.settingValue(field,v)?v:field.default;}
  return {id,fields:group.fields,values,invalidKeys,revision:context.settingsEpoch+':'+context.settingsRevision};
 }
 settingsSave(hash,id,revision,values){
  const {context,group}=this.settingsContext(hash,id,true);
  C.need(revision===context.settingsEpoch+':'+context.settingsRevision,'pkg-plugin-settings-conflict');
  C.need(values&&typeof values==='object'&&!Array.isArray(values)&&Object.keys(values).length===group.fields.length&&group.fields.every(f=>Object.hasOwn(values,f.key)&&C.settingValue(f,values[f.key])),'pkg-plugin-settings');
  const before=context.data.settings;context.data.settings={...before,...values};try{this.persist(context);}catch(error){context.data.settings=before;throw error;}context.settingsRevision++;
  return this.settingsRead(hash,id);
 }
 startTasks(context){
  const grant=this.authority(context.record);if(!grant.permissions.includes('task.run'))return;
  for(const task of context.record.manifest.contributions||[])if(task.kind==='task')try{this.scheduleTask(context,task);}catch(error){this.errors.set(C.key(context.record.manifest),error.code||'pkg-task-schedule-failed');}
 }
 taskSchedule(context,task){
  const S=require('./package-task-schedule.cjs'),rows=context.data.taskSchedules;
  C.need(rows===undefined||Array.isArray(rows)&&rows.length<=8,'pkg-task-schedule-damaged');
  if(rows)for(const row of rows){C.need(row&&typeof row.id==='string'&&/^[a-f0-9]{64}$/.test(row.contentHash)&&['contentHash,id,intervalMs,nextDue','contentHash,id,intervalMs,nextDue,retry'].includes(Object.keys(row).sort().join(',')),'pkg-task-schedule-damaged');S.validate({intervalMs:row.intervalMs,nextDue:row.nextDue,...(row.retry===undefined?{}:{retry:row.retry})});}
  C.need(!rows||new Set(rows.map(r=>r.id)).size===rows.length,'pkg-task-schedule-damaged');
  const found=rows?.find(r=>r.id===task.id);if(found&&found.contentHash===context.record.contentHash&&found.intervalMs===task.intervalMs){C.need(!found.retry||task.retry&&found.retry.attempt<=task.retry.maxAttempts,'pkg-task-schedule-damaged');return {intervalMs:found.intervalMs,nextDue:found.nextDue,...(found.retry?{retry:found.retry}:{})};}
  const initial=S.next(this.now(),task.intervalMs);this.saveTaskSchedule(context,task,initial);return initial;
 }
 saveTaskSchedule(context,task,row){
  const before=context.data.taskSchedules;context.data.taskSchedules=[...(before||[]).filter(r=>r.id!==task.id&&context.record.manifest.contributions.some(c=>c.kind==='task'&&c.schedule==='persistent'&&c.id===r.id)),{id:task.id,contentHash:context.record.contentHash,...row}];
  try{this.persist(context);}catch(error){if(before===undefined)delete context.data.taskSchedules;else context.data.taskSchedules=before;throw C.fault('pkg-task-schedule-failed',{cause:error.code||'io'});}
 }
 scheduleTask(context,task){
  if(context.closing||context.stopped||context.process.closed||context.trial||this.live.get(C.key(context.record.manifest))!==context)return;
  const S=require('./package-task-schedule.cjs'),persistent=task.schedule==='persistent',row=persistent?this.taskSchedule(context,task):null,delay=persistent?S.delay(row,this.now()):task.intervalMs;
  const timer=this.setTimer(()=>{context.taskTimers.delete(task.id);void (async()=>{let rearm=false,input;try{
   this.checkContext(context,'task.run');C.need(!context.closing&&this.live.get(C.key(context.record.manifest))===context,'pkg-task-unavailable');rearm=true;
   if(persistent){if(context.taskBusy||context.providerBusy||context.interactionBusy||context.process.pending.size){this.scheduleTaskRetry(context,task);rearm=false;return;}let claimed;try{const current=this.taskSchedule(context,task);if(current.retry){input=S.claimRetry(current,this.now(),value=>this.saveTaskSchedule(context,task,value));claimed=!!input;}else{claimed=S.claim(current,this.now(),value=>this.saveTaskSchedule(context,task,value));if(claimed&&task.retry)input={runId:crypto.randomUUID(),attempt:1};}}catch(error){rearm=false;throw error;}if(!claimed)return;}
   await this.runTask(context,task.id,input);
  }catch(error){const key=C.key(context.record.manifest);if(!context.closing&&this.live.get(key)===context){this.errors.set(key,error.code||'pkg-task-failed');if(task.retry&&input&&input.attempt<task.retry.maxAttempts&&error.code==='pkg-plugin-runtime')try{this.saveTaskSchedule(context,task,S.retry(this.taskSchedule(context,task),input,this.now(),task.retry));}catch(saveError){rearm=false;this.errors.set(key,saveError.code||'pkg-task-schedule-failed');}}}finally{if(rearm)try{this.scheduleTask(context,task);}catch(error){this.errors.set(C.key(context.record.manifest),error.code||'pkg-task-schedule-failed');}}})();},delay);
  timer?.unref?.();context.taskTimers.set(task.id,timer);
 }
 scheduleTaskRetry(context,task){const timer=this.setTimer(()=>{context.taskTimers.delete(task.id);try{this.scheduleTask(context,task);}catch(error){if(!context.closing)this.errors.set(C.key(context.record.manifest),error.code||'pkg-task-schedule-failed');}},1000);timer?.unref?.();context.taskTimers.set(task.id,timer);}
 async runTask(context,id,invocation,diagnosticWrapped=false){
  if(this.registry.diagnostics&&!diagnosticWrapped)return this.registry.diagnostics.operation('task','plugin-task',()=>this.runTask(context,id,invocation,true),{traceId:crypto.randomUUID(),packageId:context.record.manifest.packageId,packageVersion:context.record.manifest.version});
  const key=C.key(context.record.manifest);this.checkContext(context,'task.run');
  C.need(!context.trial&&!context.closing&&this.live.get(key)===context&&context.record.manifest.contributions?.some(c=>c.kind==='task'&&c.id===id),'pkg-task-unavailable');
  if(context.taskBusy||context.providerBusy||context.interactionBusy||context.process.pending.size){this.registry.diagnostics?.event('task.skipped',{module:'task',category:'business',status:'cancelled',details:{reason:'busy',kind:id}});return {status:'busy'};}
  context.taskBusy=true;
  const semver=require('semver'),supported=this.registry.options.sdkVersion,input=(Array.isArray(supported)?supported:[supported]).some(v=>semver.gte(v,'0.8.0')&&semver.satisfies(v,context.record.manifest.sdk,{includePrerelease:true}))?(invocation||{runId:crypto.randomUUID(),attempt:1}):undefined;
  try{await context.process.task(id,input);this.checkContext(context,'task.run');C.need(!context.closing&&this.live.get(key)===context,'pkg-task-unavailable');this.registry.diagnostics?.event('task.completed',{module:'task',category:'business',details:{kind:id}});return {status:'completed'};}
  catch(error){this.registry.diagnostics?.event('task.failed',{module:'task',category:'error',level:'error',status:'failed',details:{kind:id},error});throw error;}
  finally{context.taskBusy=false;}
 }
 async restore(){
  this.registry.load();const ordered=[],done=new Set(),visiting=new Set(),active=this.registry.state.records.filter(r=>r.manifest.packageType==='function-plugin'&&this.registry.state.active[C.key(r.manifest)]===r.contentHash);
  const visit=record=>{const key=C.key(record.manifest);if(done.has(key))return;C.need(!visiting.has(key),'pkg-dependency-cycle');visiting.add(key);for(const lock of record.locks){if(lock.packageType!=='function-plugin')continue;const dependency=active.find(r=>r.contentHash===lock.sha256);C.need(dependency,'pkg-dependency-inactive');visit(dependency);}visiting.delete(key);done.add(key);ordered.push(record);};
  for(const record of active)try{visit(record);}catch(error){this.errors.set(C.key(record.manifest),error.code);}
  for(const record of ordered){const key=C.key(record.manifest);if(this.live.has(key))continue;
   let context;try{for(const lock of record.locks)if(lock.packageType==='function-plugin')C.need(this.live.get(C.key(lock))?.record.contentHash===lock.sha256,'pkg-dependency-inactive');const grant=this.authority(record),epoch=this.grantEpoch.get(record.contentHash),reference=this.registry.state.pluginData?.[key];context=await this.spawn(record,{reference,trial:false});this.sameAuthority(record,grant,epoch);C.need(!this.live.has(key)&&this.registry.state.active[key]===record.contentHash&&this.registry.state.pluginData?.[key]===reference,'pkg-plugin-restore-failed');this.publishContext(key,context);this.errors.delete(key);this.startTasks(context);}catch(error){if(context)await this.closeContext(context);this.errors.set(key,error.code||'pkg-plugin-restore-failed');}}
 }
 view(){return {publishers:[...this.registry.options.trustedKeys].map(([keyId,key])=>({keyId,publisherId:key.publisherId,revoked:this.registry.options.revokedKeyIds.has(keyId)})),
  grants:[...this.grants.values()],runtime:[...this.live.values()].map(c=>({contentHash:c.record.contentHash,packageId:c.record.manifest.packageId,running:!c.stopped&&!c.process.closed,commands:c.record.manifest.contributions?.filter(v=>v.kind==='command')||[],menus:c.record.manifest.contributions?.filter(v=>v.kind==='menu')||[],settings:c.record.manifest.contributions?.filter(v=>v.kind==='settings'&&v.fields)||[],providers:c.record.manifest.contributions?.filter(v=>v.kind==='provider')||[],interactions:c.record.manifest.contributions?.filter(v=>v.kind==='interaction')||[],tasks:(c.record.manifest.contributions||[]).filter(v=>v.kind==='task').map(v=>({...v,scheduled:c.taskTimers.has(v.id)}))})),errors:[...this.errors].map(([id,reason])=>({id,reason}))};}
  async close(){this.closingHost=true;for(const context of this.live.values())await this.closeContext(context,{graceful:true});await Promise.allSettled(this.backgroundRestarts);this.live.clear();this.closed=true;}
}
module.exports={PackagePluginHost};
