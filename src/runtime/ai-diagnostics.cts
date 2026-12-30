const {endpoint}=require('./ai.cjs');
const ModelLog=require('./model-log.cjs');
const Content=require('./model-content.cjs');
const crypto=require('node:crypto'),zlib=require('node:zlib');
// Some compatible services count internal reasoning against max_tokens. Tiny
// visible answers still need room for reasoning before visible text is returned.
const PROBE_MAX_TOKENS=2048,PROBE_TIMEOUT_MS=60000;

function prepare(input,saved:{baseUrl?:string;model?:string}={},savedKey=''){
  if(!input||typeof input!=='object')throw new Error('接口设置无效。');
  const baseUrl=String(input.baseUrl??saved.baseUrl??'').trim(),model=String(input.model??saved.model??'').trim();
  if(baseUrl.length>500||model.length>500)throw new Error('接口地址或模型名称过长。');
  endpoint(baseUrl);
  const typed=typeof input.apiKey==='string'?input.apiKey.trim():'';
  if(typed.length>4000||/[\r\n]/.test(typed))throw new Error('密钥格式无效。');
  if(!typed&&savedKey){
    let sameOrigin=false;
    try{sameOrigin=new URL(baseUrl).origin===new URL(saved.baseUrl).origin;}catch{}
    if(!sameOrigin)throw new Error('接口域名已更换，请重新输入该接口的密钥，避免将已保存密钥发送给其他服务。');
  }
  return {baseUrl,model,key:typed||savedKey};
}
function baseOf(input){
  const url=new URL(endpoint(input));
  url.pathname=url.pathname.replace(/\/chat\/completions$/,'').replace(/\/responses$/,'').replace(/\/models$/,'').replace(/\/+$/,'');
  return url.href.replace(/\/$/,'');
}
function recordProbe(trace, data, options) {
  trace.note({response:Content.diagnostic(Content.inspect(data)), usage:data?.usage});
  trace.response(ModelLog.visible(data));
  if (options.checkText) Content.text(data,'接口诊断');
}
async function request(url,options){
  return (options.logger??ModelLog).track('probe',{model:options.body?.model,service:ModelLog.service(url)},[options.key],async trace=>{
    if(options.body)trace.request(options.body);
    const data=await requestData(url,{...options,trace});
    if(options.body)recordProbe(trace,data,options);
    else trace.response({models:(data?.data ?? data?.models)?.length ?? 0});
    return data;
  });
}
function requestData(url,options){return require('./platform/request-budget.cjs').request(signal=>
  require('./model-usage.cjs').measure(url,{...options,signal,feature:'probe'},()=>requestDataNow(url,{...options,signal})),options);}
async function requestDataNow(url,{key,provider,body,signal,timeoutMs=20000,trace}){
  const timeout=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  const headers:Record<string,string>={Accept:'application/json'};
  Object.assign(headers,require('./model-transport.cjs').modelHeaders(provider,key,!!body));
  if(body)headers['Content-Type']='application/json';
  try{
    const response=await require('./model-http.cjs').fetchModel(url,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{}),signal:combined,redirect:'error'},trace,provider,key);
    trace?.note({httpStatus:response.status});
    if(!response.ok){
      await response.body?.cancel();
      const message=response.status===401||response.status===403?'接口未授权，请检查密钥及模型权限。':response.status===429?'请求过于频繁或额度不足，请稍后再试。':response.status===404||response.status===405?'接口未提供此路径，请检查基础地址和兼容性。':`接口返回错误（${response.status}），请检查地址及模型。`;
      throw Object.assign(new Error(response.errorHint || message),{status:response.status,code:'http-'+response.status});
    }
    const reader=response.body?.getReader();if(!reader)throw new Error('接口返回了空响应。');
    const chunks=[];let size=0;
    try{
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1048576)throw new Error('接口响应过大，已停止读取。');chunks.push(value);}
    }catch(error){await reader.cancel().catch(()=>{});throw error;}
    let data;
    try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('接口未返回有效的 JSON 数据。');}
    return data;
  }catch(error){
    if(signal?.aborted)throw new Error('已取消接口检查。');
    if(timeout.aborted)throw new Error('接口检查超时，请检查网络或稍后重试。');
    // Never expose provider payloads, request headers or fetch diagnostics to the renderer.
    if(error instanceof TypeError)throw new Error('连接失败，请检查接口地址、网络或 HTTPS 证书。');
    throw error;
  }
}
async function withBase(options,suffix,body?:unknown){
  const base=baseOf(options.baseUrl);
  try{return {data:await request(base+suffix,{...options,body}),baseUrl:base};}
  catch(error){
    // Only a bare service URL gets the common /v1 fallback; never retry auth or billing errors.
    if(![404,405].includes(error.status)||new URL(base).pathname!=='/')throw error;
    return {data:await request(base+'/v1'+suffix,{...options,body}),baseUrl:base+'/v1'};
  }
}
async function listModels(options){
  let result;
  try{result=await withBase(options,'/models');}
  catch(error){if([404,405].includes(error.status))throw new Error('该服务未提供兼容的模型列表，请手动填写模型名称，再测试接口。');throw error;}
  if(options.provider==='interactions' && Array.isArray(result.data?.models))result.data.data=result.data.models.map(item=>({id:item.name?.replace(/^models\//,'')}));
  if(!Array.isArray(result.data?.data))throw new Error('模型列表格式不兼容，请手动填写模型名称，再测试接口。');
  const models=[...new Set(result.data.data.map(item=>item?.id).filter(id=>typeof id==='string'&&id.trim()&&id.length<=500&&!/[\x00-\x1f\x7f]/.test(id)).map(id=>id.trim()))].sort().slice(0,2000);
  if(!models.length)throw new Error('未检索到可用模型，请检查密钥权限，或手动填写模型名称。');
  return {models,baseUrl:result.baseUrl};
}
async function withResponsesBase(options,chatBody){
  const transport=require('./model-transport.cjs'),base=baseOf(options.baseUrl);
  if(options.reasoningEffort)chatBody={...chatBody,reasoningEffort:options.reasoningEffort};
  const req=target=>(options.logger??ModelLog).track('probe',{model:chatBody.model,service:ModelLog.service(target)},[options.key],async trace=>{
    trace.request(chatBody);
    const data=await transport.streamChatRequest(target,{...options,stream:false,body:chatBody,trace});
    recordProbe(trace,data,options);
    return data;
  });
  try{return {data:await req(base),baseUrl:base};}catch(error){if(![404,405].includes(error.httpStatus??error.status)||new URL(base).pathname!=='/')throw error;return {data:await req(base+'/v1'),baseUrl:base+'/v1'};}
}
async function testConnection(options){
  const model=options.model?.trim();if(!model)throw new Error('请先选择或填写模型名称。');
  const start=Date.now();
  const max_tokens=require('./generation-limits.cjs').outputLimit(options.maxOutputTokens??PROBE_MAX_TOKENS),chatBody={model,max_tokens,stream:false,messages:[{role:'user',content:'Reply with OK.'}]};
  const probe={...options,checkText:true,timeoutMs:options.timeoutMs??PROBE_TIMEOUT_MS};
  const {baseUrl}=['responses','messages','interactions'].includes(options.provider)
    ?await withResponsesBase(probe,chatBody):await withBase(probe,'/chat/completions',chatBody);
  return {model,baseUrl,latencyMs:Date.now()-start};
}
function visionChallenge(){
  const colors:Array<[string,number[]]>=[['红色',[255,0,0]],['蓝色',[0,0,255]],['黄色',[255,255,0]],['绿色',[0,180,0]]];
  const first=crypto.randomInt(4),second=(first+1+crypto.randomInt(3))%4;
  function chunk(type,data){const head=Buffer.from(type),bytes=Buffer.concat([head,data]);let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}const out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);bytes.copy(out,4);out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);return out;}
  const header=Buffer.alloc(13);header.writeUInt32BE(64);header.writeUInt32BE(32,4);header[8]=8;header[9]=2;
  const pixels=Buffer.alloc((64*3+1)*32);for(let y=0;y<32;y++)for(let x=0;x<64;x++)for(let c=0;c<3;c++)pixels[y*193+1+x*3+c]=colors[x<32?first:second][1][c];
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
  return {url:'data:image/png;base64,'+png.toString('base64'),answer:colors[first][0]+'，'+colors[second][0]};
}
async function testVision(options){
  const model=options.model?.trim();if(!model)throw Error('请先选择或填写模型名称。');
  const start=Date.now(),challenge=visionChallenge();
  const max_tokens=require('./generation-limits.cjs').outputLimit(options.maxOutputTokens??PROBE_MAX_TOKENS),chatBody={model,max_tokens,temperature:0,stream:false,messages:[{role:'user',content:[{type:'text',text:'看图，只输出从左到右两个色块的颜色，用中文逗号隔开。颜色使用红色、蓝色、黄色或绿色。不要解释。'},{type:'image_url',image_url:{url:challenge.url}}]}]};
  const {data,baseUrl}=['responses','messages','interactions'].includes(options.provider)?await withResponsesBase({...options,timeoutMs:options.timeoutMs??PROBE_TIMEOUT_MS},chatBody):await withBase({...options,timeoutMs:options.timeoutMs??PROBE_TIMEOUT_MS},'/chat/completions',chatBody);
  const content=Content.text(data,'图片理解诊断');
  if(typeof content!=='string'||content.replace(/[\s,，。.!！]/g,'')!==challenge.answer.replace('，',''))throw Error('图片理解样例未通过，能力仍未确认；这不等于模型明确不支持图片。请检查接口兼容性。');
  return {model,baseUrl,latencyMs:Date.now()-start,vision:'supported'};
}
module.exports={prepare,baseOf,listModels,testConnection,testVision,visionChallenge};
