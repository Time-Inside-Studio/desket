// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const M=require('./workshop-model.js');
const C=require('./composition.js');
const uuid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s);
class AppearancePresets{
  constructor(dataDir,manifest,builtins=null,{composition=C,file}={}){this.composition=composition;this.builtinFile=file||((relative)=>require('./character-pack.cjs').active().file(relative));this.root=path.join(dataDir,'workshop');this.manifest=manifest;this.builtins=builtins;this.hidden=[];this.presetFile=path.join(this.root,'appearance-edits.json');this.presetRaw={};this.substates={};this.assetPrivacy={};this.appearanceEdits={version:3,revision:0,entries:{},substates:{},assetPrivacy:{}};this.presetError='';this.readPresets();}
  hasAsset(id){return Object.hasOwn(this.manifest.composition.assets,id)||typeof id==='string'&&/^user-[a-f0-9]{32}$/.test(id)&&fs.existsSync(path.join(this.root,'images',id+'.png'));}
  file(id){if(!/^user-[a-f0-9]{32}$/.test(id))throw new Error('图片标识无效。');const local=path.join(this.root,'images',id+'.png'),builtin=this.manifest.composition.assets[id];return fs.existsSync(local)||!builtin?local:this.builtinFile(builtin.file);}
  assetRestricted(id){return !!(this.manifest.composition.assets[id]?.restricted||this.assetPrivacy[id]);}
  validate(raw){const project=M.validate(raw,id=>this.hasAsset(id));const restricted=new Set(Object.values(this.manifest.composition.poses).flatMap(p=>Object.keys(this.composition.outfitNames).filter(outfit=>this.composition.restricted({outfit})).flatMap(k=>Object.values(p.bodies[k]||{}))));if(project.states.some(s=>s.layers.some(l=>l.frames.some(id=>restricted.has(id)||this.assetRestricted(id)))))project.restricted=true;return project;}
  projectPath(id){if(!uuid(id))throw new Error('服饰标识无效。');return path.join(this.root,'projects',id+'.json');}
  list(){const projects=[],errors=[];for(const name of fs.readdirSync(path.join(this.root,'projects'))){if(!name.endsWith('.json'))continue;try{const p=this.load(name.slice(0,-5));projects.push({id:p.id,name:p.name,states:p.states.length});}catch{errors.push(name+' 无法读取，原文件已保留。');}}return {projects,errors};}
  load(id){const file=this.projectPath(id);if(fs.statSync(file).size>4*1024*1024)throw new Error('服饰项目过大。');const project=this.validate(JSON.parse(fs.readFileSync(file,'utf8')));if(project.id!==id)throw new Error('项目标识与文件不一致。');return project;}
  presetTarget(outfit,pose){if(!Object.hasOwn(this.composition.outfitNames,outfit)||!Object.hasOwn(this.composition.poseNames,pose)||!this.manifest.composition.poses[pose]?.bodies[outfit])throw new Error('此服饰没有所选姿态的原作素材。');return this.composition.editKey(outfit,pose);}
  presetTemplate(outfit,pose){
    this.presetTarget(outfit,pose);const info=this.manifest.composition.poses[pose],p=M.outfit(this.composition.outfitNames[outfit]+' · '+this.composition.poseNames[pose]);
    p.width=info.width;p.height=info.height;p.restricted=this.composition.restricted({outfit});const s=p.states[0];s.name=this.composition.poseNames[pose];
    const slots={body:info.bodies[outfit].default,eyes:info.runtimeEyes?.neutral,mouth:info.runtimeMouths?.neutral?.[0],blush:info.runtimeBlush,
      waist:outfit==='work'?Object.values(info.waist)[0]:null,headwear:Object.entries(info.headwear).find(([key])=>key!=='helmet'||outfit==='work')?.[1]};
    s.layers=Object.entries(slots).filter(([,asset])=>asset).map(([slot,asset])=>({...M.layer(asset,this.composition.editSlots[slot]),slot,follow:true}));
    s.layers.sort((a,b)=>this.manifest.composition.assets[a.frames[0]].order-this.manifest.composition.assets[b.frames[0]].order);return p;
  }
  validatePreset(outfit,pose,raw){
    this.presetTarget(outfit,pose);const p=this.validate(raw),info=this.manifest.composition.poses[pose];
    if(p.states.length!==1||p.width!==info.width||p.height!==info.height)throw new Error('直接编辑只修改当前服饰的一种姿态，画布尺寸须与原作一致。');
    const layers=p.states[0].layers,slots=layers.filter(l=>l.slot).map(l=>l.slot);
    if(new Set(slots).size!==slots.length||info.back&&slots.some(s=>['eyes','mouth','blush'].includes(s)))throw new Error('自动图层角色重复，或与背面姿态不兼容。');
    if(layers.reduce((n,l)=>n+l.frames.length,0)>64)throw new Error('此姿态的图层图片帧合计最多 64 张。');
    if(!layers.some(l=>l.visible))throw new Error('至少保留一个可见图层。');
    p.restricted=p.restricted||this.composition.restricted({outfit});return p;
  }
  readPresets(){
    if(!fs.existsSync(this.presetFile)){if(this.builtins)this.applyBuiltins({version:3,entries:{},substates:{},assetPrivacy:{}});return;}
    try{
      if(fs.statSync(this.presetFile).size>8*1024*1024)throw new Error('文件过大');
      let raw=JSON.parse(fs.readFileSync(this.presetFile,'utf8'));
      if(![1,2,3].includes(raw?.version)||!raw.entries||Array.isArray(raw.entries)||typeof raw.entries!=='object')throw new Error('文件格式无效');
      if(this.builtins)raw=this.applyBuiltins(raw);
      if(![1,2,3].includes(raw.version)||!raw.entries||Array.isArray(raw.entries)||typeof raw.entries!=='object')throw new Error('文件格式无效');
      const sourceStates=raw.version===1?{}:raw.substates,substates={};
      if(!sourceStates||Array.isArray(sourceStates)||typeof sourceStates!=='object')throw new Error('子状态格式无效');
      for(const [scope,items] of Object.entries(sourceStates)){
        if(!Array.isArray(items)||items.length>32+(this.builtins?.substates?.[scope]?.length||0))throw new Error('子状态格式无效');
        const ids=new Set(),names=new Set(['默认']);for(const item of items){if(!item||!uuid(item.id)||ids.has(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.length>80||names.has(item.name))throw new Error('子状态格式无效');ids.add(item.id);names.add(item.name);}
        if(raw.version===2){
          if(!Object.hasOwn(this.composition.outfitNames,scope))throw new Error('服饰格式无效');
          // Legacy states covered all supported poses; preserve each name and override in its own scope.
          for(const pose of Object.keys(this.composition.poseNames))if(this.manifest.composition.poses[pose]?.bodies[scope])substates[this.composition.editKey(scope,pose)]=M.clone(items);
        }else{const [pose,outfit,...rest]=scope.split(':');if(rest.length||this.presetTarget(outfit,pose)!==scope)throw new Error('姿态格式无效');substates[scope]=items;}
      }
      const privacy=raw.version===3?raw.assetPrivacy||{}:{};
      if(!privacy||Array.isArray(privacy)||typeof privacy!=='object'||Object.entries(privacy).some(([id,value])=>value!==true||!Object.hasOwn(this.manifest.composition.assets,id)&&!/^user-[a-f0-9]{32}$/.test(id)))throw new Error('素材成人标记无效');
      this.presetRaw=raw.entries;this.substates=substates;this.assetPrivacy=privacy;this.presetBackupVersion=raw.version<3?raw.version:null;this.presetError='';this.presetFatal=false;
      this.appearanceEdits={version:3,revision:Number.isSafeInteger(raw.revision)?raw.revision:0,entries:{},substates:M.clone(substates),assetPrivacy:{...privacy}};
      for(const [key,p] of Object.entries(raw.entries)){try{const [pose,outfit,id='default',...rest]=key.split(':');if(rest.length||key!==this.presetKey(outfit,pose,id))throw new Error('标识无效');this.appearanceEdits.entries[key]=this.validatePreset(outfit,pose,p);}catch{this.presetError='部分服饰修改无法读取，已使用原版；原文件仍保留。';}}
    }catch{this.presetFatal=true;this.presetError='服饰修改文件损坏，原文件已保留；为避免丢失数据，暂不覆盖保存。';}
  }
  applyBuiltins(personal){
    if(personal.version<3){
      const migrated={};
      if(personal.version===2)for(const [outfit,items] of Object.entries(personal.substates||{})){
        if(!Object.hasOwn(this.composition.outfitNames,outfit)||!Array.isArray(items))throw new Error('旧子状态格式无效');
        for(const pose of Object.keys(this.composition.poseNames))if(this.manifest.composition.poses[pose]?.bodies[outfit])migrated[this.composition.editKey(outfit,pose)]=items;
      }
      personal={...personal,version:3,substates:migrated};
    }
    this.hidden=Array.isArray(personal.hidden)?personal.hidden.filter(k=>typeof k==='string'):[];
    const hidden=new Set(this.hidden),base=this.builtins,entries={...base.entries,...personal.entries},substates={};
    for(const scope of new Set([...Object.keys(base.substates||{}),...Object.keys(personal.substates||{})])){
      const items=new Map((base.substates?.[scope]||[]).filter(s=>!hidden.has(scope+':'+s.id)).map(s=>[s.id,s]));
      for(const s of personal.substates?.[scope]||[])if(!hidden.has(scope+':'+s.id))items.set(s.id,{...items.get(s.id),...s});
      substates[scope]=[...items.values()];
    }
    for(const key of hidden)delete entries[key];
    const merged={...personal,version:3,entries,substates,assetPrivacy:{...base.assetPrivacy,...personal.assetPrivacy}};
    if(!fs.existsSync(this.presetFile)){
      this.presetRaw=entries;this.substates=substates;this.assetPrivacy=merged.assetPrivacy;
      this.appearanceEdits={version:3,revision:0,entries:{},substates:M.clone(substates),assetPrivacy:{...this.assetPrivacy}};
      // A package may intentionally omit a pose/outfit used by an inherited
      // preset. Match the existing saved-file behavior: retain the raw recipe,
      // surface a warning and keep the other usable recipes and original art.
      for(const [key,p] of Object.entries(entries)){try{const [pose,outfit]=key.split(':');this.appearanceEdits.entries[key]=this.validatePreset(outfit,pose,p);}catch{this.presetError='部分服饰修改无法读取，已使用原版；原文件仍保留。';}}
    }
    return merged;
  }
  presetKey(outfit,pose,substateId='default'){this.assertSubstate(outfit,pose,substateId);return this.composition.editKey(outfit,pose,substateId);}
  assertSubstate(outfit,pose,id='default'){const scope=this.presetTarget(outfit,pose);if(id!=='default'&&!this.substates[scope]?.some(s=>s.id===id))throw new Error('此服饰与姿态下的子状态不存在。');}
  listSubstates(outfit,pose='standing'){this.assertSubstate(outfit,pose);return this.composition.substateOptions(this.appearanceEdits,outfit,pose);}
  loadPreset(outfit,pose,substateId='default'){
    const key=this.presetKey(outfit,pose,substateId),fallback=this.presetTarget(outfit,pose);
    if(Object.hasOwn(this.presetRaw,key)&&!this.appearanceEdits.entries[key])throw new Error('此服饰修改无法读取，可先恢复此姿态原版。');
    const p=this.appearanceEdits.entries[key]||this.appearanceEdits.entries[fallback];
    return {project:M.clone(p||this.presetTemplate(outfit,pose)),modified:!!this.appearanceEdits.entries[key],inherited:substateId!=='default'&&!this.appearanceEdits.entries[key],substates:this.listSubstates(outfit,pose),warning:this.presetError};
  }
}
module.exports={AppearancePresets};
