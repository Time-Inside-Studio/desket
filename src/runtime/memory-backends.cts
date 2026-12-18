const {request}=require('./platform/request-budget.cjs');
type EmbeddingConfig = { baseUrl: string; protocol: string; key: string; model: string; dimensions: number };
type QdrantConfig = EmbeddingConfig & { collection: string };
type RequestOptions = { method?: string; body?: unknown; key?: string; signal?: AbortSignal; qdrant?: boolean; allow404?: boolean };
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function record(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}
function isNumberRows(value: unknown): value is number[][] {
  return Array.isArray(value) && value.every(row => Array.isArray(row) && row.every(component => typeof component === 'number'));
}
function base(value: string): string {const u=new URL(value);if(u.username||u.password||u.search||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))throw Error('记忆服务地址无效');return value.replace(/\/+$/,'');}
async function json(url: string,{method='POST',body,key,signal,qdrant=false,allow404=false}: RequestOptions = {}): Promise<unknown>{
  return request(async owned=>require('./model-usage.cjs').measure(url,{body,signal:owned,feature:'embedding'},async()=>{
    const combined=AbortSignal.any([AbortSignal.timeout(20000),...[owned,signal].filter(Boolean)]);
    const headers: Record<string,string>={'Content-Type':'application/json'};if(key){if(qdrant)headers['api-key']=key;else headers.Authorization='Bearer '+key;}
    let res;try{res=await fetch(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:combined,redirect:'error'});}catch{throw Error(combined.aborted?'记忆服务请求已取消或超时':'记忆服务暂时无法连接');}
    if(!res.ok){await res.body?.cancel();if(allow404&&res.status===404)return null;throw Object.assign(Error('记忆服务返回错误（'+res.status+'）'),{httpStatus:res.status});}
    const reader=res.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16*1024*1024)throw Error('记忆服务响应过大');chunks.push(value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}
    try{
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(!qdrant && data) data.usage={input_tokens:data.prompt_eval_count,...data.usage,output_tokens:0};
      return data;
    }catch{throw Error('记忆服务返回无效JSON');}
  }),{signal,role:qdrant?'memory-backend':'embedding',profile:'aux'});
}
async function embed(config: EmbeddingConfig,texts: string[],signal?: AbortSignal): Promise<number[][]>{
  if(!Array.isArray(texts)||!texts.length||texts.length>16||texts.some(t=>typeof t!=='string'||!t.trim()||t.length>4000))throw Error('向量输入无效');
  const root=base(config.baseUrl),ollama=config.protocol==='ollama';
  const data=await json(root+(ollama?'/api/embed':'/embeddings'),{key:config.key,signal,body:ollama?{model:config.model,input:texts,truncate:false}:{model:config.model,input:texts,encoding_format:'float'}});
  const payload=record(data),ollamaRows=payload?.embeddings,compatibleRows=payload?.data;
  const rows: unknown=ollama?ollamaRows:Array.isArray(compatibleRows)?compatibleRows.map(record).sort((a,b)=>Number(a?.index)-Number(b?.index)).map(row=>row?.embedding):null;
  if(!isNumberRows(rows)||rows.length!==texts.length||rows.some(row=>row.length!==config.dimensions||row.some(n=>!Number.isFinite(n))||!row.some(n=>n!==0)))throw Error('向量模型维度或数据无效，请检查配置');return rows;
}
class Qdrant{
  config: QdrantConfig;
  url: string;
  ready: boolean;
  constructor(config: QdrantConfig,modelId: string){this.config=config;this.url=base(config.baseUrl)+'/collections/'+config.collection+'_'+modelId.slice(0,16);this.ready=false;}
  call(suffix: string,options: RequestOptions = {}): Promise<unknown>{return json(this.url+suffix,{key:this.config.key,qdrant:true,...options});}
  async ensure(dimensions: number,signal?: AbortSignal): Promise<void>{if(this.ready)return;const row=await this.call('',{method:'GET',signal,allow404:true});const size=(value: unknown)=>{const result=record(value),resultData=record(result?.result),config=record(resultData?.config),params=record(config?.params),vectors=record(params?.vectors);return vectors?.size;};if(!row){try{await this.call('',{method:'PUT',body:{vectors:{size:dimensions,distance:'Cosine'}},signal});}catch(error){if(record(error)?.httpStatus!==409)throw error;const check=await this.call('',{method:'GET',signal});if(size(check)!==dimensions)throw Error('远端集合维度冲突');}}else if(size(row)!==dimensions)throw Error('远端集合维度冲突');this.ready=true;}
  async put(point: { id: string | number; vector: number[]; payload?: Record<string,unknown> },signal?: AbortSignal): Promise<void>{await this.call('/points?wait=true',{method:'PUT',body:{points:[{...point,vector:Array.from(point.vector)}]},signal});}
  async remove(id: string | number,signal?: AbortSignal): Promise<void>{await this.call('/points/delete?wait=true',{body:{points:[id]},signal});const row=await this.call('/points/'+id,{method:'GET',signal,allow404:true});if(row!==null)throw Error('远端删除尚未确认');}
  async search(vector: number[],{profileId,roleId,ids}: {profileId: string;roleId: string;ids: Array<string|number>},signal?: AbortSignal): Promise<unknown[]>{if(!ids.length)return [];const row=record(await this.call('/points/query',{body:{query:vector,limit:24,with_payload:true,filter:{must:[{key:'profileId',match:{value:profileId}},{key:'readers',match:{any:['*',roleId]}},{has_id:ids}]}},signal}));const result=record(row?.result);return Array.isArray(result?.points)?result.points:[];}
}
module.exports={embed,Qdrant,json};
