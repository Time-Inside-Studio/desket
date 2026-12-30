// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const Schema=require('./settings-schema.cjs');
const {validateQuickMenu,normalizeQuickMenu}=require('./quick-menu-contract.cjs');
const {serviceURL}=require('../model-url.cjs');
const Proactive=require('../proactive-config.cjs');
const {ProfileRepository}=require('./profile-repository.cjs');
const Worldbook=require('../worldbook.cjs');
const {isDeepStrictEqual}=require('node:util');
const {safe,read,parseConfig,json,atomic}=require('./settings-files.cjs');
const FILE='platform-settings.json',ROLE_FILE='profile-settings.json',FORMAT='pet-platform-settings',ROLE_FORMAT='pet-profile-settings';
const clone=value=>structuredClone(value),hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
function text(value,max,label){if(typeof value!=='string'||value.length>max||value.includes('\0'))throw Error(label+'无效或过长');return value;}
function url(value, type){
  if (!value) return '';
  const address = text(value, 500, '接口地址').trim();
  const implicitHttp = type !== 'qq' && !address.includes('://');
  const base = implicitHttp ? 'http://' + address : address;
  serviceURL(base, type);
  if (type === 'qq' && /^wss?:/i.test(base)) return base;
  return text(base.replace(/\/+$/, ''), 500, '接口地址');
}
class SettingsRepository{
  constructor(root,{library,safeStorage,profiles=new ProfileRepository(root)}={}){this.root=path.resolve(root);this.library=library;this.safe=safeStorage;this.profiles=profiles;this.session=new Map();this.live=null;this.liveRoles=new Map();this.busy=false;}
  registerLive(instanceId,live){if(this.liveRoles.has(instanceId))throw Error('实例设置入口重复');this.liveRoles.set(instanceId,live);if(!live.textOnly)this.live=live;return ()=>{this.liveRoles.delete(instanceId);if(this.live===live)this.live=[...this.liveRoles.values()].filter(row=>!row.textOnly).at(-1)||null;};}
  getLive(characterId,version){return characterId?[...this.liveRoles.values()].find(l=>l.characterId===characterId&&(!version||l.version===version))||null:this.live;}
  multiRole(){return require('./multi-role-config.cjs').validate(this.core().data.multiRole);}
  shortcutBindings(data = this.core().data) {
    return require('../desktop-shortcuts.cjs').readShortcuts(data.ui?.shortcuts, process.platform === 'darwin');
  }

  saveShortcut({ action, accelerator, previous }) {
    const { validShortcut } = require('../desktop-shortcuts.cjs');
    const { data, revision } = this.core();
    const bindings = this.shortcutBindings(data);
    if (typeof action !== 'string' || !Object.hasOwn(bindings, action) || !validShortcut(accelerator))
      throw Error('设置格式无效');
    if (bindings[action] !== previous) throw Error('平台设置已改变，请重新载入');
    if (accelerator === previous) return bindings;
    if (Object.values(bindings).includes(accelerator)) throw Error('设置格式无效');
    bindings[action] = accelerator;
    data.ui = { ...(object(data.ui) ? data.ui : {}), shortcuts: bindings };
    this.writeCore(data, revision);
    return bindings;
  }

  appearanceMode(){
    const value=this.core().data.ui?.appearanceMode;
    return value==='classic'?'classic':'wardrobe';
  }

  quickMenu(data=this.core().data){
    return normalizeQuickMenu(data.ui?.quickMenu);
  }

  saveQuickMenu(actions,expectedRevision){
    const validated=validateQuickMenu(actions);
    const {data,revision}=this.core();
    if(expectedRevision!==revision)throw Error('平台设置已改变，请重新载入');
    data.ui={...(object(data.ui)?data.ui:{}),quickMenu:validated};
    this.writeCore(data,revision);
    return this.quickMenu(data);
  }

  chatAssistDefaults(data=this.core().data){
    const Assist=require('../core-chat-assist.cjs');
    return {
      prompted: data.ui?.chatAssistPrompted === true,
      settings: Assist.settings(data.chatAssistDefaults),
    };
  }

  saveChatAssistDefaults(input,expectedRevision){
    const Assist=require('../core-chat-assist.cjs');
    const {data,revision}=this.core();
    if(expectedRevision!==undefined&&expectedRevision!==revision)throw Error('平台设置已改变，请重新载入');
    if(input?.settings!==undefined)data.chatAssistDefaults=Assist.settings(input.settings);
    data.ui={...(object(data.ui)?data.ui:{}),chatAssistPrompted:true};
    this.writeCore(data,revision);
    return this.platform();
  }

  saveAppearanceMode(mode,expectedRevision){
    if(mode!=='classic'&&mode!=='wardrobe')throw Error('换装模式无效');
    const {data,revision}=this.core();
    if(expectedRevision!==revision)throw Error('平台设置已改变，请重新载入');
    data.ui={...(object(data.ui)?data.ui:{}),appearanceMode:mode};
    this.writeCore(data,revision);
    return this.appearanceMode();
  }

  saveMultiRole(value){const next=require('./multi-role-config.cjs').validate(value);if(next.autoRestore)throw Error('当前版本仅支持手动恢复阵容');const {data,revision}=this.core();data.multiRole=next;this.writeCore(data,revision);return next;}
  core(){
    const file=path.join(this.root,FILE),bytes=read(this.root,file);let data=bytes===null?null:JSON.parse(bytes);
    if(!data)data={format:FORMAT,version:1,defaults:Schema.values(Schema.common),connections:[]};
    if(data.format!==FORMAT||![1,2].includes(data.version)||!Array.isArray(data.connections)||!object(data.defaults))throw Error('平台设置损坏，已停止写入');
    if(data.version===2){if(!object(data.api)||!object(data.api.migration))throw Error('平台 API 设置损坏，已停止写入');require('./global-api-settings.cjs').validate(data.api.models,data.connections);}
    if(data.careResumedAt!==undefined&&(!Number.isSafeInteger(data.careResumedAt)||data.careResumedAt<0))throw Error('养成恢复时间无效，原设置已保留');
    require('./multi-role-config.cjs').validate(data.multiRole);require('./series-index.cjs').validate(data.seriesBindings);require('./graph-profile-overrides.cjs').validate(data.graphProfiles);require('./graph-views.cjs').validate(data.graphViews);require('./graph-relation-overrides.cjs').validate(data.graphRelations);
    if(data.petSizes!==undefined){
      const sizes=data.petSizes;
      if(!object(sizes)||!Number.isSafeInteger(sizes.generation)||sizes.generation<1||
        !Number.isSafeInteger(sizes.global)||sizes.global<0||sizes.global>sizes.generation||!Array.isArray(sizes.collections))throw Error('设置格式无效');
      for(const row of sizes.collections){
        if(!object(row)||typeof row.id!=='string'||!Number.isSafeInteger(row.generation)||row.generation<=sizes.global||row.generation>sizes.generation)throw Error('设置格式无效');
        Schema.validate({height:row.height},Schema.common);
      }
    }
    Schema.validate(data.defaults,Schema.common);return {data,revision:hash(bytes||'')};
  }
  graphProfiles(){
    const value=this.database?{format:'pet-graph-profile-overrides',version:1,entries:this.database.listGraphProfileOverrides()}:this.core().data.graphProfiles;
    return require('./graph-profile-overrides.cjs').validate(value);
  }

  saveGraphProfiles(value){
    const next=require('./graph-profile-overrides.cjs').validate(value);
    if(this.database){this.database.transaction(()=>this.database.replaceGraphProfileOverrides(next.entries));return {ok:true};}
    const {data,revision}=this.core();data.graphProfiles=next;this.writeCore(data,revision);return {ok:true};
  }

  graphRelations(){
    const value=this.database?{format:'pet-graph-relation-overrides',version:1,entries:this.database.listGraphRelationOverrides()}:this.core().data.graphRelations;
    return require('./graph-relation-overrides.cjs').validate(value);
  }

  saveGraphRelations(value){
    const next=require('./graph-relation-overrides.cjs').validate(value);
    if(this.database){this.database.transaction(()=>this.database.replaceGraphRelationOverrides(next.entries));return {ok:true};}
    const {data,revision}=this.core();data.graphRelations=next;this.writeCore(data,revision);return {ok:true};
  }

  writeCore(data,revision){return atomic(this.root,path.join(this.root,FILE),data,revision);}
  contentReferences(assetIds){
    const ids=new Set(assetIds),rows=[];
    for(const {profile,dataRoot}of this.profiles.listPrimary()){
      const meta=json(this.root,path.join(dataRoot,ROLE_FILE));if(!meta?.content)continue;
      const references=[...Object.values(meta.content.scenes||{}),meta.content.music];
      if(references.some(ref=>typeof ref==='string'&&ids.has(ref.split('|')[0])))rows.push({characterId:profile.characterId,profileId:profile.profileId});
    }return rows;
  }
  launchHistory(){const rows=this.core().data.launchHistory||[];return Array.isArray(rows)?rows.filter(r=>object(r)&&typeof r.characterId==='string'&&typeof r.version==='string'&&Number.isSafeInteger(r.startedAt)&&r.startedAt>=0).slice(0,24):[];}
  updateLaunchVersions(characters){
    const versions=new Map(characters.map(row=>[row.characterId,row.version]));
    const {data,revision}=this.core();
    let changed=false;
    for(const entries of [data.multiRole?.roster,data.launchHistory]){
      if(!Array.isArray(entries))continue;
      for(const entry of entries){
        const version=versions.get(entry?.characterId);
        if(version&&entry.version!==version){entry.version=version;changed=true;}
      }
    }
    if(changed)this.writeCore(data,revision);
  }

  recordLaunch(selection){

    this.library.resolve(selection.characterId,selection.version);
    const {data,revision}=this.core();
    data.launchHistory=[{characterId:selection.characterId,version:selection.version,startedAt:Date.now()},...this.launchHistory().filter(r=>r.characterId!==selection.characterId)].slice(0,24);
    this.writeCore(data,revision);
  }
  secret(connection,kind='key'){
    const ref=connection?.[kind+'Ref'];if(!ref)return '';
    if(this.session.has(ref))return this.session.get(ref);
    if(!/^[a-f0-9-]{36}$/.test(ref))throw Error('凭据引用无效');
    const bytes=read(this.root,path.join(this.root,'platform-credentials',ref+'.bin')); // encrypted bytes are read below, never decoded as text
    if(bytes===null)return '';
    if(!this.safe?.isEncryptionAvailable())throw Error('本机加密不可用，请重新填写连接凭据（仅本次会话）');
    try{return this.safe.decryptString(fs.readFileSync(path.join(this.root,'platform-credentials',ref+'.bin')));}catch{throw Error('连接凭据无法解密，原文件已保留');}
  }
  storeSecret(value){
    text(value,4000,'凭据');if(/[\r\n]/.test(value))throw Error('凭据不能包含换行');if(!value)return null;
    const ref=crypto.randomUUID();
    if(this.safe?.isEncryptionAvailable()){
      const file=path.join(this.root,'platform-credentials',ref+'.bin');safe(this.root,file);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,this.safe.encryptString(value),{flag:'wx'});
    }else this.session.set(ref,value);
    return ref;
  }
  connectionView(c){const present=ref=>!!ref&&/^[a-f0-9-]{36}$/.test(ref)&&(this.session.has(ref)||fs.existsSync(path.join(this.root,'platform-credentials',ref+'.bin')));return {id:c.id,name:c.name,type:c.type,adapter:c.type==='qq'?(c.adapter||'onebot-v11'):undefined,appId:c.type==='qq'?c.appId:undefined,baseUrl:c.baseUrl,self:c.self||'',eventPort:c.eventPort||3001,hasKey:present(c.keyRef),hasEventSecret:present(c.eventSecretRef),sessionOnly:[c.keyRef,c.eventSecretRef].some(ref=>ref&&this.session.has(ref))};}
  platform(){const {data,revision}=this.core();const localNlp=new (require('../local-nlp-bridge.cjs').LocalNLPBridge)(this.root).inspect();const assist=this.chatAssistDefaults(data);return {revision,defaults:{...Schema.values(Schema.common),...data.defaults},appearanceMode:data.ui?.appearanceMode==='classic'?'classic':'wardrobe',quickMenu:this.quickMenu(data),chatAssistPrompted:assist.prompted,chatAssistDefaults:assist.settings,connections:data.connections.map(c=>({...this.connectionView(c),references:this.references(c.id)})),api:this.apiView(),extensions:this.extensions(),sharedMemory:this.memoryEngine().overview(),localNlp,schema:clone(Schema.common)};}

  boundBotRoles() {
    const ids = new Set();
    for (const { profile, dataRoot } of this.profiles.listPrimary()) {
      try {
        const meta = json(this.root, path.join(dataRoot, ROLE_FILE));
        if (meta?.models?.qq?.enabled && meta.models.qq.connectionId && meta.qq?.binding) ids.add(profile.characterId);
      } catch { /* A damaged profile must not prevent other channels from connecting. */ }
    }
    return ids;
  }
  botSummary() {
    const active = [...this.liveRoles.values()].map(role => ({
      role, status: role.botStatus?.(),
    }));
    return this.core().data.connections.filter(c => c.type === 'qq').map(c => {
      const roles = active.filter(({status}) => status?.connectionId === c.id).map(({role, status}) => ({
        characterId: role.characterId, version: role.version, state: status.state,
      }));
      const missingKey = c.adapter === 'qq-official' && !this.connectionView(c).hasKey;
      return { id: c.id, name: c.name, roles, missingKey };
    });
  }
  references(id){
    const rows=this.extensionReferences(id),core=this.core(),installed=this.library.view().items,identities=new Map(installed.map(item=>[item.characterId,item.name]));
    if(core.data.api)for(const [purpose,row]of Object.entries(core.data.api.models))if(row.connectionId===id)rows.push({characterId:'platform',name:'全局 '+purpose});
    for(const item of this.profiles.listPrimary?.()||[])if(!identities.has(item.profile.characterId))identities.set(item.profile.characterId,item.profile.characterId);
    for(const [characterId,name] of identities){const location=this.profiles.findPrimary(characterId);if(!location)continue;const meta=json(this.root,path.join(location.dataRoot,ROLE_FILE));if(meta&&Object.entries(meta.models||{}).some(([p,m])=>(!core.data.api||p==='qq')&&m.connectionId===id))rows.push({characterId,name});}return rows;
  }
  defaults(patch,revision,appearanceMode,quickMenu){const {data,revision:current}=this.core();if(revision!==current)throw Error('平台设置已改变，请重新载入');if(appearanceMode!==undefined&&!['classic','wardrobe'].includes(appearanceMode))throw Error('换装模式无效');const nextQuickMenu=quickMenu!==undefined?validateQuickMenu(quickMenu):undefined;data.defaults={...data.defaults,...Schema.validate(patch,Schema.common)};if(appearanceMode!==undefined||nextQuickMenu!==undefined)data.ui={...(object(data.ui)?data.ui:{}),...(appearanceMode!==undefined?{appearanceMode}:{}),...(nextQuickMenu!==undefined?{quickMenu:nextQuickMenu}:{})};this.writeCore(data,current);return this.platform();}

  scanTarget(connection) {
    if (connection?.adapter === 'qq-official') return this.secret(connection, 'scanner');
  }
  saveConnection(input,revision,scanner){
    const {data,revision:current}=this.core();if(revision!==current)throw Error('连接已改变，请重新载入');
    const old=input.id?data.connections.find(c=>c.id===input.id):null;if(input.id&&!old)throw Error('连接不存在');
    const type=input.type;if(!['chat','responses','messages','interactions','jev','image','qq'].includes(type))throw Error('连接协议无效');
    const adapter=type==='qq'?require('../bot-adapter.cjs').adapterId(input.adapter??old?.adapter??(old||input.baseUrl?'onebot-v11':'qq-official')):undefined;
    const official=adapter==='qq-official';
    const appId=official?String(input.appId??old?.appId??'').trim():undefined;
    if(official&&!/^\d{1,32}$/.test(appId))throw Error('QQ 官方 Bot AppID 格式无效');
    const c={...(adapter?{adapter}:{}),...(official?{appId}:{}),id:old?.id||crypto.randomUUID(),name:text(input.name,80,'连接名称').trim(),type,baseUrl:official?'':url(input.baseUrl,type),self:official?'':text(input.self??old?.self??'',15,'QQ 账号'),eventPort:official?3001:input.eventPort??old?.eventPort??3001};
    if(!c.name||(!official&&!c.baseUrl)||!Number.isInteger(c.eventPort)||c.eventPort<1024||c.eventPort>65535||c.self&&!/^[1-9]\d{4,14}$/.test(c.self))throw Error('连接名称、地址或端口无效');
    if(old&&old.type!==type&&this.references(old.id).length)throw Error('连接正在被角色使用，不能改变协议');
    const changed=old&&(old.baseUrl!==c.baseUrl||old.type!==type||(old.adapter||'onebot-v11')!==(adapter||'onebot-v11')||old.appId!==c.appId);
    for(const kind of ['key','eventSecret']){
      if(official&&kind==='eventSecret'){c.eventSecretRef=null;continue;}
      const typed=input[kind]||'',clear=input['clear'+kind[0].toUpperCase()+kind.slice(1)]===true;
      if(changed&&old[kind+'Ref']&&!typed&&!clear)throw Error('服务地址已改变，请重新填写或明确清除凭据');
      c[kind+'Ref']=clear?null:typed?this.storeSecret(typed):old?.[kind+'Ref']||null;
    }
    if (official && c.keyRef) {
      if (scanner) c.scannerRef = this.storeSecret(scanner);
      else if (!changed && old?.keyRef === c.keyRef) c.scannerRef = old.scannerRef;
    }
    if(['chat','responses','messages','interactions'].includes(type)){
      if(input.key||input.clearKey===true)c.modelKeyVersion=require('./model-keys.cjs').nextVersion(old?.modelKeyVersion);
      else if(!changed&&old?.modelKeyVersion)c.modelKeyVersion=old.modelKeyVersion;
    }
    if(old)data.connections[data.connections.indexOf(old)]=c;else data.connections.push(c);
    if(data.api?.models.chat.connectionId===c.id&&(!old||old.baseUrl!==c.baseUrl||old.type!==c.type||old.keyRef!==c.keyRef))Object.assign(data.api.models.chat,{vision:'unknown',visionVerified:false,visionTarget:''});
    this.writeCore(data,current);
    return this.platform();
  }
  deleteConnection(id,revision){const {data,revision:current}=this.core();if(current!==revision)throw Error('连接已改变，请重新载入');const refs=this.references(id);if(refs.length)throw Error('连接仍被以下角色使用：'+refs.map(r=>r.name).join('、'));data.connections=data.connections.filter(c=>c.id!==id);this.writeCore(data,current);return this.platform();}
  context(characterId,version){
    const pack=this.library.sourcePack?.(characterId,version)??this.library.resolve(characterId,version);
    const location=this.profiles.ensurePrimary(characterId);
    let state,appearancePack,canon;
    const appearance=()=>appearancePack??=this.library.settingsAppearance?.(pack)??pack;
    const story=value=>(canon??=require('../canon-factory.cjs').createCanon({pack})).companionStory(value);
    const noop=()=>({});
    return {pack,...location,appearance,story,get state(){
      return state??=require('../state.cjs').createStateContext({characterId,adapter:pack.manifest.runtime.adapter,
        appearance:appearance().read('appearance'),persona:pack.read('persona'),appearanceRules:appearance().read('appearanceRules'),
        services:{canon:{companionStory:story,annotateLocal:noop},dialogue:{action:noop,context:noop,part:noop},daily:{cooldowns:{},reaction:noop}}});
    },dispose:()=>state?.dispose()};
  }
  sizeGroup(ctx,core){
    const {characterId}=ctx.profile,{presentation}=ctx.pack.manifest;
    return this.content?.groupFor(characterId,presentation,core.data) || presentation?.collectionId || 'ungrouped';
  }
  sizeRule(ctx,core){
    const sizes=core.data.petSizes;
    const group=sizes?.collections.length?this.sizeGroup(ctx,core):null;
    return sizes?.collections.find(row=>row.id===group) ??
      {generation:sizes?.global??0,height:core.data.defaults.height??Schema.common.height.value};
  }
  // A broad save replaces older personal sizes in one atomic write, including
  // profiles that are offline. Later personal edits take precedence again.
  preparePetSize(input){
    const {characterId,version,scope,height}=input;
    Schema.validate({height},Schema.common);
    const core=this.core(),{data}=core;
    if(input.platformRevision!==core.revision)throw Error('平台设置已改变，请重新载入');
    const ctx=this.context(characterId,version);
    try{
      const {meta,file,revision}=this.readRole(ctx,core);
      if(input.profileId!==meta.profileId||input.revision!==revision)throw Error('角色或平台设置已改变，请重新载入');
      const group=this.sizeGroup(ctx,core);
      if(scope==='role'){
        meta.overrides.height=height;
        meta.heightGeneration=data.petSizes?.generation??0;
        return {includes:role=>role.characterId===characterId,save:()=>atomic(this.root,file,meta,revision)};
      }
      if(scope!=='all'&&(scope!=='collection'||group==='ungrouped'||group!==input.groupId))throw Error('角色当前不属于集合');
      const sizes=data.petSizes??{generation:0,global:0,collections:[]};
      const generation=++sizes.generation;
      if(scope==='all'){
        data.defaults.height=height;
        sizes.global=generation;
        sizes.collections=[];
      }else{
        sizes.collections=sizes.collections.filter(row=>row.id!==group);
        sizes.collections.push({id:group,height,generation});
      }
      data.petSizes=sizes;
      return {
        includes:role=>{
          if(scope==='all')return true;
          const other=this.context(role.characterId,role.version);
          try{return this.sizeGroup(other,core)===group;}finally{other.dispose();}
        },
        save:()=>this.writeCore(data,core.revision),
      };
    }finally{ctx.dispose();}
  }
  readRole(ctx,core=this.core()){
    const file=path.join(ctx.dataRoot,ROLE_FILE),bytes=read(this.root,file);
    const meta=this.ensureRoleSettings(ctx,bytes===null?null:parseConfig(bytes,file));
    if((meta.heightGeneration??0)<this.sizeRule(ctx,core).generation)delete meta.overrides.height;
    return {meta,file,revision:hash(bytes??JSON.stringify(meta,null,2)+'\n')};
  }
  ensureRoleSettings(ctx,existing=json(this.root,path.join(ctx.dataRoot,ROLE_FILE))){
    const file=path.join(ctx.dataRoot,ROLE_FILE);if(existing){this.validateMeta(existing,ctx);existing.qq=require('../bot-adapters.cjs').validateConfig(existing.qq);existing.proactive=Proactive.config(existing.proactive||Proactive.legacy(existing.qq));return existing;}
    const state=ctx.state.defaults(),c=require('../companion-store.cjs').defaults();
    const meta={format:ROLE_FORMAT,version:1,characterId:ctx.profile.characterId,profileId:ctx.profile.profileId,overrides:{},behavior:Schema.pick(state.settings,Object.keys(Schema.behavior)),appearance:Schema.pick(state.settings,[...Object.keys(Schema.appearance),'outfit','pose','headwear','waist','shoes','expression']),character:state.character,story:state.story,persona:{persona:state.ai.persona,notes:state.ai.notes},models:{},qq:c.qq,automaticMemory:c.automaticMemory,proactive:c.proactiveConfig};
    for(const purpose of ['chat','presentation','memory','image','qq']){
      const cfg=purpose==='chat'?state.ai:purpose==='qq'?c.qq:purpose==='image'?c.image:c.routes[purpose];
      meta.models[purpose]={connectionId:null,model:cfg?.model||'',enabled:false,maxOutputTokens:cfg?.maxOutputTokens||(purpose==='chat'?20000:2400),timeoutMs:cfg?.timeoutMs||60000,prompt:cfg?.prompt||'',vision:'unknown',visionVerified:false,visionTarget:''};
    }
    this.validateMeta(meta,ctx);atomic(this.root,file,meta,hash(''));return meta;
  }
  validateMeta(meta,ctx){
    if(meta.format!==ROLE_FORMAT||meta.version!==1||meta.characterId!==ctx.profile.characterId||meta.profileId!==ctx.profile.profileId||!object(meta.models)||!object(meta.character)||!object(meta.appearance)||!object(meta.persona)||!object(meta.story)||!object(meta.qq)||typeof meta.automaticMemory!=='boolean')throw Error('角色设置身份或格式无效，原文件已保留');
    if(meta.heightGeneration!==undefined&&(!Number.isSafeInteger(meta.heightGeneration)||meta.heightGeneration<0))throw Error('设置格式无效');
    if(meta.quickMenu!==undefined)validateQuickMenu(meta.quickMenu);
    Schema.validate(meta.overrides,Schema.common);Schema.validate(meta.behavior,Schema.behavior);
    for(const purpose of ['chat','presentation','memory','image','qq']){const row=meta.models[purpose];if(!object(row)||typeof row.enabled!=='boolean'||typeof row.model!=='string'||typeof row.prompt!=='string'||!Number.isSafeInteger(row.maxOutputTokens)||row.maxOutputTokens<1||!Number.isInteger(row.timeoutMs)||row.timeoutMs<1000||row.timeoutMs>600000)throw Error('角色模型设置损坏，原文件已保留');}
    for(const key of Object.keys(Schema.appearance))if(Object.hasOwn(meta.appearance,key))Schema.validate({[key]:meta.appearance[key]},Schema.appearance);
    if(meta.proactive!==undefined)Proactive.config(meta.proactive);return meta;
  }
  appearanceSchema(rules){
    return {...clone(Schema.appearance),outfit:{label:'启动衣装',type:'select',options:rules.outfitNames},
      pose:{label:'启动姿态',type:'select',options:rules.poseNames},headwear:{label:'启动头饰',type:'select',options:rules.headNames},
      waist:{label:'启动腰饰',type:'select',options:rules.waistNames},shoes:{label:'启动时穿鞋',type:'boolean'},
      expression:{label:'启动表情',type:'select',options:{auto:'自动表情',...require('../expression.js').names}}};
  }
  effective(ctx,meta,core,appearance){
    const settings={...Schema.values(Schema.common),...core.data.defaults,height:this.sizeRule(ctx,core).height,...meta.overrides};
    return appearance?ctx.state.validateSettings({...settings,...meta.behavior,...meta.appearance},ctx.state.defaultSettings()):settings;
  }
  roleView(ctx,{meta,revision},core,version,section){
    const {pack,profile}=ctx,{characterId,profileId}=profile,{name,presentation}=pack.manifest;
    const full=section===undefined,assets=full||section==='assets',books=full||section==='worldbook',persona=full||section==='persona';
    const groupId=this.sizeGroup(ctx,core),size=this.sizeRule(ctx,core);
    const defaultQuickMenu=this.quickMenu(core.data);
    const view={characterId,profileId,version,name,presentation:clone(presentation),revision,platformRevision:core.revision,meta,
      effective:this.effective(ctx,meta,core,assets),quickMenu:meta.quickMenu?[...meta.quickMenu]:null,defaultQuickMenu,effectiveQuickMenu:meta.quickMenu?[...meta.quickMenu]:defaultQuickMenu,
      groupId,collectionSize:!!size.id,defaults:{...Schema.values(Schema.common),...core.data.defaults,height:size.height},
      sources:Object.fromEntries(Object.keys(Schema.common).map(key=>[key,Object.hasOwn(meta.overrides,key)?'role':'platform'])),
      schema:{common:clone(Schema.common)},capabilities:{voice:!!presentation.voice}};
    if(persona){view.schema.behavior=clone(Schema.behavior);view.proactiveSchema=clone(Proactive.schema);view.relationshipDefault=pack.read('relationship').instruction||'';}
    if(assets){const rules=ctx.appearance().read('appearanceRules');view.schema.appearance=this.appearanceSchema(rules);view.capabilities.adult=!!rules.restrictedOutfits?.length;view.assets=this.content?.available(characterId)||[];}
    if(books){view.worldbook=this.roleWorldbook(ctx).read();view.collectionWorldbook=this.collectionView({characterId},groupId);}
    if(full||section==='models')view.connections=core.data.connections.map(c=>{
      const connection = this.connectionView(c);
      if (section === 'models' && c.adapter === 'qq-official') connection.hasScanTarget = !!c.scannerRef;
      return connection;
    });
    if(full){view.groups=this.content?.groups().groups||[];view.capabilities.archive=pack.summary().features.archive;}
    return view;
  }
  role(characterId,version,section){
    const ctx=this.context(characterId,version);try{
      const core=this.core(),record=this.readRole(ctx,core);
      if(section===undefined)this.checkRoleVision(record.meta,core);
      return this.roleView(ctx,record,core,version,section);
    }finally{ctx.dispose();}
  }
  checkRoleVision(meta,core){
    if(core.data.api||!meta.models.chat.visionVerified)return;
    const row=meta.models.chat,c=core.data.connections.find(c=>c.id===row.connectionId);
    try{if(c&&require('../vision-config.cjs').identity({...row,baseUrl:c.baseUrl},this.secret(c))===row.visionTarget)return;}catch{}
    Object.assign(row,{vision:'unknown',visionVerified:false,visionTarget:''});
  }
  roleWorldbook(ctx){return new Worldbook.WorldbookStore(ctx.dataRoot,ctx.profile.characterId,{database:this.database,profileId:ctx.profile.profileId});}
  saveRole(input,policy={},beforeWrite=()=>{}){
    const ctx=this.context(input.characterId,input.version);try{
      const core=this.core(),{meta:previous,file,revision}=this.readRole(ctx,core),meta=clone(previous);
      if(input.profileId!==meta.profileId||input.revision!==revision||input.platformRevision!==core.revision)throw Error('角色或平台设置已改变，请重新载入');
      if(input.changes!==undefined&&!object(input.changes))throw Error('设置格式无效');
      const batch=input.changes!==undefined,changes=input.changes??{[input.section]:input.patch||{}};
      for(const [section,patch] of Object.entries(changes))this.applyRolePatch(ctx,meta,core,section,patch,batch?policy[section]:policy);
      if(changes.desktop?.height!==undefined && changes.desktop.height!==previous.overrides.height)
        meta.heightGeneration=core.data.petSizes?.generation??0;
      this.validateMeta(meta,ctx);
      const changed=!isDeepStrictEqual(previous,meta);
      const record={meta,revision};
      if(changed){beforeWrite(previous,meta);record.revision=atomic(this.root,file,meta,revision);}
      if(batch)return {...record,changed,effective:this.effective(ctx,meta,core,!!changes.character?.appearance)};
      this.checkRoleVision(meta,core);
      return this.roleView(ctx,record,core,input.version);
    }finally{ctx.dispose();}
  }
  applyRolePatch(ctx,meta,core,section,patch,{desktopFields,contentMemoryEnabled=true}={}){
    if(!object(patch))throw Error('设置格式无效');
    if(section==='desktop'){
      const hasQuickMenu=Object.hasOwn(patch,'quickMenu');
      const {quickMenu,...desktopPatch}=patch;
      const validated=Schema.validate(desktopPatch,Schema.common);
      if(desktopFields){for(const key of Object.keys(validated))if(!desktopFields.includes(key))throw Error('设置入口已撤销');meta.overrides={...Object.fromEntries(Object.entries(meta.overrides).filter(([key])=>!desktopFields.includes(key))),...validated};}
      else meta.overrides=validated;
      if(hasQuickMenu){if(quickMenu===null)delete meta.quickMenu;else meta.quickMenu=validateQuickMenu(quickMenu);}
    }
    else if(section==='proactive'){meta.proactive=Proactive.config(patch.proactive,meta.proactive);meta.qq.proactive=meta.proactive.enabled&&meta.proactive.channel==='qq';}
    else if(section==='behavior')meta.behavior={...meta.behavior,...Schema.validate(patch,Schema.behavior)};
    else if(section==='character'){
      for(const key of ['address','relationship','catchphrase','notes'])meta.character[key]=text(patch.character?.[key]??meta.character[key],600,key);
      for(const key of ['persona','notes'])meta.persona[key]=text(patch.persona?.[key]??meta.persona[key],key==='persona'?3000:1200,key);
      if(patch.appearance){
        const rules=ctx.appearance().read('appearanceRules');
        meta.appearance={...meta.appearance,...Schema.validate(patch.appearance,this.appearanceSchema(rules))};
        meta.appearance=Schema.pick(ctx.state.validateSettings(meta.appearance,ctx.state.defaultSettings()),Object.keys(meta.appearance));
      }
      if(patch.story)meta.story=ctx.story(patch.story);
    }else if(section==='models'){
      if(Object.keys(patch.models||{}).some(p=>p!=='qq'))throw Error('请从“设置 → AI 聊天”保存全局 API，角色 API 设置入口已撤销');
      const priorConnectionId=meta.models.qq.connectionId;for(const purpose of ['qq']){
        const row=patch.models?.[purpose];if(!row)throw Error('缺少用途配置');const c=core.data.connections.find(c=>c.id===row.connectionId);
        if(row.connectionId&&!c)throw Error('所选连接不存在');
        if(c&&!(purpose==='presentation'?['chat','responses','messages','interactions','jev']:purpose==='image'?['image']:purpose==='qq'?['qq']:['chat','responses','messages','interactions']).includes(c.type))throw Error('连接协议与用途不兼容');
        if(typeof row.enabled!=='boolean'||!Number.isSafeInteger(row.maxOutputTokens)||row.maxOutputTokens<1||!Number.isInteger(row.timeoutMs)||row.timeoutMs<1000||row.timeoutMs>600000)throw Error('模型开关、额度或超时无效');
        const next={connectionId:row.connectionId||null,model:text(row.model||'',500,'模型名称').trim(),enabled:row.enabled,maxOutputTokens:row.maxOutputTokens,timeoutMs:row.timeoutMs,prompt:require('../model-prompts.js').validate(row.prompt||''),vision:['unknown','unsupported'].includes(row.vision)?row.vision:meta.models[purpose].vision,visionVerified:meta.models[purpose].visionVerified,visionTarget:meta.models[purpose].visionTarget};
        if(next.enabled&&(!c||purpose!=='qq'&&!next.model))throw Error('启用前请选择连接并填写模型');
        if(next.connectionId!==meta.models[purpose].connectionId||next.model!==meta.models[purpose].model){next.vision='unknown';next.visionVerified=false;next.visionTarget='';}
        meta.models[purpose]=next;
      }
      const connection=core.data.connections.find(row=>row.id===meta.models.qq.connectionId&&row.type==='qq');
      const adapter=connection?.adapter||'onebot-v11';
      const prior=meta.qq;
      const q=require('../bot-adapters.cjs').validateConfig({...prior,...patch.qq,adapter,appId:connection?.appId||'',enabled:false},prior);
      if(adapter!==(prior.adapter||'onebot-v11')||q.player!==prior.player||q.appId!==prior.appId||q.targetId!==prior.targetId||q.targetKind!==prior.targetKind||meta.models.qq.connectionId!==priorConnectionId){q.binding='';q.self='';}
      if (adapter === 'qq-official' && patch.useScanner === false && !q.targetId) q.manualTarget = true;
      // Only the host can supply a scanner identity tied to this connection's credentials.
      if (adapter === 'qq-official' && q.targetKind === 'private' && meta.models.qq.enabled && patch.useScanner) {
        const scanner = this.scanTarget(connection);
        const key = this.secret(connection);
        if (!key || !scanner || (q.targetId && scanner !== q.targetId)) throw Error('扫码授权已改变，请重新选择连接');
        delete q.manualTarget;
        q.targetId = scanner;
        q.self = q.appId;
        q.binding = require('../bot-adapters.cjs').create(adapter).binding(q, { get: () => key });
      }
      q.enabled=meta.models.qq.enabled&&!!q.binding;q.proactive=meta.proactive.enabled&&meta.proactive.channel==='qq';meta.qq=q;
    }else if(section==='content'){
      if(contentMemoryEnabled){if(typeof patch.automaticMemory!=='boolean')throw Error('记忆开关无效');meta.automaticMemory=patch.automaticMemory;}
      if(patch.content){const assets=this.content?.available(ctx.profile.characterId),scenes={};for(const [scene,reference] of Object.entries(patch.content.scenes||{})){if(!['work','break','home','festival','bath'].includes(scene))throw Error('场景位置无效');if(reference&&this.content?.choice(ctx.profile.characterId,reference,assets)?.kind!=='image')throw Error('请选择此角色可用的场景图片');if(reference)scenes[scene]=reference;}
        if(patch.content.music&&this.content?.choice(ctx.profile.characterId,patch.content.music,assets)?.kind!=='music')throw Error('请选择此角色可用的音乐');meta.content={scenes,music:patch.content.music||null};}
    }
    else throw Error('设置分区无效');
  }
  worldbook(input){const ctx=this.context(input.characterId,input.version);try{if(ctx.profile.profileId!==input.profileId)throw Error('档案身份不匹配');return new Worldbook.WorldbookStore(ctx.dataRoot,input.characterId,{database:this.database,profileId:ctx.profile.profileId}).save(input.book,input.revision);}finally{ctx.dispose();}}
  collectionBook(groupId='example-work'){
    const book=require('../collection-worldbook.cjs'),source=this.library.collectionWorldbook?.(groupId);
    const name=source?.name||this.core().data.groups?.find(group=>group.id===groupId)?.name||(groupId==='example-work'?'示例作品':groupId);
    const prepared=!source&&groupId===book.Model.GROUP&&book.available?{base:book.BASE}:book.packageBase(groupId,name,source?.document||{});
    return new book.Store(this.root,{database:this.database,collectionId:groupId,base:prepared.base,sourceRecords:prepared.sources});
  }

  collectionView(input,group=this.content?.groupFor(input.characterId)){if(!group||group==='ungrouped')return {available:false,groupId:group||'ungrouped'};return {available:true,...this.collectionBook(group).view({spoilers:input.spoilers===true,query:input.query||''})};}
  collectionSave(input){const group=this.content?.groupFor(input.characterId);if(!group||group==='ungrouped')throw Error('角色当前不属于集合');const s=this.collectionBook(group),M=require('../collection-worldbook-model.cjs');let value=s.read().workspace;

    if(!Array.isArray(input.actions)||input.actions.length>400)throw Error('集合保存操作无效');for(const a of input.actions)value=M.mutate(s.base,value,a.action,a.value);
    s.save(value,input.revision,input.baseVersion);return this.collectionView(input);}
  collectionPreview(input){const book=require('../collection-worldbook.cjs'),group=this.content?.groupFor(input.characterId);const ctx=this.context(input.characterId,input.version);try{const personal=input.book?Worldbook.validate(input.book,input.characterId):new Worldbook.WorldbookStore(ctx.dataRoot,input.characterId,{database:this.database,profileId:ctx.profile.profileId}).snapshot();return book.select(group&&group!=='ungrouped'?this.collectionBook(group).snapshot(group):null,personal,String(input.text||''),input.spoilers===true);}finally{ctx.dispose();}}

  runtimePatch(characterId,version,patch){
    const ctx=this.context(characterId,version);try{
      const meta=this.ensureRoleSettings(ctx),file=path.join(ctx.dataRoot,ROLE_FILE),revision=hash(read(this.root,file)||'');
      const common=Schema.pick(patch,Object.keys(Schema.common)),behavior=Schema.pick(patch,Object.keys(Schema.behavior));
      if(typeof patch.walking==='boolean')behavior.behaviorMode=patch.walking?'free':'fixed';
      if(!Object.keys(common).length&&!Object.keys(behavior).length)return;
      if(Object.hasOwn(common,'height'))meta.heightGeneration=this.core().data.petSizes?.generation??0;
      Object.assign(meta.overrides,Schema.validate(common,Schema.common));Object.assign(meta.behavior,Schema.validate(behavior,Schema.behavior));atomic(this.root,file,meta,revision);
    }finally{ctx.dispose();}
  }
  runtimeAppearance(characterId,version,settings,patch){
    const ctx=this.context(characterId,version);try{
      const meta=this.ensureRoleSettings(ctx),file=path.join(ctx.dataRoot,ROLE_FILE),revision=hash(read(this.root,file)||'');
      const value=ctx.state.validateSettings(settings,ctx.state.defaultSettings()),keys=new Set();
      for(const key of ['outfit','pose','headwear','helmet','waist','shoes','expression','expressionEyes','expressionMouth','expressionBlush','outfitSubstates','adultMode'])if(Object.hasOwn(patch,key))keys.add(key);
      if(keys.has('helmet'))keys.add('headwear');
      if(Object.hasOwn(patch,'outfit')||Object.hasOwn(patch,'wear'))for(const key of ['outfit','headwear','waist','shoes','outfitSubstates'])keys.add(key);
      for(const key of keys)if(Object.hasOwn(value,key))meta.appearance[key]=clone(value[key]);
      if(Object.hasOwn(patch,'behaviorMode'))meta.behavior.behaviorMode=Schema.validate({behaviorMode:value.behaviorMode},Schema.behavior).behaviorMode;
      this.validateMeta(meta,ctx);atomic(this.root,file,meta,revision);
    }finally{ctx.dispose();}
  }

  runtimeQQ(characterId,version,qq){const ctx=this.context(characterId,version);try{const meta=this.ensureRoleSettings(ctx),file=path.join(ctx.dataRoot,ROLE_FILE),revision=hash(read(this.root,file)||'');meta.qq=clone(qq);meta.models.qq.enabled=qq.enabled;atomic(this.root,file,meta,revision);}finally{ctx.dispose();}}
  verifyVision(characterId,version,target){const ctx=this.context(characterId,version);try{const meta=this.ensureRoleSettings(ctx),file=path.join(ctx.dataRoot,ROLE_FILE),revision=hash(read(this.root,file)||'');Object.assign(meta.models.chat,{vision:'supported',visionVerified:true,visionTarget:target});atomic(this.root,file,meta,revision);}finally{ctx.dispose();}return this.role(characterId,version);}
  resolve(characterId,version){
    const ctx=this.context(characterId,version);try{
      const core=this.core(),{meta}=this.readRole(ctx,core),connections={};
      this.checkRoleVision(meta,core);
      const view={profileId:ctx.profile.profileId,meta,worldbook:this.roleWorldbook(ctx).read(),connections:core.data.connections.map(c=>this.connectionView(c))};
      for(const [purpose,row] of Object.entries(meta.models)){
        if(purpose!=='qq'&&core.data.api){connections[purpose]=this.resolveApi(purpose,core);continue;}
        const c=core.data.connections.find(c=>c.id===row.connectionId);
        connections[purpose]={...row,baseUrl:c?.baseUrl||'',provider:(['jev','responses','messages','interactions'].includes(c?.type)?c?.type:'chat'),key:c?this.secret(c):'',eventSecret:c?this.secret(c,'eventSecret'):'',adapter:c?.adapter,appId:c?.appId,self:c?.self||'',eventPort:c?.eventPort||3001};
      }
      const extensions=this.resolvedExtensions();connections.chat.frontendRouting=extensions.chat;connections.chat.extensionRevision=extensions.revision;
      return {view,settings:this.effective(ctx,meta,core,true),quickMenu:meta.quickMenu?[...meta.quickMenu]:this.quickMenu(core.data),character:meta.character,story:meta.story,persona:meta.persona,connections,qq:meta.qq,automaticMemory:meta.automaticMemory,proactive:meta.proactive};
    }finally{ctx.dispose();}
  }
}
Object.assign(SettingsRepository.prototype,require('./global-api-settings.cjs').methods({json,read}));
Object.assign(SettingsRepository.prototype,require('./model-extensions.cjs').methods());
module.exports={SettingsRepository,FILE,ROLE_FILE,FORMAT,ROLE_FORMAT,atomic,url,readSafe:read,safePath:safe};
