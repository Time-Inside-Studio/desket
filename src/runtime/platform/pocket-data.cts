const crypto=require('node:crypto');
const {defaults,validate}=require('./global-api-settings.cjs');
const Worldbook=require('../worldbook.cjs');
const Profile=require('./pocket-profile.cjs');
const {serviceURL}=require('../model-url.cjs');
const modelTypes=['chat','responses','messages','interactions'];
const clone=value=>structuredClone(value);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,keys,label)=>{
  if(!object(value)||Object.keys(value).length!==keys.length||!keys.every(key=>Object.hasOwn(value,key)))throw Error(label+'字段无效');
};
const text=(value,label,max=600)=>{
  if(typeof value!=='string'||value.length>max||value.includes('\0'))throw Error(label+'无效或过长');
  return value;
};
function resolveScope(repo,scope){
  if(!object(scope)||!['model','preferences','worldbook',...Profile.kinds].includes(scope.kind))throw Error('同步范围无效');
  if(scope.kind==='model')return {kind:'model'};
  if(typeof scope.characterId!=='string'||!scope.characterId||typeof scope.version!=='string'||!scope.version)throw Error('角色身份或版本无效');
  const item=repo.library?.view?.().items?.find(row=>row.characterId===scope.characterId&&row.version===scope.version);
  if(!item)throw Error('请在电脑上安装与手机相同版本的角色包');
  return {kind:scope.kind,characterId:scope.characterId,version:scope.version};
}
function modelSnapshot(repo){
  const {data,revision}=repo.core();
  if(!data.api){
    const candidates=repo.apiCandidates?.()||[];
    if(candidates.length)throw Error('当前 PC 使用旧式角色 API 配置，无法安全映射；请先在桌面完成 API 配置确认');
    if(!data.connections.some(c=>modelTypes.includes(c.type)&&c.baseUrl))return {revision,value:{baseUrl:'',model:'',memoryModel:'',enabled:false},summary:'模型：当前未配置 → 手机模型配置；将创建独立聊天服务'};
  }
  const {chat,memory}=data.api?.models||defaults(),connection=data.connections.find(row=>row.id===chat?.connectionId);
  if(!chat||!memory||chat.connectionId&&!connection)throw Error('当前 PC 全局模型设置不完整，无法安全映射');
  const mode=memory.mode??(memory.enabled?'custom':'disabled');
  if((connection&&!modelTypes.includes(connection.type))||(mode==='custom'&&memory.connectionId!==chat.connectionId))throw Error('请在电脑上为聊天和记忆选择同一个模型服务');
  if(chat.enabled&&(!connection||!chat.model))throw Error('当前 PC 聊天模型配置不完整，无法安全映射');
  const memoryModel=mode==='custom'?memory.model:mode==='inherit'&&chat.enabled?chat.model:'';
  const baseValue={baseUrl:connection?.baseUrl||'',model:chat.model,memoryModel,enabled:chat.enabled};
  // Provider ids travel between devices. Snapshots omit local connection ids and credentials.
  const refs=data.api?.providers||[];
  const order=new Map<string,number>();
  for(const row of refs)order.set(row.connectionId,order.size);
  const services=data.connections.filter(c=>modelTypes.includes(c.type)&&c.baseUrl);
  services.sort((a,b)=>(order.get(a.id)??refs.length)-(order.get(b.id)??refs.length));
  const rows=services.map(c=>{
    const ref=refs[order.get(c.id)??-1];
    const selected=c.id===chat.connectionId;
    return {...(c.type==='chat'?{}:{protocol:c.type}),id:ref?.id||c.id,name:c.name||'模型服务',baseUrl:c.baseUrl,
      model:selected?chat.model:ref?.model||'',memoryModel:selected?memoryModel:ref?.memoryModel||'',
      enabled:selected?chat.enabled:ref?.enabled===true};
  });
  const active=refs.find(row=>row.connectionId===chat.connectionId)?.id||chat.connectionId||rows[0]?.id;
  if(!connection&&rows.length){
    // An unbound desktop service may be shared, but must not enable chat implicitly.
    Object.assign(rows[0],{enabled:false});
    const {baseUrl,model,memoryModel}=rows[0];
    Object.assign(baseValue,{baseUrl,model,memoryModel,enabled:false});
  }
  // Preserve the old four-field round trip for an unlabelled legacy import.
  const legacy=!rows[0]?.protocol&&rows.length===1&&refs.length===1&&refs[0].id==='';
  const value=validateModel(active&&rows.length&&!legacy?{...baseValue,activeProviderId:active,providers:rows}:baseValue);
  return {revision,value,summary:modelLabel(value)};
}
function modelLabel(value){return `${value.baseUrl||'未配置'} · 聊天 ${value.model||'未设置'}（${value.enabled?'开启':'关闭'}） · 记忆 ${value.memoryModel||'关闭'}`;}
function readSnapshot(repo,scope){
  const target=resolveScope(repo,scope);
  if(target.kind==='model')return modelSnapshot(repo);
  if(Profile.kinds.includes(target.kind))return Profile.snapshot(repo,target);
  if(target.kind==='preferences'){
    const role=repo.role(target.characterId,target.version,'persona');
    const value=Object.fromEntries(['address','relationship','catchphrase','notes'].map(key=>[key,role.meta.character[key]||'']));
    return {revision:role.revision,value,summary:`角色 ${target.characterId}（${target.version}）称呼「${value.address}」、关系「${value.relationship}」`};
  }
  const ctx=repo.context(target.characterId,target.version);
  let book;
  try{book=repo.roleWorldbook(ctx).read();}finally{ctx.dispose();}
  return {revision:book.revision,value:clone(book.book),summary:`角色 ${target.characterId}（${target.version}）世界书：${book.book.entries.length} 条、额度 ${book.book.budget} → 手机整本替换`};
}
function readPocketData(settings,scope){
  const snapshot=readSnapshot(settings,scope);
  return {revision:String(snapshot.revision),value:clone(snapshot.value),summary:snapshot.summary};
}
function validateModelAddress(baseUrl){
  if(!/^https?:\/\//i.test(baseUrl)||/[\s\\?#]/.test(baseUrl))throw Error('模型地址无效');
  serviceURL(baseUrl);
}
function validateModel(value){
  const multi=Array.isArray(value.providers);
  if(multi){
    exact(value,['baseUrl','model','memoryModel','enabled','activeProviderId','providers'],'模型');
    if(typeof value.activeProviderId!=='string'||!value.activeProviderId)throw Error('当前模型服务无效');
    if(!value.providers.length)throw Error('模型服务列表为空');
    if(!value.providers.some(provider=>provider?.id===value.activeProviderId))throw Error('当前模型服务不存在');
    const ids=new Set<string>();
    for(const provider of value.providers){
      if(provider.protocol!==undefined&&!modelTypes.includes(provider.protocol))throw Error('模型接口类型无效');
      exact(provider,[...(provider.protocol!==undefined?['protocol']:[]),'id','name','baseUrl','model','memoryModel','enabled'],'模型服务');
      text(provider.id,'模型服务标识',200);text(provider.name,'模型服务名称',80);text(provider.baseUrl,'模型地址',500);
      if(!provider.id.trim()||ids.has(provider.id))throw Error('模型服务标识无效');
      ids.add(provider.id);
      text(provider.model,'模型名称',500);text(provider.memoryModel,'记忆模型名称',500);
      if(typeof provider.enabled!=='boolean')throw Error('模型服务启用状态无效');
      if(!provider.baseUrl||provider.enabled&&!provider.model.trim())throw Error('请填写服务地址和聊天模型');
      validateModelAddress(provider.baseUrl);
    }
    const selected=value.providers.find(row=>row.id===value.activeProviderId);
    if(['baseUrl','model','memoryModel','enabled'].some(key=>value[key]!==selected[key]))throw Error('当前模型服务配置不一致');
  } else exact(value,['baseUrl','model','memoryModel','enabled'],'模型');
  text(value.baseUrl,'模型地址',500);text(value.model,'模型名称',500);text(value.memoryModel,'记忆模型名称',500);
  if(typeof value.enabled!=='boolean')throw Error('模型启用状态无效');
  if(value.memoryModel&&!value.baseUrl)throw Error('请为记忆模型设置接口地址');
  if(value.baseUrl)validateModelAddress(value.baseUrl);
  if(value.enabled&&(!value.baseUrl||!value.model.trim()))throw Error('启用模型前须填写地址与模型名称');
  return clone(value);
}
function validatePreferences(value){
  exact(value,['address','relationship','catchphrase','notes'],'偏好');
  return Object.fromEntries(['address','relationship','catchphrase','notes'].map(key=>[key,text(value[key],key)]));
}
function validateWorldbook(target,value){
  if(!object(value))throw Error('世界书格式无效');
  const book=Worldbook.validate(value,target.characterId);
  if(book.entries.some(entry=>entry.id==='__desket_worldbook_meta__'))throw Error('世界书条目标识与平台元数据冲突');
  return book;
}
function modelConnection(data,baseUrl,id){
  if(!baseUrl)return null;
  const refs=data.api?.providers||[];
  const ref=id&&refs.find(row=>row.id===id);
  const localId=id&&(ref?.connectionId||id);
  if(id&&!ref&&refs.some(row=>row.connectionId===id&&row.id))throw Error('模型服务标识冲突，请核对配置');
  const byId=localId&&data.connections.find(row=>row.id===localId&&modelTypes.includes(row.type));
  if(byId&&byId.baseUrl!==baseUrl&&(byId.keyRef||byId.eventSecretRef))throw Error('服务地址已变更，请先核对本机访问密钥');
  if(byId)return byId;
  // An explicit portable id must never adopt another account's secret, even on the same host.
  if(id)return null;
  const matches=data.connections.filter(row=>modelTypes.includes(row.type)&&row.baseUrl===baseUrl);
  const selected=matches.find(row=>row.id===data.api?.models.chat.connectionId);
  if(selected)return selected;
  if(matches.length>1)throw Error('电脑上有多个相同地址的聊天服务，请先在模型设置中选择要同步的服务');
  return matches[0]||null;
}
function preparePocketWrite(settings,scope,value,revision){
  const repo=settings,target=resolveScope(repo,scope);
  if(typeof revision!=='string'||!revision)throw Error('同步版本无效');
  const before=readSnapshot(repo,target);
  if(before.revision!==revision)throw Error('桌面数据已改变，请重新载入后再同步');
  if(Profile.kinds.includes(target.kind))return Profile.prepare(repo,target,value,revision);
  const next=target.kind==='model'?validateModel(value):target.kind==='preferences'?validatePreferences(value):validateWorldbook(target,value);
  let summary=before.summary;
  if(target.kind==='preferences')summary=`角色 ${target.characterId}（${target.version}）相处偏好\n`+
    Object.entries({address:'称呼',relationship:'关系',catchphrase:'口头禅',notes:'备注'}).map(([key,label])=>`${label}：${before.value[key]||'未设置'} → ${next[key]||'未设置'}`).join('\n');
  if(target.kind==='worldbook')summary=`角色 ${target.characterId}（${target.version}）世界书：${before.value.entries.length} 条 → ${next.entries.length} 条；替换整本个人世界书`;
  if(target.kind==='model'){
    if(!next.baseUrl&&before.value.baseUrl)throw Error('对方未配置模型服务，已保留本机设置');
    const active=next.providers?.find(row=>row.id===next.activeProviderId)||next;
    modelConnection(repo.core().data,active.baseUrl,active.id);
    summary=`全局模型：${modelLabel(before.value)} → ${modelLabel(next)}，保留其他用途配置`;
  }
  return {summary,apply(){
    const current=readSnapshot(repo,target);
    if(current.revision!==revision)throw Error('桌面数据已改变，请重新载入后再同步');
    if(target.kind==='preferences'){
      const role=repo.role(target.characterId,target.version,'persona');
      repo.saveRole({characterId:target.characterId,profileId:role.profileId,version:target.version,revision,platformRevision:role.platformRevision,changes:{character:{character:next}}});
      return;
    }
    if(target.kind==='worldbook'){
      const ctx=repo.context(target.characterId,target.version);
      try{repo.roleWorldbook(ctx).save(next,revision);}finally{ctx.dispose();}
      return;
    }
    const core=repo.core();if(core.revision!==revision)throw Error('桌面数据已改变，请重新载入后再同步');
    const data=core.data,models=data.api?clone(data.api.models):defaults();
    const previousProtocol=data.connections.find(row=>row.id===models.chat.connectionId)?.type;
    const incomingProviders=next.providers||[{id:'',name:'手机同步模型',baseUrl:next.baseUrl,model:next.model,memoryModel:next.memoryModel,enabled:next.enabled}];
    const providerRefs=[];
    const used=new Set<string>();
    for(const provider of incomingProviders){
      let connection=modelConnection(data,provider.baseUrl,provider.id);
      if(connection&&used.has(connection.id))connection=null;
      if(provider.baseUrl&&!connection){
        connection={id:crypto.randomUUID(),name:provider.name||'手机同步模型',type:provider.protocol||'chat',baseUrl:provider.baseUrl,self:'',eventPort:3001,keyRef:null,eventSecretRef:null};
        data.connections.push(connection);
      }
      if(connection){
        used.add(connection.id);
        if(provider.id){
          connection.type=provider.protocol||'chat';
          connection.name=provider.name||'模型服务';
          connection.baseUrl=provider.baseUrl;
        }
      }
      providerRefs.push({...provider,connectionId:connection?.id||null});
    }
    if(!next.providers&&data.api?.providers?.length){
      const ref=data.api.providers.find(row=>row.connectionId===providerRefs[0].connectionId);
      if(ref)Object.assign(providerRefs[0],{id:ref.id,name:ref.name});
      providerRefs.push(...data.api.providers.filter(row=>row!==ref));
    }
    const active=providerRefs.find(row=>row.id===next.activeProviderId)||providerRefs.find(row=>row.connectionId)||providerRefs[0];
    const connection=active?.connectionId?data.connections.find(row=>row.id===active.connectionId):null;
    if(models.chat.connectionId!==connection?.id||previousProtocol!==connection?.type||models.chat.model!==active?.model)delete models.chat.reasoningEffort;
    models.chat={...models.chat,connectionId:connection?.id||null,model:active?.model||'',enabled:active?.enabled===true,vision:'unknown',visionVerified:false,visionTarget:''};
    const inherit=!!active?.enabled&&active.memoryModel===active.model&&models.memory.mode!=='custom';
    const custom=!!active?.memoryModel&&!inherit;
    models.memory={...models.memory,connectionId:custom?connection?.id||null:null,model:custom?active.memoryModel:'',enabled:custom,mode:custom?'custom':inherit?'inherit':'disabled'};
    if(next.providers){
      // Remove only obsolete synchronized services. Never delete a credential or another use.
      const oldIds=new Set((data.api?.providers||[]).map(row=>row.connectionId));
      data.connections=data.connections.filter(c=>{
        if(!oldIds.has(c.id)||used.has(c.id)||!modelTypes.includes(c.type))return true;
        if(c.keyRef||c.eventSecretRef||Object.values(models).some((m:any)=>m.connectionId===c.id)||
          repo.references(c.id).some(ref=>ref.characterId!=='platform'))throw Error('服务仍在使用或保存了密钥，请先在本机核对');
        return false;
      });
    }
    data.version=2;data.api={models:validate(models,data.connections),providers:providerRefs,migration:data.api?.migration||{selected:'pocket-sync',sources:[],confirmedAt:new Date().toISOString()}};
    repo.writeCore(data,core.revision);
  }};
}
function prepareCredential(settings,input){
  const {data,revision}=settings.core();
  const connection=data.connections.find(row=>row.id===data.api?.models.chat.connectionId);
  const key=input.apiKey;
  if(!connection||!modelTypes.includes(connection.type)||!input.baseUrl||modelSnapshot(settings).value.baseUrl!==input.baseUrl)
    throw Error('请先在两端配置相同的聊天服务');
  if(typeof key!=='string'||!key.trim()||key.length>4000||/[\r\n\0]/.test(key))throw Error('密钥格式无效');
  return {summary:`替换聊天连接「${connection.name}」的模型密钥：${connection.baseUrl}`,apply(){
    if(!settings.safe.isEncryptionAvailable())throw Error('本机凭据保护服务不可用');
    settings.saveConnection({...connection,key:key.trim()},revision);
  }};
}
module.exports={readPocketData,preparePocketWrite,prepareCredential};
