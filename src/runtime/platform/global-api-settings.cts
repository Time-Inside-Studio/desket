// Model services are installation-wide; QQ remains in the existing role settings.
const crypto=require('node:crypto'),path=require('node:path');
const PURPOSES=['chat','presentation','memory','image'];
const names={chat:'文字聊天',presentation:'角色表现',memory:'记忆总结',image:'生图'};
const copy=value=>structuredClone(value);
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function defaults(){return Object.fromEntries(PURPOSES.map(p=>[p,{connectionId:null,model:'',enabled:false,maxOutputTokens:p==='chat'?20000:2400,timeoutMs:60000,prompt:'',vision:'unknown',visionVerified:false,visionTarget:'',...(p==='presentation'?{mode:'inline'}:p==='memory'?{mode:'inherit'}:{}) }]));}
function validate(models,connections){
  if(!models||typeof models!=='object'||Array.isArray(models)||Object.keys(models).some(p=>!PURPOSES.includes(p)))throw Error('全局 API 用途配置无效');
  const result: ReturnType<typeof defaults> = {};
  for(const p of PURPOSES){
    const r=models[p],c=connections.find(c=>c.id===r?.connectionId);
    if(!r||typeof r.enabled!=='boolean'||typeof r.model!=='string'||r.model.length>500||typeof r.prompt!=='string'||r.prompt.length>12000||!Number.isSafeInteger(r.maxOutputTokens)||r.maxOutputTokens<1||!Number.isInteger(r.timeoutMs)||r.timeoutMs<1000||r.timeoutMs>600000)throw Error(names[p]+'参数无效');
    if(r.connectionId!==null&&(typeof r.connectionId!=='string'||!c))throw Error('所选 API 服务不存在');
    if(c&&!(p==='presentation'?['chat','responses','messages','interactions','jev']:p==='image'?['image']:['chat','responses','messages','interactions']).includes(c.type))throw Error('连接协议与用途不兼容');
    const mode=p==='presentation'?(r.mode??(r.enabled?'custom':'inline')):p==='memory'?(r.mode??(r.enabled?'custom':'disabled')):undefined;
    if(p==='presentation'&&!['inline','custom','disabled'].includes(mode))throw Error('角色表现模式无效');
    if(p==='memory'&&!['inherit','custom','disabled'].includes(mode))throw Error('记忆总结模式无效');
    const customEnabled=p==='presentation'||p==='memory'?mode==='custom':r.enabled;
    if(customEnabled&&(!c||!r.model.trim()))throw Error('启用前请选择连接并填写模型');
    const vision=r.vision??'unknown';if(!['unknown','supported','unsupported'].includes(vision))throw Error('图片理解设置无效');
    const reasoningEffort=p==='chat'?r.reasoningEffort:undefined;
    if(reasoningEffort!==undefined&&reasoningEffort!==''&&!require('../model-providers.cjs').reasoningLevels(c?.type).includes(reasoningEffort))throw Error('思考强度与所选服务不兼容');
    const sampling=p==='chat'?require('../model-wire.cjs').validateModelSampling(r.sampling):{};
    result[p]={connectionId:r.connectionId,model:r.model.trim(),enabled:p==='presentation'||p==='memory'?mode==='custom':r.enabled,maxOutputTokens:r.maxOutputTokens,timeoutMs:r.timeoutMs,prompt:require('../model-prompts.js').validate(r.prompt),vision:p==='chat'?vision:'unknown',visionVerified:p==='chat'&&r.visionVerified===true,visionTarget:p==='chat'&&typeof r.visionTarget==='string'?r.visionTarget:'',...(mode?{mode}:{}),...(Object.keys(sampling).length?{sampling}:{}),...(reasoningEffort?{reasoningEffort}:{})};
  }
  return result;
}
function methods({json,read:_read}){return {
  apiCandidates(){
    const core=this.core(),groups=new Map(),locations=new Map();
    for(const loc of this.profiles.listPrimary())locations.set(loc.profile.characterId,loc.dataRoot);
    const items=this.library.view().items;
    for(const item of items)if(!locations.has(item.characterId))locations.set(item.characterId,require('../character-pack.cjs').storageRoot(this.root,item.characterId));
    for(const [id,root] of locations){
      const meta=json(this.root,path.join(root,'profile-settings.json'));
      if(!meta)continue;
      let models=Object.fromEntries(PURPOSES.map(p=>[p,{...defaults()[p],...meta.models?.[p]}]));
      if(!PURPOSES.some(p=>models[p].connectionId||models[p].enabled))continue;
      models=Object.fromEntries(PURPOSES.map(p=>[p,{...defaults()[p],...Object.fromEntries(Object.keys(defaults()[p]).filter(k=>Object.hasOwn(models[p],k)).map(k=>[k,models[p][k]]))}]));
      const serviceFor=connectionId=>core.data.connections.find(c=>c.id===connectionId);
      // Credential references (not secret plaintext) distinguish services safely.
      const signature=digest(PURPOSES.map(p=>{const {connectionId,...r}=models[p],c=serviceFor(connectionId);return [r,c&&[c.type,c.baseUrl,c.keyRef||'']];}));
      const name=items.find(i=>i.characterId===id)?.name||id;
      const previous=groups.get(signature);
      if(previous)previous.sources.push({characterId:id,name});
      else groups.set(signature,{id:signature,models,services:[],sources:[{characterId:id,name}]});
    }
    return [...groups.values()];
  },
  apiView(){
    const {data,revision}=this.core();
    const candidates=data.api?[]:this.apiCandidates();
    return {revision,configured:!!data.api,models:copy(data.api?.models||defaults()),candidates,migration:data.api?.migration||null};
  },
  saveApi(input){
    const {data,revision}=this.core();if(input.revision!==revision)throw Error('平台 API 设置已改变，请重新载入');
    const candidates=data.api?[]:this.apiCandidates();
    const chosen=candidates.find(c=>c.id===input.candidateId);
    const selected=input.candidateId==='new';
    if(candidates.length&&!chosen&&!selected)throw Error('旧 API 方案已改变，请重新载入');
    const models=validate(input.models,data.connections);
    const previous=data.api?.models.chat;
    for(const p of PURPOSES){
      // Validate decryptability for enabled services before activating migration.
      const c=data.connections.find(c=>c.id===models[p].connectionId);if(models[p].enabled&&c)this.secret(c);
    }
    const chat=models.chat,connection=data.connections.find(c=>c.id===chat.connectionId);
    const target=require('../vision-config.cjs').identity({...chat,baseUrl:connection?.baseUrl||''},connection?this.secret(connection):'');
    const retain=previous?.visionVerified&&previous.visionTarget===target&&chat.vision==='supported';
    chat.visionVerified=!!retain;chat.visionTarget=target;
    const history=data.api?.migration||{selected:chosen?.id||'new',sources:candidates.map(c=>({id:c.id,sources:c.sources,models:c.models})),confirmedAt:new Date().toISOString()};
    data.version=2;data.api={models,...(data.api?.providers?{providers:data.api.providers}:{}),migration:history};this.writeCore(data,revision);return this.apiView();
  },
  resolveApiService(purpose,connectionId){
    const types={chat:['chat','responses','messages','interactions'],presentation:['chat','responses','messages','interactions','jev'],memory:['chat','responses','messages','interactions']};
    if(!Object.hasOwn(types,purpose))throw Error('该用途不支持检索文字模型');
    const c=this.core().data.connections.find(c=>c.id===connectionId);
    if(!c)throw Error('请先选择已保存的 API 服务；新服务须先在“API 服务”中保存');
    if(!types[purpose].includes(c.type))throw Error('连接协议与用途不兼容');
    return {baseUrl:c.baseUrl,provider:(['jev','responses','messages','interactions'].includes(c.type)?c.type:'chat'),key:this.secret(c)};
  },
  resolveApi(purpose,{data}=this.core()){
    if(!PURPOSES.includes(purpose))throw Error('API 用途无效');
    if(!data.api)throw Error('请先在“设置 → AI 聊天”保存全局 API 配置');
    const row=data.api.models[purpose],c=data.connections.find(c=>c.id===row.connectionId);
    if(purpose==='memory'&&row.mode==='inherit'){const chatRow=data.api.models.chat,chatConn=data.connections.find(x=>x.id===chatRow.connectionId);return {...row,connectionId:chatRow.connectionId,model:chatRow.model,enabled:!!(chatRow.enabled&&chatConn&&chatRow.model.trim()),baseUrl:chatConn?.baseUrl||'',provider:(['jev','responses','messages','interactions'].includes(chatConn?.type)?chatConn?.type:'chat'),key:chatConn?this.secret(chatConn):''};}
    const key=c?this.secret(c):'';
    const result={...row,baseUrl:c?.baseUrl||'',provider:(['jev','responses','messages','interactions'].includes(c?.type)?c?.type:'chat'),key,...(purpose==='presentation'?{inlinePresentation:(row.mode??(row.enabled?'custom':'inline'))==='inline'}:{})};
    if(purpose==='chat'&&row.visionVerified&&require('../vision-config.cjs').identity(result,key)!==row.visionTarget)Object.assign(result,{visionVerified:false,visionTarget:''});
    return result;
  },
  verifyApiVision(target,revision){
    const current=this.core();if(current.revision!==revision||require('../vision-config.cjs').identity(this.resolveApi('chat'),this.resolveApi('chat').key)!==target)throw Error('API 配置已改变，图片理解验证未保存');
    Object.assign(current.data.api.models.chat,{vision:'supported',visionVerified:true,visionTarget:target});this.writeCore(current.data,current.revision);return this.apiView();
  }
};}
module.exports={PURPOSES,defaults,validate,methods};
