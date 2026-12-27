// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const FORMAT_VERSION=2;
const DEFAULT_ID='example-work.bunji';
const REQUIRED=['appearance','profile','dialogue','canonContext','facts','layerCatalog','presets','wardrobe','clothing','interactionDialogue','layeredDialogue','persona','relationship','canonRules'];
const GENERIC_REQUIRED=['appearance','profile','persona','appearanceRules','interactionRules','behavior'];
const EMPTY={dialogue:{lines:[]},canonContext:{records:{},quarantinedIds:[]},facts:{facts:[],evidence:{}},layerCatalog:{assets:[]},presets:{entries:{},substates:{},images:{},assetPrivacy:{}},wardrobe:{entries:{},substates:{},images:{},assetPrivacy:{}},clothing:{entries:{},substates:{},annotations:{}},interactionDialogue:{outfits:{},actions:{},defaults:{},evidence:{}},layeredDialogue:{outfits:{},back:{}},relationship:{id:'unspecified',label:'桌面伙伴',instruction:'按角色资料中的关系相处，不推断未声明的关系。',interactionInstruction:'',sceneInstruction:'衣装不证明实际活动，不编造经历。',branch:'none',groups:[]},canonRules:{sceneTerms:{home:'日常'},outfitScene:{},gates:{},groupGates:{}}};
const jsonObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const {relativeFile}=require('./resource-path.cjs');

function contained(root,file){const relative=path.relative(root,file);return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);}
function readJSON(file,maxBytes=16*1024*1024){
  const stat=fs.statSync(file);if(!stat.isFile()||stat.size>maxBytes)throw Error('Invalid or oversized character JSON: '+path.basename(file));
  return JSON.parse(fs.readFileSync(file,'utf8'));
}
function validateAvatarCrops(poses) {
  const fields = ['x', 'y', 'width', 'height'];
  for (const [pose, layout] of Object.entries(poses)) {
    const crop = layout?.avatarCrop;
    if (crop === undefined) continue;
    if (!jsonObject(crop) || Object.keys(crop).length !== fields.length ||
        !fields.every(key => Number.isFinite(crop[key]) && crop[key] >= 0 && crop[key] <= 1) ||
        crop.width <= 0 || crop.height <= 0 || crop.x + crop.width > 1 || crop.y + crop.height > 1) {
      throw Error('姿态 ' + pose + ' 的 avatarCrop 需要画布内的归一化矩形，宽高必须大于 0');
    }
  }
}
function validateManifest(raw){
  require('./validation.cjs').assert('characterManifest',raw,'角色包清单格式无效');
  const required=raw.runtime?.adapter==='layered-v1'?GENERIC_REQUIRED:REQUIRED;
  if(raw.runtime.adapter==='bunji-v1'&&raw.characterId!==DEFAULT_ID)throw Error('Unsupported character runtime adapter or identity');
  if(raw.capabilities.poses.some(p=>!p))throw Error('Invalid character capabilities');
  return validateCharacterInfo(raw,required);
}
function validateCharacterInfo(raw,required){
  if(!raw.name.trim())throw Error('Invalid character name');
  if(required.some(key=>!Object.hasOwn(raw.entrypoints,key)))throw Error('Missing character entrypoints');
  for(const [key,file] of Object.entries(raw.entrypoints)){
    if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(key)||!relativeFile(file).endsWith('.json'))throw Error('Invalid character entrypoint: '+key);
  }
  if(!raw.identity.actor)throw Error('Missing character actor');
  relativeFile(raw.presentation.avatar);
  if(raw.presentation.voice!==undefined)relativeFile(raw.presentation.voice);
  const stageVoices=raw.presentation.stageVoices;
  if(stageVoices!==undefined){
    if(!jsonObject(stageVoices)||Object.keys(stageVoices).length>512)throw Error('舞台语音索引无效');
    for(const [id,file] of Object.entries(stageVoices)){
      if(!/^[a-z][a-z0-9.-]{0,99}$/.test(id)||!/\.(?:ogg|wav|mp3)$/i.test(relativeFile(file)))throw Error('舞台语音素材无效');
    }
  }

  if(raw.presentation.badge!==undefined){
    relativeFile(raw.presentation.badge);
    if(!/\.(?:png|webp)$/i.test(raw.presentation.badge))throw Error('徽章素材须为 PNG 或 WebP');
  }
  const {toolbarActions,validateLocalized}=require('./character-presentation.cjs');
  const actions=raw.presentation.toolbarActions;
  if(actions!==undefined){
    if(!jsonObject(actions))throw Error('快捷菜单图片映射无效');
    for(const [action,file] of Object.entries(actions)){
      if(!toolbarActions.includes(action)||!/\.(?:png|webp)$/i.test(relativeFile(file)))throw Error('快捷菜单动作或图片无效');
    }
  }
  if(raw.presentation.ui!==undefined){relativeFile(raw.presentation.ui);if(!raw.presentation.ui.endsWith('.json'))throw Error('UI主题入口必须为JSON清单');}
  const {collectionId,collectionName}=raw.presentation;
  if(collectionId!==undefined&&(typeof collectionId!=='string'||!/^[a-z][a-z0-9.-]{0,99}$/.test(collectionId)||collectionId==='ungrouped'))throw Error('作品ID无效');
  if(collectionName!==undefined&&(!collectionId||typeof collectionName!=='string'||!collectionName.trim()||collectionName.length>60||/[\x00-\x1f]/.test(collectionName)))throw Error('作品名称无效');
  if(raw.presentation.description!==undefined&&(typeof raw.presentation.description!=='string'||raw.presentation.description.length>240||/[\x00-\x1f]/.test(raw.presentation.description)))throw Error('角色展示说明无效');
  validateLocalized(raw.presentation.localized,collectionId);
  return raw;
}
class CharacterPack{
  constructor(root){
    this.root=fs.realpathSync(root);this.manifest=validateManifest(readJSON(this.file('character-pack.json'),64*1024));this.cache=new Map();
    // Validate every declared file before any consumer can use a partially installed pack.
    for(const file of Object.values(this.manifest.entrypoints))this.file(file);
    this.file(this.manifest.presentation.avatar);
    if(this.manifest.presentation.badge)this.file(this.manifest.presentation.badge);
    for(const file of Object.values(this.manifest.presentation.toolbarActions||{}))this.file(file);
    for(const file of Object.values(this.manifest.presentation.stageVoices||{}))this.file(file);
  }
  file(relative){
    relativeFile(relative);const candidate=path.resolve(this.root,relative);
    if(!contained(this.root,candidate))throw Error('Character resource escapes pack');
    const real=fs.realpathSync(candidate);
    if(!contained(this.root,real)||!fs.statSync(real).isFile())throw Error('Character resource escapes pack or is not a file');
    return real;
  }
  readEntry(relative){return readJSON(this.file(relative));}
  read(name){
    if(name==='archive'&&!Object.hasOwn(this.manifest.entrypoints,name))return {version:1,files:[]};
    if(this.manifest.runtime.adapter==='bunji-v1'&&['appearanceRules','interactionRules','behavior'].includes(name)&&!Object.hasOwn(this.manifest.entrypoints,name)){
      const files={appearanceRules:'appearance-rules.json',interactionRules:'interaction-rules.json',behavior:'behavior-rules.json'};
      if(!this.cache.has(name))this.cache.set(name,readJSON(path.join(__dirname,'../../assets',files[name])));return this.cache.get(name);
    }
    if(this.manifest.runtime.adapter==='layered-v1'&&Object.hasOwn(EMPTY,name)&&!Object.hasOwn(this.manifest.entrypoints,name)){if(!this.cache.has(name))this.cache.set(name,structuredClone(EMPTY[name]));return this.cache.get(name);}
    if(typeof name!=='string'||!Object.hasOwn(this.manifest.entrypoints,name))throw Error('Unknown character entrypoint: '+name);
    if(!this.cache.has(name))this.cache.set(name,this.readEntry(this.manifest.entrypoints[name]));
    return this.cache.get(name);
  }
  catalog(){
    const original=this.read('layerCatalog'),appearance=this.read('appearance'),known=new Set(original.assets.map(a=>a.id)),bindings=new Map();
    for(const [pose,p]of Object.entries(appearance.composition.poses)){
      for(const [outfit,body]of Object.entries(p.bodies||{}))for(const id of Object.values(body))if(typeof id==='string')bindings.set(id,{category:'body',pose,outfit});
      for(const [slot,category]of [['runtimeEyes','eyes'],['runtimeMouths','mouth'],['headwear','headwear'],['waist','waist']])for(const value of Object.values(p[slot]||{}))for(const id of Array.isArray(value)?value:[value])if(typeof id==='string'&&!bindings.has(id))bindings.set(id,{category,pose,outfit:''});
    }
    const added=Object.entries(appearance.composition.assets).filter(([id])=>!known.has(id)).map(([id,a])=>({id,source:a.label||id,category:a.category||bindings.get(id)?.category||'effect',pose:a.pose||bindings.get(id)?.pose||'',outfit:a.outfit||bindings.get(id)?.outfit||'',variant:a.label||id,width:a.width,height:a.height,enabled:true,restricted:!!a.restricted,thumbnail:a.file}));
    return {...original,assets:[...original.assets,...added],count:original.assets.length+added.length};
  }
  display(language='zh-CN'){
    const translations=this.manifest.presentation.localized||{},localized=Object.hasOwn(translations,language)?translations[language]:{};
    return {name:localized.name||this.manifest.name,description:localized.description||this.manifest.presentation.description||'',collectionName:localized.collectionName||this.manifest.presentation.collectionName||'',latinName:localized.latinName||this.manifest.presentation.latinName};
  }
  scenes(){
    return this.resolvedScenes??=require('./platform/collection-scenes.cjs').characterScenes(this);
  }

  static summarize({formatVersion,characterId,name,packageVersion,runtime,capabilities,presentation},read){
    return {formatVersion,packageType:'character',characterId,name,packageVersion,runtime,capabilities,presentation,features:require('./character-archive.cjs').features({read})};
  }
  summary(){return CharacterPack.summarize(this.manifest,name=>this.read(name));}
  validate({validateTheme=true}={}){
    this.scenes();

    if(validateTheme&&this.manifest.presentation.ui)require('./platform/ui-theme.cjs').load(this,{includeData:false});
    for(const name of Object.keys(this.manifest.entrypoints))this.read(name);
    if (this.manifest.entrypoints.storyStates) {
      const card = this.read('storyStates');
      require('./core-story-timeline.cjs').validateStates(card, this.manifest.characterId);
      if (card.collectionId !== this.manifest.presentation.collectionId) throw Error('Story collection mismatch');
    }
    const appearance=this.read('appearance'),profile=this.read('profile'),persona=this.read('persona'),relationship=this.read('relationship'),rules=this.read('canonRules');
    if(!jsonObject(appearance.composition)||!jsonObject(appearance.composition.poses)||!jsonObject(appearance.composition.assets))throw Error('Invalid character appearance');
    validateAvatarCrops(appearance.composition.poses);
    require('./anchors.js').validate(appearance.composition.anchorProfiles);
    for(const pose of this.manifest.capabilities.poses)if(!appearance.composition.poses[pose])throw Error('Missing declared pose: '+pose);
    if(profile.name!==this.manifest.name||!jsonObject(profile.identity))throw Error('Character profile does not match manifest');
    require('./platform/series-identities.cjs').validateProfile(profile);
    const dialogue=this.read('dialogue'),context=this.read('canonContext'),facts=this.read('facts'),catalog=this.read('layerCatalog');
    if(!Array.isArray(dialogue.lines)||this.manifest.runtime.adapter==='bunji-v1'&&!dialogue.lines.some(row=>row.actor===this.manifest.identity.actor))throw Error('Character dialogue does not contain the declared actor');
    if(!jsonObject(context.records)||!Array.isArray(context.quarantinedIds))throw Error('Invalid character canon context');
    if(!Array.isArray(facts.facts)||!jsonObject(facts.evidence)||!Array.isArray(catalog.assets))throw Error('Invalid character facts or layer catalog');
    for(const key of ['presets','wardrobe','clothing']){const value=this.read(key);if(!jsonObject(value.entries)||!jsonObject(value.substates))throw Error('Invalid character appearance presets: '+key);}
    if(!jsonObject(this.read('interactionDialogue').outfits)||!jsonObject(this.read('layeredDialogue').outfits))throw Error('Invalid character local dialogue');
    for(const key of ['defaultPersona','legacyPersona','roleInstruction','evidenceInstruction','responseInstruction'])if(typeof persona[key]!=='string'||!persona[key])throw Error('Invalid character persona: '+key);
    if(persona.previousDefaultPersonas!==undefined&&(!Array.isArray(persona.previousDefaultPersonas)||persona.previousDefaultPersonas.length>50||persona.previousDefaultPersonas.some(text=>typeof text!=='string'||text.length>3000)))throw Error('Invalid previous persona defaults');
    for(const key of ['id','label','instruction','interactionInstruction','sceneInstruction','branch'])if(typeof relationship[key]!=='string')throw Error('Invalid character relationship: '+key);
    if(!Array.isArray(relationship.groups)||relationship.groups.some(g=>typeof g!=='string'))throw Error('Invalid character relationship groups');
    if(!jsonObject(rules.sceneTerms)||!jsonObject(rules.outfitScene)||!jsonObject(rules.gates)||!jsonObject(rules.groupGates))throw Error('Invalid character canon rules');
    if(this.manifest.runtime.adapter==='layered-v1'||Object.hasOwn(this.manifest.entrypoints,'appearanceRules'))this.validateRules(appearance);
    const files=new Set([this.manifest.presentation.avatar,...(this.manifest.presentation.voice?[this.manifest.presentation.voice]:[])]);
    function collect(value){
      if(typeof value==='string'&&/\.(?:png|jpg|jpeg|webp|gif|ogg|wav|mp3)$/i.test(value))files.add(value);
      else if(Array.isArray(value))value.forEach(collect);
      else if(jsonObject(value))for(const [key,item] of Object.entries(value)){
        if(key==='motionLabelsByOutfit'||((key==='label'||key==='description')&&typeof value.file==='string'))continue;
        collect(item);
      }

    }
    collect(appearance);for(const file of files)this.file(file);
    const archive=this.read('archive');if(archive.version!==1||!Array.isArray(archive.files))throw Error('Invalid character archive');
    const archiveIds=new Set();for(const row of archive.files){if(!jsonObject(row)||typeof row.id!=='string'||!row.id||archiveIds.has(row.id)||typeof row.title!=='string'||typeof row.group!=='string'||typeof row.relative!=='string'||! /\.(?:md|txt|json)$/i.test(row.file||''))throw Error('Invalid archive document');archiveIds.add(row.id);this.file(row.file);}
    return {...this.summary(),resources:Object.keys(this.manifest.entrypoints).length,mediaFiles:files.size};
  }
  validateRules(appearance){
    const r=this.read('appearanceRules'),touch=this.read('interactionRules'),behavior=this.read('behavior');
    for(const key of ['poseNames','outfitNames','headNames','waistNames','defaults'])if(!jsonObject(r[key]))throw Error('Invalid appearance rules: '+key);
    if(r.resetOutfitOnStart!==undefined&&typeof r.resetOutfitOnStart!=='boolean')throw Error('Invalid startup outfit rule');
    if(!Array.isArray(r.restrictedOutfits)||!r.outfitNames[r.defaults.outfit]||r.restrictedOutfits.includes(r.defaults.outfit)||!r.poseNames[r.defaults.pose])throw Error('Invalid default appearance');
    if(!appearance.composition.poses.standing)throw Error('The layered-v1 renderer requires a standing pose');
    if(Object.keys(r.poseNames).some(p=>!appearance.composition.poses[p])||Object.keys(appearance.composition.poses).some(p=>!this.manifest.capabilities.poses.includes(p)))throw Error('Pose declarations do not match available resources');
    for(const [id,a]of Object.entries(appearance.composition.assets))if(!a||typeof a.file!=='string'||!Number.isFinite(a.x)||!Number.isFinite(a.y)||!(a.width>0&&a.height>0)||!Number.isFinite(a.order))throw Error('Invalid layered asset: '+id);
    for(const [pose,info]of Object.entries(appearance.composition.poses)){
      if(!['standing','sitting','back-standing','back-sitting'].includes(pose)||!r.poseNames[pose]||!info.bodies?.[r.defaults.outfit]||!(info.width>0&&info.height>0))throw Error('Invalid layered pose: '+pose);
      for(const [outfit,body]of Object.entries(info.bodies)){
        if((!r.outfitNames[outfit]&&!r.internalOutfits?.includes(outfit))||!appearance.composition.assets[body.default])throw Error('Invalid body mapping: '+pose+':'+outfit);
        if(body.parts!==undefined&&(!Array.isArray(body.parts)||new Set(body.parts).size!==body.parts.length||
          body.parts.some(id=>typeof id!=='string'||!Object.hasOwn(appearance.composition.assets,id))))throw Error('Invalid outfit parts: '+pose+':'+outfit);
      }

      for(const key of ['headwear','waist',...(!info.back?['eyes','mouths','runtimeEyes','runtimeMouths']:[])])if(!jsonObject(info[key]))throw Error('Missing layered pose field: '+pose+':'+key);
      if(!info.back&&!Array.isArray(info.runtimeMouths.neutral))throw Error('Missing neutral mouth frames: '+pose);
      if(info.runtimeEyesByOutfit!==undefined){if(!jsonObject(info.runtimeEyesByOutfit))throw Error('Invalid outfit expression mappings: '+pose);for(const [outfit,eyes]of Object.entries(info.runtimeEyesByOutfit)){if(!Object.hasOwn(info.bodies,outfit)||!jsonObject(eyes)||Object.values(eyes).some(id=>typeof id!=='string'))throw Error('Invalid outfit expression mapping: '+pose+':'+outfit);}}
      if(info.runtimeMouthsByOutfit!==undefined){if(!jsonObject(info.runtimeMouthsByOutfit))throw Error('Invalid outfit mouth mappings: '+pose);for(const [outfit,mouths]of Object.entries(info.runtimeMouthsByOutfit)){if(!Object.hasOwn(info.bodies,outfit)||!jsonObject(mouths)||Object.values(mouths).some(ids=>!Array.isArray(ids)||ids.some(id=>typeof id!=='string')))throw Error('Invalid outfit mouth mapping: '+pose+':'+outfit);}}
      function validateReferences(value){
        if(typeof value==='string'){if(!appearance.composition.assets[value])throw Error('Missing layered asset reference: '+pose+':'+value);}
        else if(Array.isArray(value))value.forEach(validateReferences);
        else if(jsonObject(value))Object.values(value).forEach(validateReferences);
      }
      for(const key of ['bodies','headwear','waist','eyes','mouths','expressionEyes','expressionMouths','runtimeEyes','runtimeEyesByOutfit','runtimeMouths','runtimeMouthsByOutfit','runtimeEffects'])validateReferences(info[key]);
    }
    for(const outfit of Object.keys(r.outfitNames))if(!Object.values(appearance.composition.poses).some(p=>p.bodies[outfit]))throw Error('Outfit has no body mapping: '+outfit);
    if(r.transitions!==undefined){
      const t=r.transitions,types=['ordinary','trousers','skin','underwear','nude','explicit'];
      if(!jsonObject(t)||t.version!==1||!Number.isInteger(t.holdMs)||t.holdMs<100||t.holdMs>10000||!jsonObject(t.categories)||!Object.keys(t.categories).length)throw Error('Invalid appearance transitions');
      for(const [outfit,kind]of Object.entries(t.categories))if(!r.outfitNames[outfit]||!types.includes(kind)||!Object.values(appearance.composition.poses).some(p=>p.bodies[outfit]))throw Error('Invalid transition outfit: '+outfit);
      if(t.accessoryOutfits!==undefined&&(!jsonObject(t.accessoryOutfits)||Object.values(t.accessoryOutfits).some(list=>!Array.isArray(list)||!list.length||list.some(outfit=>!r.outfitNames[outfit]))))throw Error('Invalid transition accessories');
    }
    if(!jsonObject(touch.labels)||!jsonObject(touch.regions)||!jsonObject(touch.fallbackParts))throw Error('Invalid interaction rules');
    require('./anchors.js').validate(appearance.composition.anchorProfiles);
    for(const pose of this.manifest.capabilities.poses){
      if(!Array.isArray(touch.regions[pose])||!touch.labels[touch.fallbackParts[pose]])throw Error('Missing touch rules: '+pose);
      for(const row of touch.regions[pose])if(!Array.isArray(row)||!touch.labels[row[0]]||!Array.isArray(row[1])||row[1].length<3||row[1].some(p=>!Array.isArray(p)||p.length!==2||p.some(n=>!Number.isFinite(n)||n<0||n>1)))throw Error('Invalid touch polygon: '+pose);
    }
    if(!jsonObject(behavior.actions)||!jsonObject(behavior.touch)||!jsonObject(behavior.contexts)||!Array.isArray(behavior.home)||!behavior.home.length)throw Error('Invalid local behavior rules');
  }
}
function discover(roots){
  const packs=[],errors=[],ids=new Set();
  for(const root of roots)try{
    const pack=new CharacterPack(root),info=pack.validate();
    if(ids.has(info.characterId))throw Error('Duplicate characterId: '+info.characterId);
    ids.add(info.characterId);packs.push(info);
  }catch(error){errors.push({root,error:error.message});}
  return {packs,errors};
}
function storageRoot(userData,characterId){
  if(typeof characterId!=='string'||!/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(characterId)||characterId.length>100)throw Error('Invalid characterId');
  return path.join(userData,'characters',characterId);
}
let bundled,selected;
function active(){
  if(selected)return selected;
  if(!bundled){const pack=new CharacterPack(path.join(__dirname,'../../assets'));if(pack.manifest.characterId!==DEFAULT_ID||pack.manifest.runtime.adapter!=='bunji-v1')throw Error('Unsupported bundled character runtime');pack.validate();bundled=pack;}
  return bundled;
}
function activate(pack){pack.validate({validateTheme:false});selected=pack;return pack;}
function protocolFile(url,pack=active()){
  const parsed=new URL(url);
  if(parsed.protocol!=='desket-asset:'||parsed.hostname!=='character'||parsed.username||parsed.password||parsed.port||parsed.search||parsed.hash)throw Error('Invalid character resource URL');
  const prefix='/'+encodeURIComponent(pack.manifest.characterId)+'/';
  const offset=parsed.pathname.startsWith(prefix)?prefix.length:parsed.pathname.startsWith('/current/')?'/current/'.length:0;
  if(!offset)throw Error('Unknown character resource');
  const relative=decodeURIComponent(parsed.pathname.slice(offset));
  if(!/\.(?:png|jpg|jpeg|webp|gif|ogg|wav|mp3)$/i.test(relative))throw Error('Unsupported character media');
  return pack.file(relative);
}
function mediaResponse(url,pack=active()){
  try{
    const file=protocolFile(url,pack),types={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg'};
    return require('./window-media.cjs').response(file,types[path.extname(file).toLowerCase()]);

  }catch{return new Response('',{status:404});}
}
module.exports={FORMAT_VERSION,DEFAULT_ID,CharacterPack,validateManifest,validateCharacterInfo,discover,storageRoot,active,activate,protocolFile,mediaResponse,relativeFile,contained};
