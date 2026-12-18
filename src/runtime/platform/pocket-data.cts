const crypto=require('node:crypto');
const {defaults,validate}=require('./global-api-settings.cjs');
const Worldbook=require('../worldbook.cjs');
const Profile=require('./pocket-profile.cjs');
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
    return {revision,value:{baseUrl:'',model:'',memoryModel:'',enabled:false},summary:'模型：当前未配置 → 手机模型配置；将创建独立 Chat Completions 服务，不含凭据'};
  }
  const {chat,memory}=data.api.models,connection=data.connections.find(row=>row.id===chat?.connectionId);
  if(!chat||!memory||chat.connectionId&&!connection)throw Error('当前 PC 全局模型设置不完整，无法安全映射');
  const mode=memory.mode??(memory.enabled?'custom':'disabled');
  if((connection&&connection.type!=='chat')||(mode==='custom'&&memory.connectionId!==chat.connectionId))throw Error('请在电脑上为聊天和记忆选择同一个 HTTPS Chat Completions 服务');
  if(chat.enabled&&(!connection||!chat.model))throw Error('当前 PC 聊天模型配置不完整，无法安全映射');
  const memoryModel=mode==='custom'?memory.model:mode==='inherit'&&chat.enabled?chat.model:'';
  const value=validateModel({baseUrl:connection?.baseUrl||'',model:chat.model,memoryModel,enabled:chat.enabled});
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
function validateModel(value){
  exact(value,['baseUrl','model','memoryModel','enabled'],'模型');
  text(value.baseUrl,'模型地址',500);text(value.model,'模型名称',500);text(value.memoryModel,'记忆模型名称',500);
  if(typeof value.enabled!=='boolean')throw Error('模型启用状态无效');
  if(value.memoryModel&&!value.baseUrl)throw Error('请为记忆模型设置接口地址');
  if(value.baseUrl){let url;try{url=new URL(value.baseUrl);}catch{throw Error('模型地址无效');}if(url.protocol!=='https:'||url.username||url.password||/[\s\\?#]/.test(value.baseUrl)||!value.baseUrl.startsWith('https://'))throw Error('模型地址须使用无凭据 HTTPS，且不含查询参数或片段');}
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
  if(target.kind==='model')summary=`全局模型：${modelLabel(before.value)} → ${modelLabel(next)}。保留其他用途配置。${before.value.baseUrl!==next.baseUrl?'新地址使用独立连接，密钥需单独填写。':'沿用本机连接凭据。'}`;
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
    let connection=data.connections.find(row=>row.type==='chat'&&row.baseUrl===next.baseUrl&&row.id===models.chat.connectionId);
    if(next.baseUrl&&!connection){
      connection={id:crypto.randomUUID(),name:'手机同步模型',type:'chat',baseUrl:next.baseUrl,self:'',eventPort:3001,keyRef:null,eventSecretRef:null};
      data.connections.push(connection);
    }
    models.chat={...models.chat,connectionId:connection?.id||null,model:next.model,enabled:next.enabled,vision:'unknown',visionVerified:false,visionTarget:''};
    const inherit=next.enabled&&next.memoryModel===next.model&&models.memory.mode!=='custom';
    const custom=!!next.memoryModel&&!inherit;
    models.memory={...models.memory,connectionId:custom?connection.id:null,model:custom?next.memoryModel:'',enabled:custom,mode:custom?'custom':inherit?'inherit':'disabled'};
    data.version=2;data.api={models:validate(models,data.connections),migration:data.api?.migration||{selected:'pocket-sync',sources:[],confirmedAt:new Date().toISOString()}};
    repo.writeCore(data,core.revision);
  }};
}
function prepareCredential(settings,input){
  const {data,revision}=settings.core();
  const connection=data.connections.find(row=>row.id===data.api?.models.chat.connectionId);
  const key=input.apiKey;
  if(!connection||connection.type!=='chat'||!input.baseUrl||modelSnapshot(settings).value.baseUrl!==input.baseUrl)
    throw Error('请先在两端配置相同的 HTTPS 聊天服务');
  if(typeof key!=='string'||!key.trim()||key.length>4000||/[\r\n\0]/.test(key))throw Error('密钥格式无效');
  return {summary:`替换聊天连接「${connection.name}」的模型密钥：${connection.baseUrl}`,apply(){
    if(!settings.safe.isEncryptionAvailable())throw Error('本机凭据保护服务不可用');
    settings.saveConnection({...connection,key:key.trim()},revision);
  }};
}
module.exports={readPocketData,preparePocketWrite,prepareCredential};
