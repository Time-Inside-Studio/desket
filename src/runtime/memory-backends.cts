// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {request}=require('./platform/request-budget.cjs');
function base(value){const u=new URL(value);if(u.username||u.password||u.search||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))throw Error('记忆服务地址无效');return value.replace(/\/+$/,'');}
async function json(url,{method='POST',body,key,signal,qdrant=false,allow404=false}={}){
  return request(async owned=>{
    const combined=AbortSignal.any([AbortSignal.timeout(20000),...[owned,signal].filter(Boolean)]);
    const headers={'Content-Type':'application/json'};if(key){if(qdrant)headers['api-key']=key;else headers.Authorization='Bearer '+key;}
    let res;try{res=await fetch(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:combined,redirect:'error'});}catch{throw Error(combined.aborted?'记忆服务请求已取消或超时':'记忆服务暂时无法连接');}
    if(!res.ok){await res.body?.cancel();if(allow404&&res.status===404)return null;throw Object.assign(Error('记忆服务返回错误（'+res.status+'）'),{httpStatus:res.status});}
    const reader=res.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16*1024*1024)throw Error('记忆服务响应过大');chunks.push(value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}
    try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('记忆服务返回无效JSON');}
  },{signal,role:qdrant?'memory-backend':'embedding',profile:'aux'});
}
async function embed(config,texts,signal){
  if(!Array.isArray(texts)||!texts.length||texts.length>16||texts.some(t=>typeof t!=='string'||!t.trim()||t.length>4000))throw Error('向量输入无效');
  const root=base(config.baseUrl),ollama=config.protocol==='ollama';
  const data=await json(root+(ollama?'/api/embed':'/embeddings'),{key:config.key,signal,body:ollama?{model:config.model,input:texts,truncate:false}:{model:config.model,input:texts,encoding_format:'float'}});
  const rows=ollama?data.embeddings:Array.isArray(data.data)?[...data.data].sort((a,b)=>a.index-b.index).map(r=>r.embedding):null;
  if(!Array.isArray(rows)||rows.length!==texts.length||rows.some(row=>!Array.isArray(row)||row.length!==config.dimensions||row.some(n=>!Number.isFinite(n))||!row.some(n=>n!==0)))throw Error('向量模型维度或数据无效，请检查配置');return rows;
}
class Qdrant{
  constructor(config,modelId){this.config=config;this.url=base(config.baseUrl)+'/collections/'+config.collection+'_'+modelId.slice(0,16);this.ready=false;}
  call(suffix,options){return json(this.url+suffix,{key:this.config.key,qdrant:true,...options});}
  async ensure(dimensions,signal){if(this.ready)return;const row=await this.call('',{method:'GET',signal,allow404:true});if(!row){try{await this.call('',{method:'PUT',body:{vectors:{size:dimensions,distance:'Cosine'}},signal});}catch(error){if(error.httpStatus!==409)throw error;const check=await this.call('',{method:'GET',signal});if(check?.result?.config?.params?.vectors?.size!==dimensions)throw Error('远端集合维度冲突');}}else if(row?.result?.config?.params?.vectors?.size!==dimensions)throw Error('远端集合维度冲突');this.ready=true;}
  async put(point,signal){await this.call('/points?wait=true',{method:'PUT',body:{points:[{...point,vector:Array.from(point.vector)}]},signal});}
  async remove(id,signal){await this.call('/points/delete?wait=true',{body:{points:[id]},signal});const row=await this.call('/points/'+id,{method:'GET',signal,allow404:true});if(row!==null)throw Error('远端删除尚未确认');}
  async search(vector,{profileId,roleId,ids},signal){if(!ids.length)return [];const row=await this.call('/points/query',{body:{query:vector,limit:24,with_payload:true,filter:{must:[{key:'profileId',match:{value:profileId}},{key:'readers',match:{any:['*',roleId]}},{has_id:ids}]}},signal});return row?.result?.points||[];}
}
module.exports={embed,Qdrant,json};
