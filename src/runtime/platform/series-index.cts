// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Only authored resources and explicit bindings belong here, never personal saves.
const Identity=require('./series-identities.cjs'),{hash}=Identity;
const readSourceProfile=(library,id,version)=>typeof library.readProfile==='function'?library.readProfile(id,version):library.resolve(id,version).read('profile');
function validate(value){
  if(value===undefined)return {version:1,bindings:[]};
  if(value?.version!==1||!Array.isArray(value.bindings)||value.bindings.length>1000)throw Error('系列身份绑定损坏，原资料已保留');
  const seen=new Set();
  for(const row of value.bindings){
    if(!row||!['characterId','version','relationId','targetCharacterId','targetVersion','sourceHash','targetHash'].every(k=>typeof row[k]==='string'&&row[k].length>0&&row[k].length<=200))throw Error('系列身份绑定无效');
    const key=JSON.stringify([row.characterId,row.version,row.relationId]);if(seen.has(key))throw Error('系列身份绑定重复');seen.add(key);
  }
  return structuredClone(value);
}
class SeriesIndex{
  constructor({settings,library,content}){Object.assign(this,{settings,library,content});this.cached=null;}
  read(core=this.settings.core()){return validate(core.data.seriesBindings);}
  versions(view=this.library.view()){
    const rows=new Map(),compare=require('../character-library.cjs').compareVersions;
    for(const row of view.items){const old=rows.get(row.characterId);if(!old||compare(row.packageVersion,old.packageVersion)>0)rows.set(row.characterId,row);}
    const active=view.items.find(i=>i.characterId===view.activeId&&i.version===view.activeVersion);if(active)rows.set(active.characterId,active);
    for(const live of this.settings.liveRoles?.values()||[]){const row=view.items.find(i=>i.characterId===live.characterId&&i.version===live.version);if(row)rows.set(row.characterId,row);}
    return rows;
  }
  self(characterId,version,profile){
    Identity.validateProfile(profile);const reviewed=Identity.review(characterId,profile),declared=profile.identity?.entityId;
    return {entityId:Identity.canonical(declared||characterId),subjectIds:[...new Set(['self',...(profile.identity?.subjectIds||[]),...(reviewed?.valid?reviewed.subjectIds:[])])],status:declared?'declared':reviewed?.valid?'reviewed':'installed'};
  }
  context(rows=this.versions(),{profiles,groups,bindings=this.read().bindings}={}){
    const identities=new Map(),entities=new Map();
    for(const row of rows.values()){
      let profile;try{profile=profiles?profiles.get(row.characterId):readSourceProfile(this.library,row.characterId,row.version);if(!profile)continue;}catch{continue;}
      const self=this.self(row.characterId,row.version,profile),item={...row,...self,profile,hash:hash(profile),groupId:groups?groups.get(row.characterId):this.content.groupFor(row.characterId)};
      const key=JSON.stringify([item.groupId,self.entityId]);if(entities.has(key))throw Error('同一分类的已安装角色声明了重复人物身份');
      identities.set(row.characterId,item);entities.set(key,item);
    }
    return {rows,identities,entities,bindings,groups};
  }
  bind(input){
    const {data,revision}=this.settings.core();if(input.revision!==revision)throw Error('设置已改变，请重新载入');
    const source=this.library.resolve(input.characterId,input.version),target=this.library.resolve(input.targetCharacterId,input.targetVersion);
    if(input.characterId===input.targetCharacterId||this.content.groupFor(input.characterId)!==this.content.groupFor(input.targetCharacterId))throw Error('只能绑定同系列的其他有效角色身份');
    const profile=source.read('profile'),relation=profile.relationships?.find(r=>r.id===input.relationId),targetSelf=this.self(input.targetCharacterId,input.targetVersion,target.read('profile'));
    if(!relation||relation.characterId&&relation.characterId!==input.targetCharacterId||relation.entityId&&Identity.canonical(relation.entityId)!==targetSelf.entityId)throw Error('关系条目不存在或与角色包声明冲突');
    const saved=validate(data.seriesBindings),row={characterId:input.characterId,version:input.version,relationId:input.relationId,targetCharacterId:input.targetCharacterId,targetVersion:input.targetVersion,sourceHash:hash(profile),targetHash:hash(target.read('profile'))};
    saved.bindings=saved.bindings.filter(r=>!(r.characterId===row.characterId&&r.version===row.version&&r.relationId===row.relationId));saved.bindings.push(row);
    data.seriesBindings=saved;this.settings.writeCore(data,revision);this.cached=null;return {ok:true};
  }
  bindingTargets(input){return this.read().bindings.filter(r=>r.characterId===input.characterId&&r.relationId===input.relationId).map(r=>r.targetCharacterId);}
  unbind(input){
    const {data,revision}=this.settings.core();if(input.revision!==revision)throw Error('设置已改变，请重新载入');this.library.resolve(input.characterId,input.version);
    const saved=validate(data.seriesBindings);saved.bindings=saved.bindings.filter(r=>!(r.characterId===input.characterId&&r.relationId===input.relationId));
    data.seriesBindings=saved;this.settings.writeCore(data,revision);this.cached=null;return {ok:true};
  }
  resolve(characterId,version,relation,versions,context){
    const rows=versions||this.versions(),ctx=context||this.context(rows),groupId=ctx.groups?ctx.groups.get(characterId):this.content.groupFor(characterId);
    let packProfile;try{packProfile=ctx.identities.get(characterId)?.version===version?ctx.identities.get(characterId).profile:readSourceProfile(this.library,characterId,version);}catch{return {status:'stale',warning:'系列身份绑定引用已失效，请复核：'+relation.id};}
    const target=(entityId,declaredCharacterId,status)=>{
      entityId=Identity.canonical(entityId);
      const installed=declaredCharacterId?ctx.identities.get(declaredCharacterId):ctx.entities.get(JSON.stringify([groupId,entityId]));
      const declaredGroup=declaredCharacterId&&(ctx.groups?ctx.groups.get(declaredCharacterId):this.library.view().items.some(i=>i.characterId===declaredCharacterId)&&this.content.groupFor(declaredCharacterId));
      if(declaredGroup&&declaredGroup!==groupId)throw Error('人物关系不能跨作品分类绑定');
      if(installed&&installed.groupId!==groupId)throw Error('人物关系不能跨作品分类绑定');
      if(installed&&entityId&&installed.entityId!==entityId)throw Error('关系人物身份与角色包声明冲突');
      return {entityId:installed?.entityId||entityId||declaredCharacterId,...(installed?{characterId:installed.characterId}:{}),status};
    };
    if(relation.characterId||relation.entityId)return target(relation.entityId,relation.characterId,'declared');
    const bindings=ctx.bindings,row=bindings.find(r=>r.characterId===characterId&&r.version===version&&r.relationId===relation.id),stale=()=>({status:'stale',warning:'系列身份绑定引用已失效，请复核：'+relation.id});
    if(row){
      try{
        const selected=rows.get(row.targetCharacterId),targetVersion=selected?.version||row.targetVersion;
        if(!selected||targetVersion!==row.targetVersion||groupId!==(ctx.groups?ctx.groups.get(row.targetCharacterId):this.content.groupFor(row.targetCharacterId))||hash(packProfile)!==row.sourceHash||(ctx.identities.get(row.targetCharacterId)?.hash??hash(readSourceProfile(this.library,row.targetCharacterId,targetVersion)))!==row.targetHash)return stale();
        return target(undefined,row.targetCharacterId,'manual');
      }catch{return stale();}
    }
    if(bindings.some(r=>r.characterId===characterId&&r.relationId===relation.id))return stale();
    const reviewed=Identity.review(characterId,packProfile);
    if(reviewed?.valid&&Object.hasOwn(reviewed.relations,relation.id))return target('example-work.'+reviewed.relations[relation.id],undefined,'reviewed');
    return reviewed&&!reviewed.valid?{status:'stale',warning:'已审核身份映射的资料已变化，请复核：'+relation.id}:{status:'pending'};
  }
  view(input){
    const view=this.library.view(),core=this.settings.core(),{revision}=core,bindings=this.read(core).bindings;
    const groups=new Map(view.items.map(row=>[row.characterId,this.content.groupFor(row.characterId,row.presentation??{},core.data)]));
    const group=this.content.groupFor(input.characterId,view.items.find(row=>row.characterId===input.characterId)?.presentation,core.data);
    const candidates=view.items.filter(row=>row.characterId!==input.characterId&&groups.get(row.characterId)===group);
    const rows=new Map([...this.versions(view)].filter(([id])=>groups.get(id)===group));
    const selected=view.items.find(row=>row.characterId===input.characterId&&row.version===input.version);
    if(selected)rows.set(selected.characterId,selected);
    const read=(id,version)=>this.library.sourcePack?.(id,version,{refresh:false})?.read('profile')??readSourceProfile(this.library,id,version);
    const profile=read(input.characterId,input.version),profiles=new Map([[input.characterId,profile]]);
    for(const row of rows.values())if(!profiles.has(row.characterId))try{profiles.set(row.characterId,read(row.characterId,row.version));}catch{}
    const ctx=this.context(rows,{groups,profiles,bindings});
    return {revision,relations:(profile.relationships||[]).map(r=>{const resolved=this.resolve(input.characterId,input.version,r,ctx.rows,ctx);return {id:r.id,name:r.name,declared:r.characterId||r.entityId||null,...resolved,targetName:resolved.characterId?ctx.identities.get(resolved.characterId)?.name:resolved.entityId?Identity.name(resolved.entityId)||r.name:null,manual:bindings.some(b=>b.characterId===input.characterId&&b.relationId===r.id)};}),candidates};
  }
  snapshot(){
    const core=this.settings.core(),ctx=this.context(),key=core.revision+JSON.stringify([...ctx.identities.values()].map(i=>[i.characterId,i.version,i.groupId,i.hash]));
    if(this.cached?.key===key)return this.cached.value;
    const value=Object.freeze([...ctx.identities.values()].map(row=>Object.freeze({characterId:row.characterId,version:row.version,entityId:row.entityId,groupId:row.groupId,name:row.name,relations:Object.freeze((row.profile.relationships||[]).map(r=>Object.freeze({id:r.id,name:r.name,...this.resolve(row.characterId,row.version,r,ctx.rows,ctx)})))})));
    this.cached={key,value};return value;
  }
}
module.exports={SeriesIndex,validate};
