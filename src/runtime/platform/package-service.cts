// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path');
const semver=require('semver');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs');
const {PackageRegistry}=require('./package-registry.cjs');
const {PackagePluginHost}=require('./package-plugin-host.cjs');
const {createLifecycle}=require('./package-lifecycle.cjs');
class PackageService{
 constructor({root,hostVersion,settings,builtinRoot,empty=false,worldId=null,diagnostics,database,publisherSource}){
  this.root=path.resolve(root);this.hostVersion=hostVersion;this.settings=settings;this.worldId=worldId;this.scopeRun=require('node:crypto').randomUUID();this.runtimeView=()=>({instances:[]});this.listeners=new Set();this.busy=false;this.database=database;
  if(!database||path.resolve(database.file)!==path.join(this.root,'desket.db'))throw Error('The package service requires the application database');
  this.registry=new PackageRegistry(root,{...require('./package-publishers.cjs').publisherDirectory(publisherSource),database:this.database,hostVersion,inUse:r=>this.usage(r),diagnostics});
  this.libraryOptions=empty?{builtinRoot:null}:builtinRoot?{builtinRoot}:undefined;
  this.registry.available=()=>this.library.externalCandidates();this.registry.validateContent=(...args)=>this.validateContent(...args);
  this.lifecycle=createLifecycle(this.registry,{validate:(r,_old,plan)=>this.validateContent(r,this.registry.objectRoot(r.contentHash),plan),beforeChange:(action,r)=>this.checkContentReferences(action,r)});
  try{this.plugins=new PackagePluginHost(this.registry,{readState:target=>this.readState(target),scopeCatalogue:()=>this.scopeCatalogue()});}catch(error){this.pluginError=error.code||'pkg-trust-unavailable';}
  this.unregisterContext=require('./package-context.cjs').register(this.root,this);
 }
 get library(){if(!this._library){const {ManagedCharacterLibrary}=require('./package-library.cjs');this._library=new ManagedCharacterLibrary(this.root,this.libraryOptions,this.registry);}return this._library;}
 get content(){if(!this._content){const {ManagedContentLibrary}=require('./package-library.cjs');this._content=new ManagedContentLibrary({settings:this.settings,library:this.library},this.registry);}return this._content;}
 changed(){for(const listener of this.listeners)listener();}
 onChange(listener){this.listeners.add(listener);return()=>this.listeners.delete(listener);}
 checkContentReferences(action,record){
  if(record.manifest.contentKind!=='media'||!['deactivate','uninstall'].includes(action))return;
  const key=C.key(record.manifest),records=action==='deactivate'&&this.registry.state.active[key]===record.contentHash?
   this.registry.state.records.filter(r=>C.key(r.manifest)===key):[record];
  const references=this.settings?.contentReferences?.(records.map(r=>'managed.'+r.contentHash))||[];
  C.need(!references.length,'pkg-resource-referenced',{references});
 }
 usage(record){const m=record.manifest,target=m.packageType==='character'?m.packageId:m.target?.characterId;
  const group=m.contentKind==='media'&&m.target?.groupId;
  const rows=target||group?(this.runtimeView().instances||[]).filter(row=>row.leaseHeld&&(target?row.characterId===target:this.content.groupFor(row.characterId)===group)&&
   (m.packageType!=='character'||row.version===m.version)).map(row=>({instanceId:row.instanceId,characterId:row.characterId,phase:row.phase})):[];
  return rows;
 }
 readState(target){
  const runtime=this.runtimeView();if(target==='platform')return {hostVersion:this.hostVersion,runningCount:(runtime.instances||[]).filter(r=>r.leaseHeld).length};
  C.need(target.startsWith('character:'),'pkg-target-denied');const id=target.slice(10),item=this.library.view().items.find(r=>r.characterId===id);C.need(item,'pkg-target-denied');
  return {characterId:id,name:item.name,instances:(runtime.instances||[]).filter(r=>r.characterId===id).map(r=>({instanceId:r.instanceId,version:r.version,phase:r.phase}))};
 }
 scopeCatalogue(){
  const rows=[{target:'platform',label:'平台',generation:this.scopeRun}];
  if(this.worldId)rows.push({target:'world:'+this.worldId,label:'当前世界（仅本次插件运行）',generation:this.worldId});
  for(const r of this.runtimeView().instances||[])if(r.phase==='running'&&r.leaseHeld&&r.characterId&&r.profileId&&r.instanceId){
   rows.push({target:'character:'+r.characterId,label:'角色：'+r.characterId,generation:r.instanceId});
   rows.push({target:'profile:'+r.profileId,label:'档案：'+r.characterId,generation:r.instanceId});
  }return rows;
 }
 async validateContent(record,stage,plan){
  const m=record.manifest;this.library.refresh();
  if(m.packageType==='collection'){
   C.need(m.packageFormatVersion===4&&m.contentManifest,'pkg-collection-contract');
   return require('./collection-package.cjs').load(stage,m.contentManifest,record.index);
  }
  if(m.packageType==='character'||['appearance','animation'].includes(m.contentKind)){
   const type=m.packageType==='character'?'character':'extension',opposite=type==='character'?'extension':'character',existing=this.library.registry.packages[m.packageId];
   C.need(!existing||existing.type===type,'pkg-type-conflict');
   C.need(!(opposite==='character'&&this.library.builtin?.manifest.characterId===m.packageId),'pkg-type-conflict');
   C.need(!(plan?.candidates||[]).some(r=>r.manifest.packageId===m.packageId&&(r.manifest.packageType==='character'?'character':r.manifest.packageType==='asset-extension'&&['appearance','animation'].includes(r.manifest.contentKind)?'extension':null)===opposite),'pkg-type-conflict');
   return this.library.validateManaged(record,stage,plan);
  }
  if(m.packageType==='asset-extension'){
   if(m.contentKind==='media'){C.need(record.index.every(r=>/\.(?:png|jpg|jpeg|webp|gif|ogg|wav|mp3)$/i.test(r.path)),'pkg-media-file');if(m.target.groupId)C.need(this.content.groups().groups.some(g=>g.id===m.target.groupId),'pkg-asset-target');return;}
   if(m.contentKind==='theme'){
    const themes=require('./ui-theme.cjs'),relative=m.contentManifest.slice(8);
    const source=this.library.themeSource(record,stage);
    if(m.target.groupId){
      C.need(m.target.compatibleMajor===undefined,'pkg-theme-target');
      return themes.loadCollection(source,relative,m.target.groupId,{includeData:false}).theme;
    }
    const wrapper={manifest:{characterId:m.target.characterId,presentation:{ui:relative}},themeSource:source};
    return themes.load(wrapper,{includeData:false}).theme;
   }
   C.need(false,'pkg-content-kind-unsupported');
  }
 }
 async operation(action){C.need(!this.busy,'pkg-busy');this.busy=true;try{const result=await action();this.changed();return result;}finally{this.busy=false;}}
 pendingImports() {
  const directory = path.join(this.registry.root, 'pending-review');
  if (!P.fs.existsSync(directory)) return [];
  P.safe(directory, {directory:true});
  return P.fs.readdirSync(directory).filter(name => /^[0-9a-f]{64}\.petpkg$/.test(name)).sort().map(name => path.join(directory, name));
 }
 async queueImports(items) {
  return this.operation(async () => {
   const directory = P.directory(path.join(this.registry.root, 'pending-review'));
   const pending = this.pendingImports();
   const added = [];
   let size = pending.reduce((total, file) => total + P.fs.statSync(file).size, 0);
   try {
    for (const item of items) {
     C.need(/^[0-9a-f]{64}$/.test(item.archiveHash), 'pkg-archive');
     const target = path.join(directory, item.archiveHash + '.petpkg');
     if (P.fs.existsSync(target)) continue;
     size += item.size;
     C.need(pending.length + added.length < 64 && size <= 512 * 1024 ** 2, 'pkg-registry-capacity');
     const temporary = target + '.partial';
     try {
      await P.fs.promises.copyFile(item.file, temporary);
      C.need(await P.hash(temporary) === item.archiveHash, 'pkg-source-changed');
      P.fs.renameSync(temporary, target);
      added.push(target);
     } finally { P.fs.rmSync(temporary, {force:true}); }
    }
   } catch (error) {
    for (const file of added) P.fs.rmSync(file, {force:true});
    throw error;
   }
  });
 }
 view(){
  const state=this.registry.view(),plugin=this.plugins?.view()||{publishers:[],grants:[],runtime:[],errors:[{reason:this.pluginError}]};
  const items=state.records.map(record=>{const m=record.manifest;let availability='ready',activation=record.activation;
   if(m.packageType==='function-plugin'){
    const grant=plugin.grants.find(g=>g.contentHash===record.contentHash),runtime=plugin.runtime.find(r=>r.contentHash===record.contentHash);
    availability=record.manifest.permissions.some(p=>p.required&&!grant?.permissions.includes(p.id))?'permission-required':record.trust.keyId&&this.registry.options.revokedKeyIds.has(record.trust.keyId)?'publisher-revoked':'ready';
    activation=runtime?.running?'running':record.activation==='active'?'stopped':'inactive';
   }
   const diagnostic=this.registry.health?.get(record.contentHash);if(diagnostic)availability='verification-failed';
   const key = this.registry.options.trustedKeys.get(record.trust.keyId);
   if (record.trust.status === 'trusted' && (!key || this.registry.options.revokedKeyIds.has(record.trust.keyId) || key.expiresAt <= Date.now())) availability='publisher-revoked';
   return {...record,availability,activation,...(diagnostic?{diagnostic}:{})};
  });
  const legacy=Object.entries(this.library.legacyRegistry.packages).flatMap(([id,p])=>p.versions.map(version=>({packageId:id,version,packageType:p.type==='character'?'character':'asset-extension',migrated:state.records.some(r=>r.manifest.packageType===(p.type==='character'?'character':'asset-extension')&&r.manifest.packageId===id&&r.manifest.version===version)})));
  const legacyMedia=(this.settings?.core().data.assets||[]).map(asset=>({id:asset.id,name:asset.name,scope:asset.scope,migrated:state.records.some(r=>r.legacyMediaId===asset.id)}));
  return {...state,pendingCount:this.pendingImports().length,records:items,legacy,legacyMedia,plugin,busy:this.busy,types:C.TYPES,targets:['platform',...new Set(this.library.view().items.map(r=>'character:'+r.characterId))],storageScopes:this.scopeCatalogue().map(({target,label})=>({target,label}))};
 }
 async migrateMedia(id){return this.operation(async()=>{
  C.need(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id),'pkg-media-id');
  const asset=this.settings.core().data.assets?.find(a=>a.id===id);C.need(asset&&Array.isArray(asset.files),'pkg-media-not-installed');
  const manifest={packageType:'asset-extension',packageId:'local.media.'+id.replaceAll('-',''),publisherId:'local.content',version:'1.0.0',name:asset.name,license:'LicenseRef-Local-Content',host:'*',contentKind:'media',target:asset.scope==='role'?{characterId:asset.characterId}:{groupId:asset.groupId},dependencies:asset.scope==='role'?[{packageType:'character',packageId:asset.characterId,range:'*',optional:false,allowPrerelease:true}]:[]};
  C.need(!this.usage({manifest}).length,'pkg-in-use');
  const source=path.join(this.root,'platform-assets',id),index=await P.inventory(source,{type:'asset-extension'}),expected=asset.files.map(row=>({path:'payload/'+row.path,bytes:row.bytes,sha256:row.sha256})).sort((a,b)=>a.path<b.path?-1:1);
  C.need(C.canonical(index)===C.canonical(expected),'pkg-legacy-media-changed');
  const backup=path.join(this.registry.root,'migration-backups');P.directory(backup);P.writeNew(path.join(backup,require('node:crypto').randomUUID()+'.json'),C.bytes({format:'pet-package-manager-migration',version:1,legacyMedia:asset}));
  const preview=await this.registry.preview([{folder:source,manifest}]);await this.registry.install(preview.token);
  const record=this.registry.state.records.find(r=>C.key(r.manifest)===C.key(manifest)&&r.manifest.version===manifest.version&&r.manifest.contentKind==='media');C.need(record,'pkg-media-not-installed');
  await this.registry.mutate(this.registry.state.generation,next=>{next.records.find(r=>r.contentHash===record.contentHash).legacyMediaId=id;});
  await this.lifecycle.activate(record.contentHash,this.registry.state.generation);return {ok:true,originalRetained:true,referencesRetained:true};
 });}
 async migrate(id,version){return this.operation(async()=>{const library=this.library,entry=library.legacyRegistry.packages[id];C.need(entry?.versions.includes(version),'pkg-legacy-not-installed');const source=require('../character-library.cjs').CharacterLibrary.prototype.versionRoot.call(library,id,version);
  const backup=path.join(this.registry.root,'migration-backups');P.directory(backup);P.writeNew(path.join(backup,require('node:crypto').randomUUID()+'.json'),C.bytes({format:'pet-package-manager-migration',version:1,legacyRegistry:library.legacyRegistry}));
  const plan=await this.registry.preview([{folder:source}]);const result=await this.registry.install(plan.token);library.refresh();return {...result,originalRetained:true};
 });}
 async preview(paths, reviewKeys, trustedSync = false) {
  return this.operation(async () => {
   const plan = await this.registry.preview(paths, reviewKeys, trustedSync);
   // One import may contain multiple versions of the same character.
   const selected = new Map();
   for (const {manifest, contentHash, installedVersion} of plan.packages) {
    const key = C.key(manifest), previous = selected.get(key);
    if (!previous || semver.gt(manifest.version, previous.version)) {
     selected.set(key, {contentHash, version: manifest.version, replacesVersion: !!installedVersion && installedVersion !== manifest.version});
    }
   }
   const pending = this.pendingImports().filter(file => paths.includes(file));
   this.lastImport = {token: plan.token, selected, pending};
   return plan;
  });
 }
 async install(token, approval) {
  return this.operation(async () => {
   const result = await this.registry.install(token, approval, keys => {
    C.need(this.plugins, 'pkg-plugin-unavailable');
    return this.plugins.acceptPublishers(keys);
   });
   if (this.lastImport?.token === token) {
    this.lastImport.generation = result.generation;
    for (const file of this.lastImport.pending) P.fs.rmSync(file, {force:true});
   }
   return result;
  });
 }
 async activateImport(token, prepareUpdate, guard) {
  return this.operation(async () => {
   const batch = this.lastImport;
   C.need(batch && batch.token === token && batch.generation !== undefined, 'pkg-preview-expired');
   const {active, records, generation} = this.registry.load();
   C.need(batch.generation === generation, 'pkg-revision-conflict');
   const plugins = [], content = [], characters = [];
   const running = new Set(this.runtimeView().instances.filter(row => row.leaseHeld || row.phase === 'starting').map(row => row.characterId));
   let needsStop = false;
   for (const [key, {contentHash, replacesVersion}] of batch.selected) {
    const record = records.find(item => item.contentHash === contentHash);
    C.need(record, 'pkg-not-installed');
    const {packageType, packageId, version} = record.manifest;
    if (packageType === 'character') characters.push({characterId: packageId, version});
    if (active[key] === contentHash) continue;
    const inUse = packageType === 'character' ? running.has(packageId) : this.usage(record).length > 0;
    if (replacesVersion || active[key] || inUse) needsStop = true;
    if (packageType === 'function-plugin') {
     C.need(this.plugins, 'pkg-plugin-unavailable');
     this.plugins.authority(record);
     plugins.push(record);
    } else content.push(contentHash);
   }
   if (needsStop && !await prepareUpdate()) return {cancelled: true};
   // Plugin locks include transitive dependencies, so providers come first.
   for (const plugin of plugins.sort((a, b) => a.locks.length - b.locks.length)) {
    guard();
    const result = await this.plugins.activate(plugin.contentHash, batch.generation);
    batch.generation = result.generation;
    this.changed();
   }
   if (content.length) {
    guard();
    const result = await this.lifecycle.activateMany(content, batch.generation, guard);
    batch.generation = result.generation;
   }
   return {ok: true, characters};
  });
 }
 async verify(hash){return this.operation(async()=>{const record=this.registry.state.records.find(r=>r.contentHash===hash);C.need(record,'pkg-not-installed');await this.registry.verifyObject(record);return {ok:true};});}
 async activate(hash,generation){return this.operation(async()=>{const record=this.registry.state.records.find(r=>r.contentHash===hash);C.need(record,'pkg-not-installed');
  if(record.manifest.packageType==='function-plugin'){C.need(this.plugins,'pkg-plugin-unavailable');return this.plugins.activate(hash,generation);}
  C.need(record.manifest.packageType!=='engine-update','pkg-use-engine-updater');return this.lifecycle.activate(hash,generation);
 });}
 async deactivate(hash,generation){return this.operation(async()=>{const record=this.registry.state.records.find(r=>r.contentHash===hash);C.need(record,'pkg-not-installed');return record.manifest.packageType==='function-plugin'?this.plugins.deactivate(hash,generation):this.lifecycle.deactivate(hash,generation);});}
 async uninstall(hash,generation){return this.operation(async()=>{
  const record=this.registry.state.records.find(r=>r.contentHash===hash);C.need(record,'pkg-not-installed');C.need(this.registry.state.active[C.key(record.manifest)]!==hash,'pkg-deactivate-first');
  return this.lifecycle.uninstall(hash,generation);
 });}
 snapshot(){this.registry.load();return {format:'pet-package-manager-snapshot',version:1,packages:this.registry.state.records.map(r=>({packageType:r.manifest.packageType,packageId:r.manifest.packageId,publisherId:r.manifest.publisherId,version:r.manifest.version,contentHash:r.contentHash,active:this.registry.state.active[C.key(r.manifest)]===r.contentHash}))};}
 restorePreview(value){C.need(value?.format==='pet-package-manager-snapshot'&&value.version===1&&Array.isArray(value.packages)&&value.packages.length<=2048&&Object.keys(value).every(k=>['format','version','packages'].includes(k)),'pkg-snapshot');this.registry.load();
  const actions=[],missing=[];for(const item of value.packages){C.need(item&&Object.keys(item).every(k=>['packageType','packageId','publisherId','version','contentHash','active'].includes(k))&&typeof item.active==='boolean'&&/^[a-f0-9]{64}$/.test(item.contentHash),'pkg-snapshot');const record=this.registry.state.records.find(r=>r.contentHash===item.contentHash&&r.manifest.packageId===item.packageId&&r.manifest.publisherId===item.publisherId&&r.manifest.packageType===item.packageType&&r.manifest.version===item.version);
   if(!record)missing.push(item);else if(item.active&&this.registry.state.active[C.key(record.manifest)]!==record.contentHash)actions.push({hash:record.contentHash,packageId:item.packageId,packageType:item.packageType,requiresAuthorization:item.packageType==='function-plugin',requiresRestart:item.packageType==='engine-update'});
  }return {generation:this.registry.state.generation,actions,missing};
 }
 async restore(){if(this.plugins)await this.plugins.restore();}
 close(){if(this.closed)return Promise.resolve();if(!this.closing)this.closing=(async()=>{if(this.plugins)await this.plugins.close();this.unregisterContext?.();this.closed=true;})().finally(()=>{this.closing=null;});return this.closing;}
}
module.exports={PackageService};
