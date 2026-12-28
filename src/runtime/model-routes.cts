// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const AI=require('./ai.cjs'),Expression=require('./expression.js');
const Probe=require('./ai-diagnostics.cjs');
const LegacyMood=require('./mood-plan.cjs');
const ModelLog=require('./model-log.cjs');
const Limits=require('./generation-limits.cjs');
const Content=require('./model-content.cjs');
const CoreRoutes=require('./core-model-routes.cjs');
const {serviceURL}=require('./model-url.cjs');
function endpoint(config){if(config.provider!=='jev')return AI.endpoint(config.baseUrl,config.provider);const url=serviceURL(config.baseUrl);let pathname=url.pathname.replace(/\/+$/,'');if(!pathname.endsWith('/systemone'))pathname+=(pathname.endsWith('/v1')?'':'/v1')+'/systemone';url.pathname=pathname;return url.href;}
function prepare(input,saved={},key=''){
  return CoreRoutes.prepareRoute(input,saved,key,{origin:base=>serviceURL(base).origin,endpoint});
}
async function request(url,options){
  return (options.logger??ModelLog).track(options.role||'presentation',{model:options.body?.model,service:ModelLog.service(url)},[options.key],async trace=>{
    const transport=require('./model-transport.cjs');
    trace.note({maxOutputTokens:options.body?.max_tokens,timeoutMs:options.timeoutMs||12000});
    if(options.redactLog){
      trace.request(options.redactMeta||{model:options.body?.model,max_tokens:options.body?.max_tokens,redacted:true});
    }else{
      trace.request(options.body);
    }
    const data=await (options.chat?transport.chatRequest:transport.requestJSON)(url,{...options,trace});
    if(options.redactLog){
      trace.response({choicesCount:Array.isArray(data?.choices)?data.choices.length:0,finish_reason:data?.choices?.[0]?.finish_reason??null,usage:data?.usage??null,redacted:true});
    }else{
      trace.response(ModelLog.visible(data));
    }
    trace.note({usage:data?.usage,finish:data?.choices?.[0]?.finish_reason,...(data?.choices?{response:Content.diagnostic(Content.inspect(data))}:{})});
    return data;
  });
}
async function listModels(config,key,signal,logger=ModelLog){
  const baseUrl=config.provider==='jev'?endpoint(config).replace(/\/systemone$/,''):config.baseUrl;
  return Probe.listModels({baseUrl,provider:config.provider,key,signal,logger});
}
const jsonContent=CoreRoutes.jsonContent;
function moodContent(data,onDiagnostic=()=>{},allowAppearance=false,Mood=LegacyMood,characterState){
  return CoreRoutes.moodContent(data,onDiagnostic,allowAppearance,Mood,()=>characterState||require('./character-state.cjs'),(value,intent)=>require('./appearance-meaning.cjs').reconcile(value,intent));
}
const {jevBody}=CoreRoutes;
async function presentation(config,key,text,context,signal,labels,logger=ModelLog){
  if(!config?.enabled)return Expression.segments(text);let data;
  if(config.provider==='jev'){
    data=await request(endpoint(config),{logger,key,signal,timeoutMs:config.timeoutMs,body:{model:config.model,...jevBody(text,context,labels,config.prompt)}});
  }else{
    data=await request(endpoint(config),{logger,key,signal,timeoutMs:config.timeoutMs,chat:true,provider:config.provider,body:CoreRoutes.presentationBody(config,text,context,labels)});
  }
  return CoreRoutes.decodePresentation(text,data,config.provider,Expression.boundaries);
}
function moodBody(config,context,labels,Mood=LegacyMood,characterState){
  return CoreRoutes.moodBody(config,context,labels,Mood,characterState,()=>require('./character-state.cjs'),()=>require('./composition.js'));
}
async function planMood(config,key,context,signal,labels,onDiagnostic,Mood=LegacyMood,characterState,logger=ModelLog){
  const body=moodBody(config,context,labels,Mood,characterState);
  const timeoutMs=Limits.planningTimeout(config.timeoutMs);
  const data=await request(endpoint(config),{logger,key,signal,timeoutMs,body,chat:config.provider!=='jev',provider:config.provider});
  if(config.provider!=='jev')return moodContent(data,value=>onDiagnostic?.({...value,maxOutputTokens:body.max_tokens,timeoutMs,...(Number.isFinite(data?.usage?.completion_tokens)?{outputTokens:data.usage.completion_tokens}:{}),...(Number.isFinite(data?.usage?.completion_tokens_details?.reasoning_tokens)?{reasoningTokens:data.usage.completion_tokens_details.reasoning_tokens}:{})}),!!context?.appearanceContext,Mood,characterState);
  return CoreRoutes.jevMood(data,body,context,Mood,()=>characterState||require('./character-state.cjs'),(value,intent)=>require('./appearance-meaning.cjs').reconcile(value,intent));
}
async function extract(config,key,rows,signal,logger=ModelLog){
  const data=await request(endpoint(config),{logger,key,signal,role:'memory',chat:true,provider:config.provider,timeoutMs:25000,body:CoreRoutes.memoryBody(config,rows,require('./important-events.cjs').day(Date.now()))});
  const isValid=(schema,value)=>require('./validation.cjs').is(schema,value);
  let result;try{result=CoreRoutes.memoryEnvelope(data,isValid);}catch(error){logger.note('memory',{fallback:true,response:{...Content.diagnostic(Content.inspect(data)),error:error.code||'invalid-memory'}});throw error;}
  return CoreRoutes.memoryCandidates(result,rows,isValid);
}
async function extractOutcome(config,key,rows,signal,logger=ModelLog,options={}){
  const contextItems=Array.isArray(options?.contextItems)?options.contextItems:undefined;
  const contextMap=options?.contextMap;
  const redactLog=options?.redactLog===true||!!contextItems?.length;
  const body=CoreRoutes.memoryBody(config,rows,require('./important-events.cjs').day(Date.now()),contextItems);
  const redactMeta=redactLog?{
    model:body.model,
    max_tokens:body.max_tokens,
    messageCount:rows.length,
    contextCount:contextItems?.length||0,
    contextChars:(contextItems||[]).reduce((sum,item)=>sum+(item?.text?.length||0),0),
    redacted:true,
  }:undefined;
  const data=await request(endpoint(config),{logger,key,signal,role:'memory',chat:true,provider:config.provider,timeoutMs:25000,body,redactLog,redactMeta});
  const isValid=(schema,value)=>require('./validation.cjs').is(schema,value);
  let result;try{result=CoreRoutes.memoryEnvelope(data,isValid);}catch(error){logger.note('memory',{fallback:true,response:{...Content.diagnostic(Content.inspect(data)),error:error.code||'invalid-memory'}});throw error;}
  return CoreRoutes.evaluateMemoryExtraction(result,rows,isValid,contextMap);
}
class Secrets{
  constructor(root,safe){this.root=root;this.safe=safe;this.cache=new Map();this.persisted=new Set();}
  file(role){if(!['presentation','memory','qq','qq-events','qq-official-secret','image'].includes(role))throw new Error('无效凭据分区');return path.join(this.root,'companion-'+role+'.bin');}
  get(role){if(this.cache.has(role))return this.cache.get(role);let key='';try{if(this.safe.isEncryptionAvailable()){key=this.safe.decryptString(fs.readFileSync(this.file(role)));this.persisted.add(role);}}catch{}this.cache.set(role,key);return key;}
  set(role,key){const file=this.file(role);if(key&&this.safe.isEncryptionAvailable()){fs.mkdirSync(this.root,{recursive:true});fs.writeFileSync(file+'.tmp',this.safe.encryptString(key));fs.renameSync(file+'.tmp',file);this.persisted.add(role);}else{fs.rmSync(file,{force:true});this.persisted.delete(role);}this.cache.set(role,key);}
}
function createMoodRoutes({mood,characterState,logger=ModelLog}){
  if(!logger||['track','note','scope'].some(key=>typeof logger[key]!=='function'))throw new TypeError('模型路由缺少日志服务');
  if(!mood||['validate','table'].some(key=>typeof mood[key]!=='function'))throw new TypeError('心情路由缺少显式服务');
  if(characterState!==undefined&&(!characterState||typeof characterState.decode!=='function'||typeof characterState.instruction!=='string'||!characterState.instruction.trim()||['outfitNames','poseNames'].some(key=>!characterState[key]||typeof characterState[key]!=='object'||Array.isArray(characterState[key]))))throw new TypeError('心情路由缺少显式外观会话服务');
  const defaultExtract=(config,key,rows,signal)=>extract(config,key,rows,signal,logger);
  return {moodContent:(data,onDiagnostic,allowAppearance)=>moodContent(data,onDiagnostic,allowAppearance,mood,characterState),moodBody:(config,context,labels)=>moodBody(config,context,labels,mood,characterState),planMood:(config,key,context,signal,labels,onDiagnostic)=>planMood(config,key,context,signal,labels,onDiagnostic,mood,characterState,logger),
    request:(url,options)=>request(url,{...options,logger}),listModels:(config,key,signal)=>listModels(config,key,signal,logger),
    presentation:(config,key,text,context,signal,labels)=>presentation(config,key,text,context,signal,labels,logger),extract:defaultExtract,_defaultExtract:defaultExtract,extractOutcome:(config,key,rows,signal,options)=>extractOutcome(config,key,rows,signal,logger,options)
  };
}
module.exports={createMoodRoutes,serviceURL,endpoint,prepare,request,listModels,presentation,planMood,moodBody,moodContent,extract,extractOutcome,_defaultExtract:extract,jevBody,Secrets,jsonContent};
