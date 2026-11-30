// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const Packs=require('./character-pack.cjs');
const validId=id=>typeof id==='string'&&/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(id)&&id.length<=100;
const validVersion=v=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v);
function atomic(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n');fs.renameSync(temp,file);}
function compareVersions(a,b){
  const parse=v=>{const [base,...pre]=v.split('-');return {numbers:base.split('.').map(Number),pre:pre.join('-')};},x=parse(a),y=parse(b);
  for(let i=0;i<3;i++)if(x.numbers[i]!==y.numbers[i])return Math.sign(x.numbers[i]-y.numbers[i]);
  if(x.pre===y.pre)return 0;if(!x.pre)return 1;if(!y.pre)return -1;
  const aa=x.pre.split('.'),bb=y.pre.split('.');for(let i=0;i<Math.max(aa.length,bb.length);i++){if(aa[i]===undefined)return -1;if(bb[i]===undefined)return 1;if(aa[i]===bb[i])continue;const an=/^\d+$/.test(aa[i]),bn=/^\d+$/.test(bb[i]);return an&&bn?Math.sign(Number(aa[i])-Number(bb[i])):an!==bn?(an?-1:1):(aa[i]<bb[i]?-1:1);}return 0;
}
function inventory(root){
  const files=[];let bytes=0;root=fs.realpathSync(root);
  function walk(folder,relative=''){
    for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
      if(entry.isSymbolicLink())throw Error('资源包不能包含符号链接或目录联接。');
      const name=relative?relative+'/'+entry.name:entry.name;Packs.relativeFile(name);
      const file=path.join(folder,entry.name);
      if(entry.isDirectory())walk(file,name);
      else if(entry.isFile()&&/\.(?:json|md|txt|png|jpg|jpeg|webp|gif|ogg|wav|mp3|woff2)$/i.test(name)){
        const size=fs.statSync(file).size;bytes+=size;files.push({name,size});if(files.length>10000||bytes>1024*1024*1024)throw Error('资源包最多 10000 个文件、1 GB。');
      }
    }
  }
  walk(root);return {root,files,bytes};
}
function extensionManifest(root){
  const file=path.join(root,'character-pack.json');if(fs.statSync(file).size>65536)throw Error('素材包清单过大。');const m=JSON.parse(fs.readFileSync(file,'utf8'));
  if(m.formatVersion!==2||m.packageType!=='extension'||!validId(m.packageId)||!validId(m.targetCharacterId)||!validVersion(m.packageVersion)||typeof m.name!=='string'||!m.name.trim()||m.name.length>60||!Number.isSafeInteger(m.compatibleMajor)||m.compatibleMajor<0)throw Error('扩展素材包身份或兼容版本无效。');
  if(!m.entrypoints||Object.keys(m.entrypoints).some(k=>!['appearance','appearanceRules'].includes(k))||!m.entrypoints.appearance||!m.entrypoints.appearanceRules)throw Error('扩展素材包需要 appearance 和 appearanceRules 入口。');
  for(const file of Object.values(m.entrypoints)){Packs.relativeFile(file);if(!file.endsWith('.json')||!Packs.contained(fs.realpathSync(root),fs.realpathSync(path.join(root,file))))throw Error('扩展素材入口无效。');}
  const appearance=JSON.parse(fs.readFileSync(path.join(root,m.entrypoints.appearance),'utf8'));require('./anchors.js').validateExtension(appearance);
  if(Object.hasOwn(appearance.composition||{},'authoredActions')&&!require('./authored-action-metadata.cjs').validate(appearance.composition.authoredActions,appearance))throw Error('Invalid authored extension action metadata');
  return m;
}
function compose(base,extensions){
  if(!extensions.length)return base;
  const appearance=structuredClone(base.read('appearance')),rules=structuredClone(base.read('appearanceRules')),mounts=new Map(),extensionActions=[];
  // Preserve the behavior of unmapped legacy outfits even when a later authored
  // extension introduces per-outfit tables, including through composed wrappers.
  const faceFallback=base.extensionFaceFallback||Object.fromEntries(Object.entries(appearance.composition.poses).map(([pose,info])=>[pose,{eyes:info.runtimeEyesByOutfit?(info.runtimeEyes?.neutral?{neutral:info.runtimeEyes.neutral}:{}):{...(info.runtimeEyes||{})},mouths:info.runtimeMouthsByOutfit?{neutral:info.runtimeMouths?.neutral||[]}:structuredClone(info.runtimeMouths||{})}]));
  for(const {root,manifest:m}of extensions){
    if(m.targetCharacterId!==base.manifest.characterId||m.compatibleMajor!==Number(base.manifest.packageVersion.split('.')[0]))throw Error('扩展素材与角色版本不兼容：'+m.name);
    const prefix='extensions/'+m.packageId+'/'+m.packageVersion+'/',patch=JSON.parse(fs.readFileSync(path.join(root,m.entrypoints.appearance),'utf8')),r=JSON.parse(fs.readFileSync(path.join(root,m.entrypoints.appearanceRules),'utf8'));
    const anchored=require('./anchors.js').mergeExtension(appearance,patch);if(anchored.composition.anchorProfiles)appearance.composition.anchorProfiles=anchored.composition.anchorProfiles;const added=patch.composition?.assets||{},mapping=new Map(Object.keys(added).map(id=>[id,m.packageId+'.'+id]));
    function rewrite(value){if(typeof value==='string')return mapping.get(value)||value;if(Array.isArray(value))return value.map(rewrite);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,rewrite(v)]));return value;}
    for(const [id,asset]of Object.entries(added)){
      if(!asset||typeof asset.file!=='string'||!Number.isFinite(asset.x)||!Number.isFinite(asset.y)||!(asset.width>0&&asset.height>0)||!Number.isFinite(asset.order))throw Error('扩展图层参数无效：'+id);
      if(Object.hasOwn(appearance.composition.assets,mapping.get(id)))throw Error('扩展素材标识与已有资源冲突：'+id);
      Packs.relativeFile(asset.file);const full=fs.realpathSync(path.join(root,asset.file));if(!Packs.contained(root,full))throw Error('扩展图层越界。');
      appearance.composition.assets[mapping.get(id)]={...asset,file:prefix+asset.file};
    }
    let metadata=null;if(Object.hasOwn(patch.composition||{},'authoredActions')){
      metadata=patch.composition.authoredActions;if(!require('./authored-action-metadata.cjs').validate(metadata,patch))throw Error('Invalid authored extension action metadata');
      for(const s of metadata.states)extensionActions.push({pose:s.pose,outfit:s.outfit,expression:s.expression,action:s.action||'idle',fps:s.fps,loop:s.loop,files:s.frames.map(id=>prefix+added[id].file)});
    }
    for(const [pose,info]of Object.entries(patch.composition?.poses||{})){
      if(!appearance.composition.poses[pose])throw Error('扩展素材使用了角色不支持的姿态：'+pose);
      const targetInfo=appearance.composition.poses[pose],fallback=faceFallback[pose];
      if(metadata){
        for(const [key,kind]of [['runtimeEyesByOutfit','eyes'],['runtimeMouthsByOutfit','mouths']])if(!targetInfo[key])targetInfo[key]=Object.fromEntries(Object.keys(targetInfo.bodies||{}).map(outfit=>[outfit,structuredClone(fallback[kind])]));
      }
      for(const slot of ['bodies','headwear','waist'])for(const [id,value]of Object.entries(info[slot]||{})){
        const target=appearance.composition.poses[pose][slot]||={};if(Object.hasOwn(target,id))throw Error('扩展素材不能覆盖现有绑定：'+pose+':'+slot+':'+id);target[id]=rewrite(value);
        if(slot==='bodies')for(const [key,kind]of [['runtimeEyesByOutfit','eyes'],['runtimeMouthsByOutfit','mouths']])if(targetInfo[key])Object.defineProperty(targetInfo[key],id,{value:metadata?{}:structuredClone(fallback[kind]),enumerable:true,writable:true,configurable:true});
      }
      if(metadata)for(const state of metadata.states)if(state.pose===pose&&state.expression!=='neutral'&&(state.action||'idle')==='idle')targetInfo.runtimeEyesByOutfit[state.outfit][require('./expression.js').profiles[state.expression].eyes]=mapping.get(state.frames[0]);
    }
    for(const key of ['outfitNames','headNames','waistNames'])for(const [id,label]of Object.entries(r[key]||{})){
      if(Object.hasOwn(rules[key],id)||typeof label!=='string'||!label)throw Error('扩展素材选项重复或无效：'+id);rules[key][id]=label;
    }
    if(r.restrictedOutfits){if(!Array.isArray(r.restrictedOutfits))throw Error('扩展素材隐私标记无效。');rules.restrictedOutfits=[...new Set([...rules.restrictedOutfits,...r.restrictedOutfits])];}
    mounts.set(prefix,root);
  }
  const combined=Object.create(base);combined.cache=new Map(base.cache);combined.cache.set('appearance',appearance);combined.cache.set('appearanceRules',rules);
  combined.file=relative=>{
    Packs.relativeFile(relative);
    for(const [prefix,root]of mounts)if(relative.startsWith(prefix)){const real=fs.realpathSync(path.join(root,relative.slice(prefix.length)));if(!Packs.contained(root,real)||!fs.statSync(real).isFile())throw Error('扩展素材路径无效。');return real;}
    return base.file(relative);
  };
  combined.extensions=extensions.map(e=>({packageId:e.manifest.packageId,name:e.manifest.name,packageVersion:e.manifest.packageVersion}));combined.extensionFaceFallback=faceFallback;combined.validate({validateTheme:false});
  combined.authoredActions=()=>{const rows=base.authoredActions();for(const row of extensionActions)for(const file of row.files)combined.file(file);return [...rows,...extensionActions];};return combined;
}
class CharacterLibrary{
  constructor(userData,{builtinRoot=path.join(__dirname,'../../assets')}={}){
    this.root=path.resolve(userData);this.home=path.join(this.root,'character-library');this.file=path.join(this.home,'registry.json');this.builtin=null;this.error='';
    if(builtinRoot&&fs.existsSync(path.join(builtinRoot,'character-pack.json')))try{this.builtin=new Packs.CharacterPack(builtinRoot);this.builtin.validate();}catch(error){this.builtin=null;this.error='内置角色无法加载：'+error.message;}
    this.registry={version:1,activeId:this.builtin?.manifest.characterId||null,activeVersion:this.builtin?'bundled':null,packages:{}};
    if(fs.existsSync(this.file))try{
      const raw=JSON.parse(fs.readFileSync(this.file,'utf8')),selection=raw.activeId===null&&raw.activeVersion===null||validId(raw.activeId)&&(raw.activeVersion==='bundled'||validVersion(raw.activeVersion));if(raw.version!==1||!selection||!raw.packages||Array.isArray(raw.packages))throw Error('无效索引');
      for(const [id,p]of Object.entries(raw.packages)){if(!validId(id)||!['character','extension'].includes(p.type)||!validVersion(p.current)||!Array.isArray(p.versions)||p.versions.some(v=>!validVersion(v))||!p.versions.includes(p.current))throw Error('无效版本记录');}
      this.registry=raw;
    }catch{this.readOnly=true;this.error='角色资源库索引无法读取，原文件已保留。';}
    this.previews=new Map();this.summaryCache=new Map();this.packCache=new Map();
  }
  save(next){if(this.readOnly)throw Error(this.error);atomic(this.file,next);this.registry=next;}
  versionRoot(id,version){if(!validId(id)||!validVersion(version))throw Error('角色版本无效。');return path.join(this.home,'packages',id,version);}
  baseSource(id,version){
    if(this.builtin&&id===this.builtin.manifest.characterId&&version==='bundled')return this.builtin;
    const entry=this.registry.packages[id];if(!entry||entry.type!=='character'||!entry.versions.includes(version))throw Error('角色包未安装。');
    const root=this.versionRoot(id,version),real=fs.realpathSync(root),key=id+'@'+version,cached=this.packCache.get(key);
    const signature=files=>JSON.stringify(files.map(file=>{const stat=fs.statSync(path.join(real,file));return [file,stat.size,stat.mtimeMs,stat.ctimeMs];}));
    let pack;if(cached&&cached.root===real&&cached.signature===signature(cached.files))pack=cached.pack;
    else {pack=new Packs.CharacterPack(real);if(pack.manifest.characterId!==id||pack.manifest.packageVersion!==version)throw Error('角色包身份与索引不一致。');pack.validate({validateTheme:false});const files=['character-pack.json',...Object.values(pack.manifest.entrypoints)];this.packCache.set(key,{root:real,files,signature:signature(files),pack});}
    return pack;
  }
  base(id,version){
    const pack=this.baseSource(id,version);
    if(pack===this.builtin)return pack;
    // Consumers get independent mutable snapshots; only read-only source metadata
    // is cached. Media is still resolved through contained real paths per access.
    const copy=Object.create(pack);copy.manifest=structuredClone(pack.manifest);copy.cache=new Map([...pack.cache].map(([name,value])=>[name,structuredClone(value)]));return copy;
  }
  // Extensions only modify appearance; return an isolated profile without
  // cloning every cached image/appearance entry for relationship lookups.
  readProfile(id,version){return structuredClone(this.baseSource(id,version).read('profile'));}
  resolve(id=this.registry.activeId,version=this.registry.activeVersion,{excludeExtension}={}){
    const base=this.base(id,version),extensions=[];
    for(const [packageId,p]of Object.entries(this.registry.packages))if(p.type==='extension'&&p.enabled!==false&&packageId!==excludeExtension){
      const root=fs.realpathSync(this.versionRoot(packageId,p.current)),manifest=extensionManifest(root);
      if(manifest.packageId!==packageId||manifest.packageVersion!==p.current)throw Error('扩展素材身份与索引不一致。');
      if(manifest.targetCharacterId===id)extensions.push({root,manifest});
    }
    return compose(base,extensions);
  }
  summary(id,version){
    const key=id+'@'+version,cached=this.summaryCache.get(key),root=this.versionRoot(id,version);
    const fingerprint=files=>files.map(file=>{const full=fs.realpathSync(path.join(root,file)),stat=fs.statSync(full);if(!Packs.contained(fs.realpathSync(root),full))throw Error('角色摘要路径越界');return [file,stat.size,stat.mtimeMs,stat.ctimeMs];});
    if(cached&&JSON.stringify(fingerprint(cached.files))===cached.signature)return structuredClone(cached.value);
    const pack=this.base(id,version),files=['character-pack.json',...Object.values(pack.manifest.entrypoints)],value=pack.summary();
    this.summaryCache.set(key,{files,signature:JSON.stringify(fingerprint(files)),value:structuredClone(value)});return value;
  }
  selected(){if(this.registry.activeId===null)return this.builtin;try{return this.resolve();}catch(error){this.error='当前角色或扩展素材无法加载，原资料已保留：'+error.message;return null;}}
  view(){
    const items=this.builtin?[{...this.builtin.summary(),version:'bundled',builtin:true}]:[],extensions=[],errors=[];
    for(const [id,p]of Object.entries(this.registry.packages))for(const version of p.versions)try{
      if(p.type==='character')items.push({...this.summary(id,version),version,builtin:false,current:p.current===version});
      else{const m=extensionManifest(this.versionRoot(id,version));extensions.push({...m,enabled:p.enabled!==false,current:p.current===version});}
    }catch(error){errors.push({id,version,error:error.message});}
    return {activeId:this.registry.activeId,activeVersion:this.registry.activeVersion,items,extensions,error:this.error,errors};
  }
  preview(folder){
    if(this.readOnly)throw Error(this.error);const listing=inventory(folder),file=path.join(listing.root,'character-pack.json');if(!fs.existsSync(file))throw Error('请选择包含 character-pack.json 的资源包文件夹。');if(fs.statSync(file).size>65536)throw Error('资源包清单过大。');
    const raw=JSON.parse(fs.readFileSync(file,'utf8'));let info;
    if(raw.packageType==='extension')info=extensionManifest(listing.root);
    else{const pack=new Packs.CharacterPack(listing.root);info=pack.validate();}
    const id=info.packageId||info.characterId,entry=this.registry.packages[id];
    if(entry?.versions.includes(info.packageVersion))throw Error('该版本已经安装；更新素材请提升包版本。');
    if(entry&&entry.type!==info.packageType)throw Error('资源包 ID 已被其他包类型使用。');
    if(info.packageType==='extension'){
      const targetVersion=this.registry.packages[info.targetCharacterId]?.current||(info.targetCharacterId===this.builtin?.manifest.characterId?'bundled':undefined);
      const target=this.resolve(info.targetCharacterId,targetVersion,{excludeExtension:id});
      compose(target,[{root:listing.root,manifest:info}]);
    }
    const fingerprint=crypto.createHash('sha256');for(const f of listing.files)fingerprint.update(f.name).update(fs.readFileSync(path.join(listing.root,f.name)));
    const token=crypto.randomUUID();this.previews.clear();this.previews.set(token,{listing,info,digest:fingerprint.digest('hex'),time:Date.now()});
    return {token,info,files:listing.files.length,bytes:listing.bytes,update:!!entry,downgrade:!!entry&&compareVersions(info.packageVersion,entry.current)<0};
  }
  install(token){
    const pending=this.previews.get(token);this.previews.delete(token);if(!pending||Date.now()-pending.time>10*60000)throw Error('导入预览已过期，请重新选择资源包。');
    const {listing,info}=pending,id=info.packageId||info.characterId,dest=this.versionRoot(id,info.packageVersion);if(fs.existsSync(dest))throw Error('该资源版本目录已存在，未覆盖。');
    fs.mkdirSync(this.home,{recursive:true});const staging=fs.mkdtempSync(path.join(this.home,'.incoming-'));
    try{
      const hash=crypto.createHash('sha256');for(const f of listing.files){const source=fs.realpathSync(path.join(listing.root,f.name));if(!Packs.contained(listing.root,source))throw Error('导入期间资源路径发生变化。');const bytes=fs.readFileSync(source);hash.update(f.name).update(bytes);const target=path.join(staging,f.name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);}
      if(hash.digest('hex')!==pending.digest)throw Error('导入期间资源已改变，请重新预览。');
      if(info.packageType==='extension')extensionManifest(staging);else new Packs.CharacterPack(staging).validate();
      fs.mkdirSync(path.dirname(dest),{recursive:true});fs.renameSync(staging,dest);
      const next=structuredClone(this.registry),previous=next.packages[id];next.packages[id]={type:info.packageType,current:info.packageVersion,versions:[...(previous?.versions||[]),info.packageVersion],enabled:previous?.enabled!==false};
      try{this.save(next);}catch(error){
        // Only this import owns dest. Retain its bytes outside the version slot
        // so a fresh preview can retry after the registry write is repaired.
        const retained=path.resolve(this.home,'.failed-import-'+crypto.randomUUID()),home=fs.realpathSync(this.home);
        try{
          if(!Packs.contained(home,fs.realpathSync(dest))||!Packs.contained(home,retained))throw Error('导入保留路径异常');
          fs.renameSync(dest,retained);
        }catch(recovery){throw new AggregateError([error,recovery],'导入索引未能保存，未登记的资源已保留；版本目录尚未释放，请检查存储后再重试。');}
        throw error;
      }
      return {ok:true,info,restartRequired:info.packageType==='extension'&&info.targetCharacterId===next.activeId};
    }finally{if(fs.existsSync(staging)&&Packs.contained(this.home,fs.realpathSync(staging)))fs.rmSync(staging,{recursive:true,force:true});}
  }
  select(id,version){this.resolve(id,version);this.save({...this.registry,activeId:id,activeVersion:version});this.error='';return {ok:true,restartRequired:true};}
  enable(packageId,enabled){const p=this.registry.packages[packageId];if(p?.type!=='extension')throw Error('扩展素材不存在。');const next=structuredClone(this.registry);next.packages[packageId].enabled=enabled===true;
    if(enabled===true){const manifest=extensionManifest(this.versionRoot(packageId,p.current));if(manifest.packageId!==packageId||manifest.packageVersion!==p.current)throw Error('扩展素材身份与索引不一致。');
      const version=this.registry.packages[manifest.targetCharacterId]?.current||(manifest.targetCharacterId===this.builtin?.manifest.characterId?'bundled':undefined),old=this.registry;this.registry=next;try{this.resolve(manifest.targetCharacterId,version);}finally{this.registry=old;}}
    this.save(next);return {ok:true,restartRequired:true};}
}
module.exports={CharacterLibrary,compareVersions,inventory,extensionManifest,compose,atomic};
