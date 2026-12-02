// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path'),crypto=require('node:crypto');
const FILE='model-routing-v1.json';
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function defaults(){return {version:1,chat:{streaming:true,failover:false,allowUncertain:false,fallbackConnectionId:null,fallbackModel:'',fallbackMaxOutputTokens:20000,fallbackVision:false,fallbackVisionTarget:'',fallbackStreaming:true},embedding:{enabled:false,connectionId:null,protocol:'compatible',model:'',revision:'',dimensions:1024},backend:{enabled:false,connectionId:null,collection:'pet_memories'}};}
function validate(input,connections){
  const d=defaults();if(!input||input.version!==1)throw Error('模型扩展配置版本无效');
  for(const section of ['chat','embedding','backend']){if(!input[section]||typeof input[section]!=='object'||Array.isArray(input[section]))throw Error('模型扩展配置无效');for(const key of Object.keys(d[section]))if(Object.hasOwn(input[section],key))d[section][key]=input[section][key];}
  for(const [section,keys] of [['chat',['streaming','failover','allowUncertain','fallbackVision','fallbackStreaming']],['embedding',['enabled']],['backend',['enabled']]])for(const k of keys)if(typeof d[section][k]!=='boolean')throw Error('模型扩展开关无效');
  for(const [s,k]of [['chat','fallbackConnectionId'],['embedding','connectionId'],['backend','connectionId']])if(d[s][k]!==null&&!connections.some(c=>c.id===d[s][k]&&(c.type==='chat'||s==='chat'&&c.type==='responses')))throw Error('模型扩展需要已保存的兼容API连接');
  for(const [s,k]of [['chat','fallbackModel'],['embedding','model'],['embedding','revision']])if(typeof d[s][k]!=='string'||d[s][k].length>500||/[\r\n\0]/.test(d[s][k]))throw Error('模型标识无效');
  if(!Number.isSafeInteger(d.chat.fallbackMaxOutputTokens)||d.chat.fallbackMaxOutputTokens<1)throw Error('备用输出额度无效');
  if(d.chat.failover&&(!d.chat.fallbackConnectionId||!d.chat.fallbackModel.trim()))throw Error('启用切换前请选择备用连接及模型');
  if(typeof d.chat.fallbackVisionTarget!=='string'||d.chat.fallbackVisionTarget&&!/^[a-f0-9]{64}$/.test(d.chat.fallbackVisionTarget))throw Error('备用图片能力标识无效');
  if(!['compatible','ollama'].includes(d.embedding.protocol)||!Number.isInteger(d.embedding.dimensions)||d.embedding.dimensions<1||d.embedding.dimensions>8192)throw Error('向量模型参数无效');
  if(d.embedding.enabled&&(!d.embedding.connectionId||!d.embedding.model.trim()||!d.embedding.revision.trim()))throw Error('启用向量前请选择连接、模型及权重版本');
  if(typeof d.backend.collection!=='string'||!/^pet_[a-zA-Z0-9_-]{1,60}$/.test(d.backend.collection))throw Error('外部集合名称须以pet_开头');
  if(d.backend.enabled&&(!d.backend.connectionId||!d.embedding.enabled))throw Error('启用外部记忆前请配置连接和向量模型');
  return d;
}
function methods(){return {
  extensions(){const file=path.join(this.root,FILE),bytes=require('./settings-repository.cjs').readSafe(this.root,file)||'';if(Buffer.byteLength(bytes)>65536)throw Error('模型扩展配置过大');const data=bytes?JSON.parse(bytes):defaults();const checked=validate(data,this.core().data.connections);if(checked.chat.fallbackVisionTarget!==this.fallbackVisionIdentity(checked.chat))checked.chat.fallbackVision=false;return {data:checked,revision:hash(bytes)};},
  fallbackVisionIdentity(chat){const c=this.core().data.connections.find(c=>c.id===chat.fallbackConnectionId);return c?hash(JSON.stringify([c.id,c.baseUrl,c.keyRef,chat.fallbackModel])):'';},
  saveExtensions(input){const current=this.extensions();if(input.revision!==current.revision)throw Error('模型扩展已改变，请重新载入');const data=validate(input.data,this.core().data.connections),target=this.fallbackVisionIdentity(data.chat);if(current.data.chat.fallbackVision&&current.data.chat.fallbackVisionTarget!==target)data.chat.fallbackVision=false;data.chat.fallbackVisionTarget=data.chat.fallbackVision?target:'';require('./settings-repository.cjs').atomic(this.root,path.join(this.root,FILE),data,current.revision);return this.platform();},
  extensionReferences(id){const d=this.extensions().data;return [...[['chat',d.chat.fallbackConnectionId],['embedding',d.embedding.connectionId],['memory-backend',d.backend.connectionId]].filter(([,v])=>v===id).map(([purpose])=>({characterId:'platform',name:'扩展 '+purpose})),...this.memoryEngine().remoteReferences(id)];},
  memoryEngine(){return this._memoryEngine??=new (require('../memory-engine.cjs').MemoryEngine)(this);},
  resolvedExtensions(){const {data,revision}=this.extensions(),connections=this.core().data.connections;const resolve=id=>{const c=connections.find(c=>c.id===id);return c?{connectionId:c.id,baseUrl:c.baseUrl,provider:c.type==='responses'?'responses':'chat',key:this.secret(c)}:null;};return {revision,chat:{...data.chat,fallbackVision:data.chat.fallbackVision&&data.chat.fallbackVisionTarget===this.fallbackVisionIdentity(data.chat),fallback:resolve(data.chat.fallbackConnectionId)},embedding:{...data.embedding,...resolve(data.embedding.connectionId)},backend:{...data.backend,...resolve(data.backend.connectionId)}};}
};}
module.exports={FILE,defaults,validate,methods};
