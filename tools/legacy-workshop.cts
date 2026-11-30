// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const M=require('../dist/runtime/workshop-model.js');
const C=require('../dist/runtime/composition.js');
const uuid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s);
function atomic(file,value){const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(value,null,2));fs.renameSync(temp,file);}
function png(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length<24||!buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('只支持有效的 PNG 图片。');
  const width=buffer.readUInt32BE(16),height=buffer.readUInt32BE(20);
  if(!width||!height||width>2048||height>2048)throw new Error('PNG 尺寸须在 1–2048 像素之间。');
  return {width,height};
}
class Workshop{
  constructor(dataDir,manifest,nativeImage,builtins=null,{composition=C,file}={}){this.composition=composition;this.builtinFile=file||((relative)=>require('../dist/runtime/character-pack.cjs').active().file(relative));this.root=path.join(dataDir,'workshop');this.manifest=manifest;this.nativeImage=nativeImage;this.builtins=builtins;this.hidden=[];fs.mkdirSync(path.join(this.root,'projects'),{recursive:true});fs.mkdirSync(path.join(this.root,'images'),{recursive:true});this.presetFile=path.join(this.root,'appearance-edits.json');this.presetRaw={};this.substates={};this.assetPrivacy={};this.appearanceEdits={version:3,revision:0,entries:{},substates:{},assetPrivacy:{}};this.presetError='';this.readPresets();}
  hasAsset(id){return Object.hasOwn(this.manifest.composition.assets,id)||typeof id==='string'&&/^user-[a-f0-9]{32}$/.test(id)&&fs.existsSync(path.join(this.root,'images',id+'.png'));}
  file(id){if(!/^user-[a-f0-9]{32}$/.test(id))throw new Error('图片标识无效。');const local=path.join(this.root,'images',id+'.png'),builtin=this.manifest.composition.assets[id];return fs.existsSync(local)||!builtin?local:this.builtinFile(builtin.file);}
  assetRestricted(id){return !!(this.manifest.composition.assets[id]?.restricted||this.assetPrivacy[id]);}
  validate(raw){const project=M.validate(raw,id=>this.hasAsset(id));const restricted=new Set(Object.values(this.manifest.composition.poses).flatMap(p=>Object.keys(this.composition.outfitNames).filter(outfit=>this.composition.restricted({outfit})).flatMap(k=>Object.values(p.bodies[k]||{}))));if(project.states.some(s=>s.layers.some(l=>l.frames.some(id=>restricted.has(id)||this.assetRestricted(id)))))project.restricted=true;return project;}
  projectPath(id){if(!uuid(id))throw new Error('服饰标识无效。');return path.join(this.root,'projects',id+'.json');}
  list(){const projects=[],errors=[];for(const name of fs.readdirSync(path.join(this.root,'projects'))){if(!name.endsWith('.json'))continue;try{const p=this.load(name.slice(0,-5));projects.push({id:p.id,name:p.name,states:p.states.length});}catch{errors.push(name+' 无法读取，原文件已保留。');}}return {projects,errors};}
  load(id){const file=this.projectPath(id);if(fs.statSync(file).size>4*1024*1024)throw new Error('服饰项目过大。');const project=this.validate(JSON.parse(fs.readFileSync(file,'utf8')));if(project.id!==id)throw new Error('项目标识与文件不一致。');return project;}
  save(raw){const project=this.validate(raw);if(Buffer.byteLength(JSON.stringify(project),'utf8')>4*1024*1024)throw new Error('服饰项目超过 4 MB，请拆分项目。');atomic(this.projectPath(project.id),project);return project;}
  remove(id){fs.unlinkSync(this.projectPath(id));}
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
  commitPresets(entries,substates=this.substates,assetPrivacy=this.assetPrivacy){
    if(this.presetFatal)throw new Error(this.presetError);
    const revision=this.appearanceEdits.revision+1,hidden=[...new Set([...this.hidden,...Object.keys(this.builtins?.entries||{}).filter(k=>!Object.hasOwn(entries,k)),...Object.entries(this.builtins?.substates||{}).flatMap(([scope,items])=>items.filter(item=>!substates[scope]?.some(s=>s.id===item.id)).map(item=>scope+':'+item.id))])];
    const storedEntries=this.builtins?Object.fromEntries(Object.entries(entries).filter(([key,p])=>JSON.stringify(p)!==JSON.stringify(this.builtins.entries[key]))):entries;
    const storedStates=this.builtins?Object.fromEntries(Object.entries(substates).map(([scope,items])=>[scope,items.filter(item=>!this.builtins.substates?.[scope]?.some(base=>base.id===item.id&&base.name===item.name))])):substates;
    const value={version:3,revision,entries:storedEntries,substates:storedStates,assetPrivacy,hidden};
    if(Buffer.byteLength(JSON.stringify(value,null,2),'utf8')>8*1024*1024)throw new Error('服饰修改文件超过 8 MB。');
    if(this.presetBackupVersion){const backup=this.presetFile+'.v'+this.presetBackupVersion+'.bak';if(!fs.existsSync(backup))fs.copyFileSync(this.presetFile,backup,fs.constants.COPYFILE_EXCL);}
    atomic(this.presetFile,value);this.readPresets();
  }
  writePreset(outfit,pose,project,substateId='default'){const key=this.presetKey(outfit,pose,substateId),entries={...this.presetRaw};if(project)entries[key]=project;else delete entries[key];this.commitPresets(entries);}
  savePreset(outfit,pose,raw,substateId='default'){const p=this.validatePreset(outfit,pose,raw);this.writePreset(outfit,pose,p,substateId);return M.clone(p);}
  restorePreset(outfit,pose,substateId='default'){this.writePreset(outfit,pose,null,substateId);return this.loadPreset(outfit,pose,substateId);}
  substateName(outfit,pose,name,exceptId){
    this.assertSubstate(outfit,pose);if(typeof name!=='string'||!name.trim()||name.trim().length>80)throw new Error('子状态名称须为 1–80 个字符。');name=name.trim();
    if(this.listSubstates(outfit,pose).some(s=>s.id!==exceptId&&s.name===name))throw new Error('此服饰与姿态下已有同名子状态。');return name;
  }
  personalSubstateCount(scope){const bundled=new Set((this.builtins?.substates?.[scope]||[]).map(s=>s.id));return (this.substates[scope]||[]).filter(s=>!bundled.has(s.id)).length;}
  createSubstate(outfit,pose,name,fromId){
    name=this.substateName(outfit,pose,name);const scope=this.presetTarget(outfit,pose);if(this.personalSubstateCount(scope)>=32)throw new Error('每个服饰与姿态组合最多新增 32 个子状态。');
    const id=crypto.randomUUID(),entries=M.clone(this.presetRaw),substates=M.clone(this.substates);substates[scope]||=[];substates[scope].push({id,name});
    if(fromId!==undefined){this.assertSubstate(outfit,pose,fromId);const source=this.loadPreset(outfit,pose,fromId);entries[this.composition.editKey(outfit,pose,id)]=M.duplicate(source.project);}
    this.commitPresets(entries,substates);return {id,substates:this.listSubstates(outfit,pose)};
  }
  saveAsSubstate(outfit,pose,name,raw){
    name=this.substateName(outfit,pose,name);const scope=this.presetTarget(outfit,pose);
    if(this.personalSubstateCount(scope)>=32)throw new Error('每个服饰与姿态组合最多新增 32 个子状态。');
    const project=this.validatePreset(outfit,pose,raw),id=crypto.randomUUID(),entries=M.clone(this.presetRaw),substates=M.clone(this.substates);
    project.id=crypto.randomUUID();project.name=name;substates[scope]||=[];substates[scope].push({id,name});entries[this.composition.editKey(outfit,pose,id)]=project;
    this.detachDefault(entries,scope);
    this.commitNaming(entries,substates);return {id,substates:this.listSubstates(outfit,pose)};
  }
  commitNaming(entries,substates=this.substates){
    const backup=this.presetFile+'.before-naming-fix.bak';if(fs.existsSync(this.presetFile)&&!fs.existsSync(backup))fs.copyFileSync(this.presetFile,backup,fs.constants.COPYFILE_EXCL);
    this.commitPresets(entries,substates);
  }
  detachDefault(entries,scope){
    // Freeze inherited siblings before moving their shared default into a named state.
    if(!this.appearanceEdits.entries[scope]){if(Object.hasOwn(entries,scope))throw new Error('默认搭配无法读取，已保留原数据，暂不能转换名称。');return;}
    for(const item of this.substates[scope]||[]){const key=scope+':'+item.id;if(!Object.hasOwn(entries,key))entries[key]=M.duplicate(this.appearanceEdits.entries[scope]);}
    delete entries[scope];
  }
  repairNamedDefaults(){
    if(this.presetFatal)return {};const entries=M.clone(this.presetRaw),renamed={};
    const content=({id:_id,name:_name,...rest})=>JSON.stringify(rest);
    for(const [scope,items] of Object.entries(this.substates)){
      const source=this.appearanceEdits.entries[scope];if(!source)continue;
      if(this.builtins&&JSON.stringify(this.presetRaw[scope])===JSON.stringify(this.builtins.entries[scope]))continue;
      const match=items.find(item=>{const key=scope+':'+item.id,p=this.appearanceEdits.entries[key];return p&&p.id!==source.id&&p.name===item.name&&content(this.presetRaw[key])===content(this.presetRaw[scope]);});
      if(match){this.detachDefault(entries,scope);renamed[scope]=match.id;}
    }
    if(Object.keys(renamed).length)this.commitNaming(entries);
    return renamed;
  }
  renameSubstate(outfit,pose,id,name){this.assertSubstate(outfit,pose,id);if(id==='default')throw new Error('默认子状态不可重命名。');name=this.substateName(outfit,pose,name,id);const substates=M.clone(this.substates);substates[this.presetTarget(outfit,pose)].find(s=>s.id===id).name=name;this.commitPresets(this.presetRaw,substates);return {substates:this.listSubstates(outfit,pose)};}
  deleteSubstate(outfit,pose,id){this.assertSubstate(outfit,pose,id);if(id==='default')throw new Error('默认子状态不可删除。');const substates=M.clone(this.substates),entries={...this.presetRaw},scope=this.presetTarget(outfit,pose);substates[scope]=substates[scope].filter(s=>s.id!==id);delete entries[this.composition.editKey(outfit,pose,id)];this.commitPresets(entries,substates);return {substates:this.listSubstates(outfit,pose)};}
  setAssetPrivacy(id,adult){
    if(!this.hasAsset(id)||typeof adult!=='boolean')throw new Error('素材或成人标记无效。');
    if(!adult&&this.manifest.composition.assets[id]?.restricted)throw new Error('原图包已标记为成人的素材不可取消限制。');
    const privacy={...this.assetPrivacy};if(adult)privacy[id]=true;else delete privacy[id];
    this.commitPresets(this.presetRaw,this.substates,privacy);return {id,adult:this.assetRestricted(id)};
  }
  importFiles(files,adult=false){
    if(!Array.isArray(files)||!files.length||files.length>64)throw new Error('每次可导入 1–64 张 PNG。');
    let bytes=0;const pending=files.slice().sort((a,b)=>path.basename(a).localeCompare(path.basename(b),'zh-CN',{numeric:true})).map(file=>{
      const stat=fs.statSync(file);bytes+=stat.size;if(!stat.isFile()||bytes>32*1024*1024)throw new Error('每次导入最多 32 MB。');
      const data=fs.readFileSync(file),size=png(data);this.decode(data,size);
      return {id:'user-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,32),name:path.basename(file),...size,data};
    });
    for(const image of pending)if(!fs.existsSync(this.file(image.id)))fs.writeFileSync(this.file(image.id),image.data);
    if(adult){const privacy={...this.assetPrivacy};for(const image of pending)privacy[image.id]=true;this.commitPresets(this.presetRaw,this.substates,privacy);}
    return pending.map(({data:_data,...image})=>({...image,restricted:this.assetRestricted(image.id)}));
  }
  decode(data,size){const image=this.nativeImage.createFromBuffer(data);const actual=image.getSize();if(image.isEmpty()||actual.width!==size.width||actual.height!==size.height)throw new Error('PNG 无法解码或尺寸不一致。');}
  bake(raw,payload,adultMode){
    const project=this.validate(raw),plan=M.plan(project);if(project.restricted&&!adultMode)throw new Error('此服饰需要先开启现有私人素材开关。');
    if(!Array.isArray(payload)||payload.length!==plan.length)throw new Error('动作帧数据不完整。');
    let bytes=0;const files=[],states={},stateFps={};const id=crypto.randomBytes(8).toString('hex');
    for(let i=0;i<plan.length;i++){
      const entry=plan[i],input=payload[i];if(input?.id!==entry.id||!Array.isArray(input.frames)||input.frames.length!==entry.count)throw new Error('动作帧与服饰状态不一致。');
      states[entry.trigger]=[];stateFps[entry.trigger]=entry.fps;
      for(const url of input.frames){
        if(typeof url!=='string'||url.length>45*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(url))throw new Error('合成图片数据无效。');
        const data=Buffer.from(url.slice(22),'base64');bytes+=data.length;if(bytes>32*1024*1024)throw new Error('合成动作包超过 32 MB。');
        const size=png(data);if(size.width!==project.width||size.height!==project.height)throw new Error('合成图片尺寸不一致。');this.decode(data,size);
        const filename=`frame-${files.length}.png`;files.push({filename,data});states[entry.trigger].push(`desket-asset://pack/${id}/${filename}`);
      }
    }
    const assetIds=[...new Set(project.states.flatMap(s=>s.layers.flatMap(l=>l.frames)))];
    const pack={id,name:project.name,fps:8,stateFps,states,workshopId:project.id,restricted:project.restricted,assetIds};
    return {project,pack,files};
  }
}
module.exports={Workshop,png,atomic};
