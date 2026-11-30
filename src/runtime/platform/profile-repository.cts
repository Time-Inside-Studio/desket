// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const C=require('./contracts.cjs'),Packs=require('../character-pack.cjs');
const IndexLock=require('./profile-index-lock.cjs');
const FILE='platform-profiles.json',FORMAT='pet-platform-profiles',MAX_BYTES=1024*1024;
const messages={damaged:'档案身份索引无法读取，原文件已保留。',changed:'档案身份索引已改变，请重新打开平台后重试。',busy:'档案身份索引正被使用或存在未完成操作，请保留原文件并重试。',path:'档案资料路径无效或包含目录链接，原资料未修改。',io:'档案身份保存失败，请检查磁盘空间和目录权限。'};
function failure(code){const error=Error(messages[code]);error.code='PROFILES_'+code.toUpperCase();return error;}
function validateIndex(value){
  if(!value||Object.keys(value).sort().join(',')!=='format,profiles,schemaVersion'||value.format!==FORMAT||value.schemaVersion!==1||!Array.isArray(value.profiles)||value.profiles.length>1000)throw failure('damaged');
  const characters=new Set(),ids=new Set();
  for(const row of value.profiles){
    if(!row||Object.keys(row).sort().join(',')!=='characterId,profileId,schemaVersion,storage'||row.storage!=='legacy-primary')throw failure('damaged');
    if(!C.is('profile',{schemaVersion:row.schemaVersion,profileId:row.profileId,characterId:row.characterId})||characters.has(row.characterId)||ids.has(row.profileId))throw failure('damaged');
    characters.add(row.characterId);ids.add(row.profileId);
  }
  return value;
}
class ProfileRepository{
  #root;#file;#bytes=null;#index;#problem=null;
  constructor(root){
    this.#root=path.resolve(root);this.#file=path.join(this.#root,FILE);
    this.#index=C.freeze({format:FORMAT,schemaVersion:1,profiles:[]});
    try{this.#bytes=this.#read();if(this.#bytes)this.#index=C.freeze(validateIndex(JSON.parse(this.#bytes.toString('utf8'))));}
    catch(error){this.#problem=error.code==='PROFILES_PATH'?'path':'damaged';}
  }
  get file(){return this.#file;}
  get error(){return this.#problem?messages[this.#problem]:'';}
  #safe(file,directory=false){
    const relative=path.relative(this.#root,file);
    if(relative.startsWith('..')||path.isAbsolute(relative))throw failure('path');
    let cursor=this.#root;
    for(const part of ['',...relative.split(path.sep).filter(Boolean)]){
      if(part)cursor=path.join(cursor,part);
      try{const stat=fs.lstatSync(cursor);if(stat.isSymbolicLink()||((cursor!==file||directory)&&!stat.isDirectory()))throw failure('path');}
      catch(error){if(error.code!=='ENOENT')throw failure('path');}
    }
  }
  #read(){
    this.#safe(this.#file);
    try{
      const stat=fs.lstatSync(this.#file);
      if(!stat.isFile()||stat.size>MAX_BYTES||stat.nlink>1)throw failure('damaged');
      const bytes=fs.readFileSync(this.#file);if(bytes.length>MAX_BYTES)throw failure('damaged');return bytes;
    }catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
  #fresh(){
    if(this.#problem)throw failure(this.#problem);
    let current;try{current=this.#read();}catch(error){throw error.code?.startsWith('PROFILES_')?error:failure('io');}
    if(current===null?this.#bytes!==null:this.#bytes===null||!current.equals(this.#bytes))throw failure('changed');
  }
  #location(characterId){
    C.assert('name',characterId);
    if(/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(characterId))throw failure('path');
    const dataRoot=Packs.storageRoot(this.#root,characterId);this.#safe(dataRoot,true);return dataRoot;
  }
  #write(next){
    validateIndex(next);
    const lock=this.#file+'.lock',temporary=this.#file+'.tmp-'+randomUUID();let release,staged=false;
    try{
      this.#safe(lock);this.#safe(temporary);fs.mkdirSync(this.#root,{recursive:true});
      try{release=IndexLock.acquire(lock);}catch(error){if(error.code==='EEXIST')throw failure('busy');throw error;}
      this.#fresh();
      const bytes=Buffer.from(JSON.stringify(next,null,2)+'\n');
      const temp=fs.openSync(temporary,'wx');staged=true;
      try{fs.writeFileSync(temp,bytes);fs.fsyncSync(temp);}finally{fs.closeSync(temp);}
      release.verify();fs.renameSync(temporary,this.#file);staged=false;this.#bytes=bytes;this.#index=C.freeze(next);
    }catch(error){throw error.code?.startsWith('PROFILES_')?error:failure('io');}
    finally{
      if(staged)try{fs.unlinkSync(temporary);}catch{}
      if(release)try{release();}catch{}
    }
  }
  findPrimary(characterId){
    const dataRoot=this.#location(characterId);this.#fresh();
    const row=this.#index.profiles.find(item=>item.characterId===characterId);
    if(!row)return null;
    return C.freeze({profile:{schemaVersion:1,profileId:row.profileId,characterId},dataRoot});
  }
  listPrimary(){this.#fresh();return this.#index.profiles.map(row=>this.findPrimary(row.characterId));}
  ensurePrimary(characterId){
    const found=this.findPrimary(characterId);if(found)return found;
    const next=structuredClone(this.#index);
    next.profiles.push({schemaVersion:1,profileId:randomUUID(),characterId,storage:'legacy-primary'});
    this.#write(next);return this.findPrimary(characterId);
  }
  bindPrimary(pack,{worldId,instanceId=randomUUID()}={}){
    // Validate the entire requested binding before creating persistent metadata.
    C.assert('pack',pack);C.assert('uuid',worldId);C.assert('uuid',instanceId);
    const resolved=this.ensurePrimary(pack.characterId),profile=resolved.profile;
    const instance={schemaVersion:1,characterId:pack.characterId,packageVersion:pack.packageVersion,profileId:profile.profileId,worldId,instanceId};
    return C.freeze({binding:{pack:{...pack},profile:{...profile},instance},dataRoot:resolved.dataRoot});
  }
}
module.exports={ProfileRepository,validateIndex,FILE,FORMAT};
