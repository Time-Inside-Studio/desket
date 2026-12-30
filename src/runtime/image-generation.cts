const fs=require('node:fs'),path=require('node:path');
const Image=require('./image-api.cjs');
function png(bytes){
  if(bytes.length<33||bytes.length>16*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==1024||bytes.readUInt32BE(20)!==1024)throw new Error('服务未返回约定的1024×1024 PNG，未应用素材');
  return bytes;
}
function receiptFile(file,data){fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2));fs.renameSync(file+'.tmp',file);}
async function generate({config,key,prompt,file,receipt,signal,timeoutMs=180000}){
  const prepared=Image.prepare(config,config,key);if(!prepared.config.model)throw new Error('请先保存生图模型');
  if(typeof prompt!=='string'||!prompt.trim()||prompt.length>12000)throw new Error('生图提示词无效');
  if(fs.existsSync(file))throw new Error('输出图片已存在，拒绝覆盖或再次生成');
  fs.mkdirSync(path.dirname(receipt),{recursive:true});fs.mkdirSync(path.dirname(file),{recursive:true});
  const record:{version:number;state:string;started:string;model:string;baseUrl:string;n:number;size:string;quality:string;status?:number;finished?:string;bytes?:number}={version:1,state:'submitting',started:new Date().toISOString(),model:prepared.config.model,baseUrl:prepared.config.baseUrl,n:1,size:'1024x1024',quality:'medium'};
  // The exclusive receipt prevents a restart, timeout or ambiguous response from billing twice.
  try{fs.writeFileSync(receipt,JSON.stringify(record,null,2),{flag:'wx'});}catch(e){if(e.code==='EEXIST')throw new Error('此任务已有请求记录，禁止自动重发；请先核对服务侧记录');throw e;}
  const timeout=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,timeout]):timeout;let response;
  const finish=require('./model-usage.cjs').begin(record.baseUrl,{body:{model:record.model,prompt},feature:'image',signal});
  try{
    response=await require('./system-proxy.cjs').networkFetch(prepared.config.baseUrl+'/images/generations',{method:'POST',headers:{'Content-Type':'application/json',...(prepared.key?{Authorization:'Bearer '+prepared.key}:{})},redirect:'error',signal:combined,body:JSON.stringify({model:prepared.config.model,prompt,n:1,size:'1024x1024',quality:'medium'})});
    if(!response.ok){await response.body?.cancel();record.status=response.status;throw new Error('生图接口返回 '+response.status+'，已停止，不会自动重试');}
    const reader=response.body?.getReader();if(!reader)throw new Error('生图接口返回空响应');let size=0;const chunks=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32*1024*1024)throw new Error('生图响应超过32 MB，已停止读取');chunks.push(value);}}catch(e){await reader.cancel().catch(()=>{});throw e;}
    let data;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('生图接口未返回有效 JSON');}
    finish(data);
    if(!Array.isArray(data?.data)||data.data.length!==1||typeof data.data[0]?.b64_json!=='string')throw new Error('服务未返回单张 base64 图片；未追随外部图片地址，也不会重发');
    const encoded=data.data[0].b64_json;if(encoded.length>24*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw new Error('图片编码无效或过大');
    const bytes=png(Buffer.from(encoded,'base64'));fs.writeFileSync(file,bytes,{flag:'wx'});
    record.state='saved';record.finished=new Date().toISOString();record.bytes=bytes.length;receiptFile(receipt,record);return {file,bytes:bytes.length,model:record.model};
  }catch(error){
    finish(null,error);
    record.state=response&&record.status?'rejected':'uncertain';record.finished=new Date().toISOString();
    try{receiptFile(receipt,record);}catch{}
    if(combined.aborted)throw new Error('生图已取消或超时，服务端可能仍在处理；禁止自动重试，请先核对服务记录');
    if(error instanceof TypeError)throw new Error('生图连接失败或重定向被拒绝；送达状态不明，不会自动重试');
    throw error;
  }
}
module.exports={generate,png};
