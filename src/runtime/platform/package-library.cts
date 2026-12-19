const path=require('node:path');
const {CharacterLibrary,extensionManifest,compose}=require('../character-library.cjs');
const {CharacterPack,validateManifest}=require('../character-pack.cjs');
const {ContentLibrary}=require('./content-library.cjs');
const Collection=require('./collection-package.cjs');
const C=require('./package-contract.cjs');
const P=require('./package-files.cjs');
class ManagedCharacterLibrary extends CharacterLibrary{
 storyCache = new WeakMap();
 constructor(root,options,manager){super(root,options);this.manager=manager;this.legacyRegistry=structuredClone(this.registry);this.objectCache=new Map();this.selectionFile=path.join(manager.root,'role-selection.json');this.refresh();}
 refresh(){
  if(this.manager.error){this.error='资源资料需要恢复：'+this.manager.error;this.readOnly=true;return;}
  this.manager.load();const next=structuredClone(this.legacyRegistry);
  let preference=null;if(P.fs.existsSync(this.selectionFile)){preference=C.parse(P.read(this.selectionFile));C.need(preference.format==='pet-package-manager-role-selection','pkg-selection-damaged');}
  for(const r of this.manager.state.records){const m=r.manifest;if(m.packageType!=='character'&&!(m.packageType==='asset-extension'&&['appearance','animation'].includes(m.contentKind)))continue;
   const old=next.packages[m.packageId];C.need(!old||old.type===(m.packageType==='character'?'character':'extension'),'pkg-type-conflict');
   const versions=[...new Set([...(old?.versions||[]),m.version])].sort(require('semver').compare),active=this.manager.state.active[C.key(m)];
   next.packages[m.packageId]={type:m.packageType==='character'?'character':'extension',versions,current:active?this.manager.state.records.find(x=>x.contentHash===active).manifest.version:versions.at(-1),enabled:m.packageType==='character'||!!active};
  }
  if(preference){next.activeId=preference.activeId;next.activeVersion=preference.activeVersion;for(const [id,enabled]of Object.entries(preference.legacyExtensions||{}))if(next.packages[id]&&!this.managed(id,next.packages[id].current))next.packages[id].enabled=enabled;}
  this.registry=next;
 }
 managed(id,version){return this.manager.state.records.find(r=>r.manifest.packageId===id&&r.manifest.version===version&&(r.manifest.packageType==='character'||r.manifest.packageType==='asset-extension'&&['appearance','animation'].includes(r.manifest.contentKind)));}
 versionRoot(id,version){const record=this.manager&&this.managed(id,version);return record?path.join(this.manager.objectRoot(record.contentHash),'payload'):super.versionRoot(id,version);}
 checkMetadata(record){
  const root=this.manager.objectRoot(record.contentHash),raw={};for(const name of ['manifest.json','files.json','signature.json'])if(P.fs.existsSync(path.join(root,name)))raw[name]=P.read(path.join(root,name));
  const checked=C.metadata(raw,this.manager.options);C.need(checked.contentHash===record.contentHash&&C.canonical(checked.manifest)===C.canonical(record.manifest)&&C.canonical(checked.index)===C.canonical(record.index),'pkg-object-changed');
  return root;
 }
 check(record){
  const root=this.checkMetadata(record);
  for(const row of record.index){const file=path.join(root,row.path);P.safe(file);const stat=P.fs.statSync(file),signature=[stat.size,stat.mtimeMs,stat.ctimeMs,stat.ino].join(':');
   const cacheKey=record.contentHash+':'+row.path;if(this.objectCache.get(cacheKey)!==signature){const data=P.read(file,C.LIMITS[record.manifest.packageType].file);C.need(data.length===row.bytes&&C.digest(data)===row.sha256,'pkg-object-changed');this.objectCache.set(cacheKey,signature);}}
 }
 readIndexed(record,relative,maxBytes){
  const name=C.relative('payload/'+relative),row=record.index.find(entry=>entry.path===name);
  C.need(row,'pkg-resource-missing');
  if(row.bytes>maxBytes)return null;
  const file=path.join(this.manager.objectRoot(record.contentHash),name),data=P.read(file,maxBytes);
  C.need(data.length===row.bytes&&C.digest(data)===row.sha256,'pkg-object-changed');
  return {file,data};
 }
 summaryManifest(record){
  this.checkMetadata(record);
  const entry=this.readIndexed(record,'character-pack.json',64*1024);
  C.need(entry,'pkg-metadata-size');
  const manifest=validateManifest(JSON.parse(entry.data.toString('utf8')));
  C.need(manifest.characterId===record.manifest.packageId&&manifest.packageVersion===record.manifest.version,'pkg-content-identity');
  return manifest;
 }
 sourcePack(id,version,{refresh=true}={}){
  if(refresh)this.refresh();
  id??=this.registry.activeId;version??=this.registry.activeVersion;
  const record=this.managed(id,version);
  if(!record)return super.base(id,version);
  const pack=Object.create(CharacterPack.prototype);
  return Object.assign(pack,{root:this.versionRoot(id,version),manifest:this.summaryManifest(record),cache:new Map(),
   digest:relative=>record.index.find(row=>row.path==='payload/'+relative)?.sha256,
   readAsset:(relative,maxBytes)=>this.readIndexed(record,relative,maxBytes),
   readEntry:relative=>JSON.parse(this.readIndexed(record,relative,16*1024*1024).data.toString('utf8'))});
 }
 settingsAppearance(pack){
  const extensions=[];
  const packageEntries=this.registry.packages as Record<string,{type:string;enabled?:boolean;current:string}>;
  for(const [id,row] of Object.entries(packageEntries)){
   if(row.type!=='extension'||row.enabled===false)continue;
   const record=this.managed(id,row.current),root=this.versionRoot(id,row.current);
   if(record&&record.manifest.target.characterId!==pack.manifest.characterId)continue;
   if(record){
    this.checkMetadata(record);
    const read=relative=>JSON.parse(this.readIndexed(record,relative,16*1024*1024).data.toString('utf8'));
    const manifest=read('character-pack.json');
    extensions.push({root,manifest,read});
   }else{
    const manifest=extensionManifest(root);
    if(manifest.targetCharacterId===pack.manifest.characterId)extensions.push({root,manifest});
   }
  }
  return compose(pack,extensions,{validate:false});
 }
 readSummary(id,version){
  const record=this.managed(id,version);
  if(!record)return super.readSummary(id,version);
  const manifest=this.summaryManifest(record),files=['character-pack.json'],entries={};
  for(const name of ['profile','archive']){
   const relative=manifest.entrypoints[name];
   if(!relative)continue;
   const entry=this.readIndexed(record,relative,16*1024*1024);
   C.need(entry,'pkg-metadata-size');
   entries[name]=JSON.parse(entry.data.toString('utf8'));
   files.push(relative);
  }
  return {files,value:CharacterPack.summarize(manifest,name=>entries[name])};
 }
 portrait(id,version,maxBytes){
  this.refresh();
  const record=this.managed(id,version);
  if(!record)return super.portrait(id,version,maxBytes);
  const {presentation}=this.summaryManifest(record);
  return this.readIndexed(record,presentation.avatar,maxBytes);
 }
 base(id,version){if(this.manager){this.refresh();const r=this.managed(id,version);if(r)this.check(r);}return super.base(id,version);}
 readProfile(id,version){if(this.manager){this.refresh();const r=this.managed(id,version);if(r)this.check(r);}return super.readProfile(id,version);}
 theme(id,version){return this.manager.state.records.find(r=>r.manifest.contentKind==='theme'&&r.manifest.target.characterId===id&&this.manager.state.active[C.key(r.manifest)]===r.contentHash&&(r.manifest.target.compatibleMajor===undefined||Number(version.split('.')[0])===r.manifest.target.compatibleMajor));}
 collections({refresh=true}={}){
  if(refresh)this.refresh();
  const rows=[];
  for(const record of this.manager.state.records){
   if(record.manifest.packageType!=='collection')continue;
   try{
    this.checkMetadata(record);
    const manifest=Collection.validate(JSON.parse(this.readIndexed(record,record.manifest.contentManifest.slice(8),16*1024*1024).data.toString('utf8')));
    rows.push({collectionId:manifest.collectionId,packageId:record.manifest.packageId,version:record.manifest.version,name:manifest.name,description:manifest.description||'',contentHash:record.contentHash,active:this.manager.state.active[C.key(record.manifest)]===record.contentHash});
   }catch(error){this.error='集合资源无法加载，原资料已保留：'+error.message;}
  }
  return rows;
 }
 themeSource(record,stage=this.manager.objectRoot(record.contentHash)){
  return {file:name=>{
   const relative=C.relative('payload/'+name);
   C.need(record.index.some(row=>row.path===relative),'pkg-resource-missing');
   const file=path.join(stage,relative);
   P.safe(file);
   return file;
  }};
 }
 collectionRole(id,version){
  this.refresh();
  const character=this.managed(id,version);
  if(!character||character.manifest.packageType!=='character')return this.resolve(id,version);
  const manifest=this.summaryManifest(character),theme=this.theme(id,version);
  if(theme)this.checkMetadata(theme);
  const source=theme||character;
  return {
   manifest:theme?{...manifest,presentation:{...manifest.presentation,ui:theme.manifest.contentManifest.slice(8)}}:manifest,
   themeSource:{readAsset:(name,maxBytes)=>this.readIndexed(source,name,maxBytes)}
  };
 }
 collectionRelations(groupId){
  for(const record of this.manager.state.records){
   const manifest=record.manifest;
   if(manifest.packageType!=='collection'||this.manager.state.active[C.key(manifest)]!==record.contentHash)continue;
   this.checkMetadata(record);
   const read=relative=>JSON.parse(this.readIndexed(record,relative.slice(8),16*1024*1024).data.toString('utf8'));
   const collection=Collection.validate(read(manifest.contentManifest));
   if(collection.collectionId===groupId&&collection.entrypoints.relations)return {
    hash:record.contentHash,version:manifest.version,name:collection.name,members:collection.members,
    ...Collection.validateRelations(read(collection.entrypoints.relations),groupId),
   };
  }
  return null;
 }
 collectionStory(pack){
  const {characterId, presentation, entrypoints} = pack.manifest;
  if (!entrypoints.storyStates || !presentation.collectionId) return null;
  this.refresh();
  let story = null;
  for (const record of this.manager.state.records) {
   const manifest = record.manifest;
   if (manifest.packageType !== 'collection' || this.manager.state.active[C.key(manifest)] !== record.contentHash) continue;
   this.checkMetadata(record);
   const read = relative => JSON.parse(this.readIndexed(record, relative.slice(8), 16 * 1024 * 1024).data.toString('utf8'));
   const collection = Collection.validate(read(manifest.contentManifest));
   if (collection.collectionId !== presentation.collectionId || !collection.entrypoints.timeline) continue;
   const member = collection.members.find(row => row.characterId === characterId);
   if (!member) continue;
   const timeline = this.readIndexed(record, collection.entrypoints.timeline.slice(8), 16 * 1024 * 1024);
   const cached = this.storyCache.get(pack);
   if (cached?.contentHash === record.contentHash) {
    if (story) throw Error('剧情资料身份冲突');
    story = cached.story;
    continue;
   }
   const data = JSON.parse(timeline.data.toString('utf8'));
   if (data.format !== 'desket-story-timeline') continue;
   const card = pack.read('storyStates');
   if (story || data.collectionId !== collection.collectionId || (member.entityId && member.entityId !== card.entityId)) {
    throw Error('剧情资料身份冲突');
   }
   story = require('../core-story-timeline.cjs').compileTimeline(data).bind(card, characterId);
   this.storyCache.set(pack, { contentHash: record.contentHash, story });
  }
  return story;
 }
 collectionWorldbook(groupId){
  this.refresh();let result=null;
  for(const record of this.manager.state.records){
   const manifest=record.manifest;
   if(manifest.packageType!=='collection'||this.manager.state.active[C.key(manifest)]!==record.contentHash)continue;
   this.checkMetadata(record);
   const read=relative=>JSON.parse(this.readIndexed(record,relative.slice(8),16*1024*1024).data.toString('utf8'));
   const collection=Collection.validate(read(manifest.contentManifest));
   if(collection.collectionId!==groupId)continue;
   if(result)throw Error('存在多个启用的同身份集合包');
   const document=collection.entrypoints.worldbook?Collection.validateWorldbook(read(collection.entrypoints.worldbook),groupId,collection.name):{collectionId:groupId,entries:[]};
   result={name:collection.name,document,contentHash:record.contentHash};
  }
  return result;
 }
 collectionTheme(groupId){
  this.refresh();
  for(const collection of this.manager.state.records){
   if(collection.manifest.packageType!=='collection'||this.manager.state.active[C.key(collection.manifest)]!==collection.contentHash)continue;
   this.check(collection);
   const loaded=Collection.load(this.manager.objectRoot(collection.contentHash),collection.manifest.contentManifest);
   if(loaded.manifest.collectionId===groupId&&loaded.manifest.entrypoints.theme){
    const relative=loaded.manifest.entrypoints.theme.slice('payload/'.length);
    const theme=require('./ui-theme.cjs').loadCollection(this.themeSource(collection),relative,groupId).theme;
    return theme?{...theme,contentHash:collection.contentHash}:null;
   }
  }
  const record=this.manager.state.records.find(row=>row.manifest.contentKind==='theme'&&
   row.manifest.target.groupId===groupId&&this.manager.state.active[C.key(row.manifest)]===row.contentHash);
  if(!record)return null;
  this.check(record);
  const {theme}=require('./ui-theme.cjs').loadCollection(this.themeSource(record),record.manifest.contentManifest.slice(8),groupId);
  return {...theme,contentHash:record.contentHash};
 }
 collectionScenes(groupId){
  return this.collectionSceneCatalog(groupId)?.scenes||[];
 }
 collectionSceneCatalog(groupId){
  if(!groupId)return null;
  this.refresh();
  for(const collection of this.manager.state.records){
   if(collection.manifest.packageType!=='collection'||this.manager.state.active[C.key(collection.manifest)]!==collection.contentHash)continue;
   try{
    this.check(collection);
    const root=this.manager.objectRoot(collection.contentHash);
    const {manifest,scenes,sceneDefaults}=Collection.load(root,collection.manifest.contentManifest,collection.index);
    if(manifest.collectionId===groupId&&scenes)
     return {scenes:scenes.map(scene=>({...scene,collectionId:groupId})),defaults:sceneDefaults};
   }catch(error){this.error='集合场景资源无法加载：'+error.message;}
  }
  return null;
 }
 resolve(...args){this.refresh();for(const r of this.manager.state.records)if(['appearance','animation'].includes(r.manifest.contentKind)&&this.manager.state.active[C.key(r.manifest)]===r.contentHash)this.check(r);
  const pack=super.resolve(...args),theme=this.theme(pack.manifest.characterId,pack.manifest.packageVersion);if(!theme)return pack;this.check(theme);
  const wrapped=Object.create(pack);wrapped.manifest=structuredClone(pack.manifest);wrapped.manifest.presentation={...wrapped.manifest.presentation,ui:theme.manifest.contentManifest.slice(8)};
  wrapped.themeSource=this.themeSource(theme);return wrapped;
 }
 view(){this.refresh();const view=super.view();for(const item of view.items){const theme=this.theme(item.characterId,item.packageVersion);if(theme)item.presentation={...item.presentation,ui:theme.manifest.contentManifest.slice(8)};}return view;}
 save(next){
  C.need(!this.readOnly,'pkg-library-read-only');C.need(C.canonical(next.packages)===C.canonical(this.registry.packages),'pkg-use-package-manager');
  let previous:{legacyExtensions?:Record<string,boolean>}={};if(P.fs.existsSync(this.selectionFile))previous=C.parse(P.read(this.selectionFile));
  P.atomic(this.selectionFile,C.bytes({format:'pet-package-manager-role-selection',version:1,activeId:next.activeId,activeVersion:next.activeVersion,legacyExtensions:previous.legacyExtensions||{}}));this.registry=next;
 }
 async preview(folder){
  const p=await this.manager.preview([{folder}]),r=this.manager.previews.get(p.token).incoming[0],info=r.info;
  this.previews.clear();this.previews.set(p.token,{info});return {token:p.token,info,files:r.files,bytes:r.bytes,update:!!this.registry.packages[r.manifest.packageId],downgrade:false,duplicate:p.packages[0].duplicate};
 }
 async install(token){C.need(this.previews.has(token),'pkg-preview-expired');this.previews.delete(token);const result=await this.manager.install(token);this.refresh();return {...result,restartRequired:false};}
 async enable(id,enabled){
  this.refresh();const entry=(this.registry.packages as Record<string,{type:string;current:string}>)[id];C.need(entry?.type==='extension','pkg-not-installed');const r=this.managed(id,entry.current);
  if(r){const createLifecycle=require('./package-lifecycle.cjs').createLifecycle as (manager:typeof this.manager,options:{validate:(record:unknown,stage:unknown,plan:unknown)=>Promise<void>})=>{activate:(hash:string,generation:number)=>Promise<unknown>;deactivate:(hash:string,generation:number)=>Promise<unknown>};const life=createLifecycle(this.manager,{validate:async (record,stage,plan)=>this.validateManaged(record,stage,plan)});return enabled?life.activate(r.contentHash,this.manager.state.generation):life.deactivate(r.contentHash,this.manager.state.generation);}
  if(enabled===true){const root=P.fs.realpathSync(this.versionRoot(id,entry.current)),manifest=extensionManifest(root);
   C.need(manifest.packageId===id&&manifest.packageVersion===entry.current,'pkg-content-identity');
   const version=this.registry.packages[manifest.targetCharacterId]?.current||(manifest.targetCharacterId===this.builtin?.manifest.characterId?'bundled':undefined);
   const target=this.resolve(manifest.targetCharacterId,version,{excludeExtension:id});compose(target,[{root,manifest}]);}
  let pref:{legacyExtensions?:Record<string,boolean>}={};if(P.fs.existsSync(this.selectionFile))pref=C.parse(P.read(this.selectionFile));const legacyExtensions={...pref.legacyExtensions,[id]:enabled===true};
  P.atomic(this.selectionFile,C.bytes({format:'pet-package-manager-role-selection',version:1,activeId:this.registry.activeId,activeVersion:this.registry.activeVersion,legacyExtensions}));this.refresh();return {ok:true,restartRequired:false};
 }
 validateManaged(record,stage,plan){
  const m=record.manifest,root=stage?path.join(stage,'payload'):this.versionRoot(m.packageId,m.version);
  if(m.packageType==='character'){C.need(m.contentManifest==='payload/character-pack.json','pkg-character-entrypoint');const pack=new(require('../character-pack.cjs').CharacterPack)(root);pack.validate();C.need(pack.manifest.characterId===m.packageId&&pack.manifest.packageVersion===m.version,'pkg-content-identity');}
  if(['appearance','animation'].includes(m.contentKind)){C.need(m.contentManifest==='payload/character-pack.json','pkg-character-entrypoint');const ext=extensionManifest(root);C.need(ext.packageId===m.packageId&&ext.packageVersion===m.version&&ext.targetCharacterId===m.target.characterId,'pkg-content-identity');
   const lock=plan?.locks.find(l=>l.packageType==='character'&&l.packageId===m.target.characterId),incoming=plan?.incoming.find(r=>r.contentHash===lock?.sha256);
   let target;
   if(incoming){const candidate=path.join(path.dirname(stage),incoming.contentHash,'payload');target=new(require('../character-pack.cjs').CharacterPack)(candidate);}
   else{const version=lock?.version||this.registry.packages[m.target.characterId]?.current;const isBuiltin=this.builtin?.manifest.characterId===m.target.characterId&&(!version||version===this.builtin.manifest.packageVersion);target=this.resolve(m.target.characterId,isBuiltin?'bundled':version,{excludeExtension:m.packageId});}
   compose(target,[{root,manifest:ext}]);}
 }
 async externalCandidates(){
  const rows=[];const view=CharacterLibrary.prototype.view.call(this);
  for(const item of view.items){if(this.managed(item.characterId,item.version))continue;const pack=CharacterLibrary.prototype.base.call(this,item.characterId,item.version),m=pack.manifest;
   const index=Object.entries(m.entrypoints).map(([name,file])=>{
    // Bundled trusted roles may live inside our own ASAR. CharacterPack checks
    // its virtual file boundary; native package I/O remains for external bytes.
    const filename=pack.file(file);let bytes;
    if(item.builtin){const fs=require('node:fs');C.need(fs.statSync(filename).size<=16*1024*1024,'pkg-metadata-size');bytes=fs.readFileSync(filename);}
    else bytes=P.read(filename,16*1024*1024);
    return {name,sha256:C.digest(bytes)};
   });
   const identityIndex=item.builtin?undefined:await P.inventory(pack.root,{type:'character'});
   rows.push({manifest:{packageType:'character',packageId:m.characterId,publisherId:'local.content',version:m.packageVersion,name:m.name,host:'*',dependencies:[]},contentHash:C.digest(C.bytes({manifest:m,index,...(identityIndex?{identityIndex}:{})})),external:true,builtin:!!item.builtin,...(identityIndex?{identityIndex}:{})});}
  for(const item of view.extensions){if(this.managed(item.packageId,item.packageVersion))continue;
   const root=CharacterLibrary.prototype.versionRoot.call(this,item.packageId,item.packageVersion),m=extensionManifest(root);
   C.need(m.packageId===item.packageId&&m.packageVersion===item.packageVersion,'pkg-content-identity');
   const identityIndex=await P.inventory(root,{type:'asset-extension'});
   rows.push({manifest:{packageType:'asset-extension',packageId:m.packageId,publisherId:'local.content',version:m.packageVersion,name:m.name,host:'*',contentKind:'appearance',target:{characterId:m.targetCharacterId,compatibleMajor:m.compatibleMajor},
    dependencies:[{packageType:'character',packageId:m.targetCharacterId,range:`>=${m.compatibleMajor}.0.0-0 <${m.compatibleMajor+1}.0.0-0`,optional:false,allowPrerelease:true}]},contentHash:C.digest(C.bytes({manifest:m,identityIndex})),identityIndex,external:true,builtin:false});}
  return rows;
 }
}
class ManagedContentLibrary extends ContentLibrary{
 constructor(options,manager){super(options);this.manager=manager;}
 assetItems(view,data,characterId){
  let items=super.assetItems(view,data,characterId);
  const group=characterId?this.groupFor(characterId,view.items.find(row=>row.characterId===characterId)?.presentation??{},data):null;
  for(const record of this.manager.state.records){
   const m=record.manifest,active=this.manager.state.active[C.key(m)],current=active===record.contentHash;
   if(m.packageType!=='asset-extension'||m.contentKind!=='media'||!active||(!characterId&&!current))continue;
   if(characterId&&(m.target.characterId?m.target.characterId!==characterId:m.target.groupId!==group))continue;
   const id=current&&record.legacyMediaId||'managed.'+record.contentHash;
   if(current&&record.legacyMediaId)items=items.filter(item=>item.id!==id);
   const item={id,contentHash:record.contentHash,name:m.name,scope:m.target.characterId?'role':'group',characterId:m.target.characterId,groupId:m.target.groupId,kind:'mixed',builtin:false,managed:true,
    files:record.index.map(row=>({...row,path:row.path.slice(8),kind:/\.(?:ogg|wav|mp3)$/i.test(row.path)?'music':'image'})),count:record.index.length,version:m.version};
   items.push(item);
   if(characterId&&current&&record.legacyMediaId)items.push({...item,id:'managed.'+record.contentHash});
  }
  return items;
 }
 async preview(folder,input){
  C.need(['role','group'].includes(input.scope),'pkg-media-binding-required');if(input.scope==='role')this.library.resolve(input.characterId,input.version);else C.need(this.groups().groups.some(g=>g.id===input.groupId),'pkg-asset-target');
  const identity=C.digest(C.bytes({name:input.name,scope:input.scope,target:input.characterId||input.groupId})).slice(0,32);
  const binding={...input,packageId:input.packageId||'local.media.'+identity,version:input.packageVersion||'1.0.0'};
  const p=await this.manager.preview([{folder,binding}]);this.previews.clear();this.previews.set(p.token,{});return {token:p.token,files:p.packages[0].files,bytes:p.packages[0].bytes,...binding};
 }
 async install(token){C.need(this.previews.has(token),'pkg-preview-expired');this.previews.delete(token);const p=this.manager.previews.get(token);C.need(p,'pkg-preview-expired');const hash=p.incoming[0].contentHash;
  await this.manager.install(token);await require('./package-lifecycle.cjs').createLifecycle(this.manager).activate(hash,this.manager.state.generation);return this.view();}
 file(characterId,requestURL,assets=this.available(characterId)){
  const url=new URL(requestURL),parts=url.pathname.slice(1).split('/').map(decodeURIComponent),id=parts.shift(),record=this.manager.state.records.find(r=>r.legacyMediaId===id&&this.manager.state.active[C.key(r.manifest)]===r.contentHash);
  if(!url.pathname.startsWith('/managed.')&&!record)return super.file(characterId,requestURL,assets);
  const asset=assets.find(a=>a.id===id&&a.managed);C.need(url.hostname==='content'&&asset,'pkg-asset-target');
  const name=parts.join('/'),row=asset.files.find(f=>f.path===name);C.need(row,'pkg-resource-missing');C.relative('payload/'+name);
  const file=path.join(this.manager.objectRoot(asset.contentHash),'payload',name),data=P.read(file,C.LIMITS['asset-extension'].file);C.need(C.digest(data)===row.sha256,'pkg-object-changed');return file;
 }
}
module.exports={ManagedCharacterLibrary,ManagedContentLibrary};
