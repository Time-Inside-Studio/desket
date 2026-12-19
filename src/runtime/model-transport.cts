// @ts-nocheck — Existing JavaScript contracts need explicit types.
// The SDK is ESM; keep one import promise behind this CommonJS boundary.
let sdkPromise;
function loadSdk(){return sdkPromise??=Promise.all([import('ai'),import('@ai-sdk/openai-compatible')]);}
function endpoint(baseUrl,provider='chat'){
  let u;try{u=new URL(baseUrl);}catch{throw Error('请填写有效的接口地址。');}
  if(u.username||u.password||u.search||u.hash)throw Error('接口地址不能包含账号、参数或片段。');
  if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('远程接口请使用 HTTPS；本机服务可以使用 HTTP。');
  const pathname=u.pathname.replace(/\/+$/,'');
  if(provider==='responses'){
    u.pathname=pathname.endsWith('/responses')?pathname:pathname.replace(/\/chat\/completions$/,'')+'/responses';
    return u.href;
  }
  u.pathname=pathname.endsWith('/chat/completions')?pathname:pathname.replace(/\/responses$/,'')+'/chat/completions';return u.href;
}
function toResponsesBody(body,{stream=false}={}){
  const instructions=[],input=[];
  for(const message of body.messages||[]){
    if(message.role==='system'||message.role==='developer'){
      const text=Array.isArray(message.content)?message.content.filter(p=>p.type==='text').map(p=>p.text).join('\n'):String(message.content||'');
      if(text)instructions.push(text);
      continue;
    }
    const role=message.role==='assistant'?'assistant':'user';
    if(Array.isArray(message.content)){
      const content=message.content.map(part=>{
        if(part.type==='text')return {type:role==='assistant'?'output_text':'input_text',text:part.text};
        if(part.type==='image_url'&&part.image_url?.url)return {type:'input_image',image_url:part.image_url.url,...(part.image_url.detail?{detail:part.image_url.detail}:{})};
        throw Error('图片输入无效。');
      });
      input.push({type:'message',role,content});
    }else{
      input.push({type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text:String(message.content||'')}]});
    }
  }
  const payload={model:body.model,input,stream:!!stream,store:false};
  if(instructions.length)payload.instructions=instructions.join('\n\n');
  if(Number.isFinite(body.max_tokens))payload.max_output_tokens=body.max_tokens;
  if(Number.isFinite(body.temperature))payload.temperature=body.temperature;
  if(body.response_format?.type==='json_object')payload.text={format:{type:'json_object'}};
  return payload;
}
function fromResponsesData(data){
  let content=typeof data?.output_text==='string'?data.output_text:'';
  if(!content&&Array.isArray(data?.output)){
    const parts=[];
    for(const item of data.output){
      if(item?.type==='message'&&Array.isArray(item.content)){
        for(const part of item.content){
          if((part?.type==='output_text'||part?.type==='text')&&typeof part.text==='string')parts.push(part.text);
        }
      }
    }
    content=parts.join('');
  }
  const incompleteReason=data?.status==='incomplete'?data?.incomplete_details?.reason:'';
  const finish_reason=incompleteReason==='max_output_tokens'?'length':incompleteReason==='content_filter'?'content_filter':'stop';
  const usage=data?.usage?{
    prompt_tokens:data.usage.input_tokens??data.usage.prompt_tokens,
    completion_tokens:data.usage.output_tokens??data.usage.completion_tokens,
    total_tokens:data.usage.total_tokens,
    ...(Number.isFinite(data.usage.output_tokens_details?.reasoning_tokens)?{completion_tokens_details:{reasoning_tokens:data.usage.output_tokens_details.reasoning_tokens}}:{})
  }:undefined;
  return {choices:[{finish_reason,message:{content}}],...(usage?{usage}:{})};
}
function sdkMessages(messages){return messages.map(message=>({role:message.role,content:Array.isArray(message.content)?message.content.map(part=>{
  if(part.type==='text')return {type:'text',text:part.text};
  if(part.type==='image_url'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(part.image_url?.url))return {type:'file',data:new URL(part.image_url.url),mediaType:'image/jpeg'};
  throw Error('图片输入无效。');
}):message.content}));}
function statusError(status,chat){
  if (chat) {
    let message = `接口返回错误（${status}），请检查模型和地址。`;
    if (status === 401 || status === 403) message = '接口未授权，请检查密钥。';
    else if (status === 429) message = '接口请求过于频繁或余额不足，稍后再试。';
    else if (status === 502) message = '模型网关返回错误（502），请稍后重试。';
    else if (status >= 500) message = `模型服务返回错误（${status}），请稍后重试。`;
    return Object.assign(Error(message), { httpStatus: status, code: `http-${status}` });
  }
  return Error(status===401||status===403?'接口未授权（'+status+'），请检查密钥及模型权限。':status===429?'请求过于频繁或额度不足（429），请检查账户额度。':status===404||status===405?'接口路径或模型不可用（'+status+'），请检查接口类型、基础地址和模型名称。':'接口请求失败（'+status+'）');
}
async function metered(url, options, send){
  return require('./platform/request-budget.cjs').request(signal => {
    const request = {...options, signal};
    return require('./model-usage.cjs').measure(url, request, () => send(url, request));
  }, options);
}
function requestJSON(url,options={}){
  return metered(url, options, requestJSONNow);
}
async function requestJSONNow(url,{key,body,signal,timeoutMs=12000,maxBytes=262144,profile='aux',trace,useSdk=false,onDiagnostic}={}){
  const chat=profile==='chat',timeout=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  let captured,originalError,attempts=0;
  const aborted=()=>Object.assign(Error(chat?(timeout.aborted?'等待回复超时，本地互动仍可使用。':'已取消这次对话。'):'请求取消或超时'),{code:timeout.aborted?'timeout':'cancel'});
  const checkAbort=()=>{if(combined.aborted)throw aborted();};
  const once=async(_input,init={})=>{
    try{
      checkAbort();if(attempts++)throw Error('同次请求不允许自动重试');
      let response;
      try{response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:init.body??JSON.stringify(body),signal:combined,redirect:'error'});}
      catch(error){throw combined.aborted?aborted():Object.assign(Error(chat?'连接失败，请检查接口地址或网络。本地互动仍可使用。':'接口连接失败'),{code:error.cause?.code==='ECONNREFUSED'?'connection-refused':'connection-uncertain'});}
      trace?.note({httpStatus:response.status});
      if(!response.ok){await response.body?.cancel();const error=statusError(response.status,chat);error.retryAfterMs=retryDelay(response.headers.get('retry-after'));throw error;}
      const reader=response.body.getReader(),chunks=[];let size=0;
      try{while(true){checkAbort();const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes)throw Error(chat?'接口回复过大。':'接口响应过大');chunks.push(value);}}
      catch(error){await reader.cancel().catch(()=>{});throw combined.aborted?aborted():error;}
      checkAbort();const bytes=Buffer.concat(chunks);let data;
      try{data=JSON.parse(bytes.toString('utf8'));}catch{throw Error(chat?'接口未返回有效的 JSON 对话数据。':'接口未返回有效 JSON');}
      captured={data};return new Response(bytes,{status:200,headers:{'Content-Type':'application/json'}});
    }catch(error){originalError=error;throw error;}
  };
  if(!useSdk||process.argv.includes('--model-transport=legacy')){
    await once();checkAbort();onDiagnostic?.({backend:'legacy',attempts});return captured.data;
  }
  try{
    const [core,compatible]=await loadSdk();checkAbort();
    const provider=compatible.createOpenAICompatible({name:'bunji',baseURL:url.replace(/\/chat\/completions$/,''),apiKey:key||undefined,supportsStructuredOutputs:false,fetch:once,
      transformRequestBody:generated=>{
        // Preserve existing JSON-mode requests and image detail without enabling
        // schemas or adding parameters to providers which do not support them.
        const messages=generated.messages.map((message,i)=>Array.isArray(message.content)?{...message,content:message.content.map((part,j)=>{
          const detail=body.messages[i]?.content?.[j]?.image_url?.detail;
          return part.type==='image_url'&&detail?{...part,image_url:{...part.image_url,detail}}:part;
        })}:message);
        return {...generated,messages,...(body.response_format?{response_format:body.response_format}:{})};
      }});
    await core.generateText({model:provider.chatModel(body.model),messages:sdkMessages(body.messages),allowSystemInMessages:true,maxOutputTokens:body.max_tokens,temperature:body.temperature,maxRetries:0,stopWhen:core.isStepCount(1),abortSignal:combined,telemetry:{isEnabled:false}});
    checkAbort();onDiagnostic?.({backend:'sdk',compatibility:false,attempts});return captured.data;
  }catch{
    if(originalError)throw originalError;if(combined.aborted)throw aborted();
    // Reuse this exact bounded response for older compatible providers. Never
    // issue a replacement request, and leave domain errors to existing parsers.
    if(captured){onDiagnostic?.({backend:'sdk',compatibility:true,attempts});return captured.data;}
    throw Error('模型适配器无法完成请求，请检查接口配置或依赖安装。');
  }
}
async function chatRequest(url,options={}){
  if(options.provider==='responses'){
    return streamChatRequest(url,{...options,provider:'responses'});
  }
  return requestJSON(endpoint(url),{...options,useSdk:true});
}
function retryDelay(value){if(!value)return 0;const n=Number(value);return Math.max(0,Math.min(600000,Number.isFinite(n)?n*1000:Date.parse(value)-Date.now()||0));}
async function streamChatRequest(url,options={}){return metered(endpoint(url,options.provider),options,streamNow);}
async function streamNow(url,{key,body,provider='chat',signal,timeoutMs=25000,maxBytes=256000,onDelta,trace}={}){
  const timeout=AbortSignal.timeout(Math.max(1,timeoutMs)),controller=new AbortController(),combined=AbortSignal.any([timeout,controller.signal,...[signal].filter(Boolean)]);
  const abortError=()=>Object.assign(Error(timeout.aborted?'等待回复超时。':'已取消这次对话。'),{code:timeout.aborted?'timeout':'cancel'});
  const checkAbort=()=>{if(combined.aborted)throw abortError();};
  checkAbort();
  const outgoing=provider==='responses'?toResponsesBody(body,{stream:true}):{...body,stream:true,stream_options:{...body.stream_options,include_usage:true}};
  let res;
  try{
    res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'text/event-stream, application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(outgoing),signal:combined,redirect:'error'});
  }catch(error){
    throw combined.aborted?abortError():Object.assign(Error('接口连接失败。'),{code:error.cause?.code==='ECONNREFUSED'?'connection-refused':'connection-uncertain'});
  }
  trace?.note({httpStatus:res.status});
  if(!res.ok){
    const err=statusError(res.status,true);err.retryAfterMs=retryDelay(res.headers.get('retry-after'));
    await res.body?.cancel();throw err;
  }
  const reader=res.body?.getReader();if(!reader)throw Object.assign(Error('模型未返回有效响应流。'),{code:'invalid-content'});
  const contentType=(res.headers.get('content-type')||'').toLowerCase();
  if(contentType.includes('application/json')&&!contentType.includes('event-stream')){
    const chunks=[];let size=0;
    try{
      while(true){checkAbort();const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes)throw Error('接口回复过大。');chunks.push(value);}
    }catch(error){await reader.cancel().catch(()=>{});throw combined.aborted?abortError():error;}
    let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('接口未返回有效的 JSON 对话数据。');}
    const normalized=provider==='responses'?fromResponsesData(parsed):parsed;
    const text=normalized?.choices?.[0]?.message?.content;
    if(typeof text==='string'&&text)onDelta?.(text);
    return normalized;
  }
  const decoder=new TextDecoder('utf-8');
  let size=0,buffer='',content='',finishReason='',usage,completedResponse=null;
  const handleEvent=raw=>{
    const dataLines=[];
    for(const line of raw.split('\n')){
      const clean=line.endsWith('\r')?line.slice(0,-1):line;
      if(clean.startsWith('data:'))dataLines.push(clean.slice(5).trimStart());
    }
    if(!dataLines.length)return;
    const payload=dataLines.join('\n').trim();
    if(!payload||payload==='[DONE]')return;
    let event;try{event=JSON.parse(payload);}catch{return;}
    if(provider==='responses'){
      if(event.type==='response.output_text.delta'&&typeof event.delta==='string'&&event.delta){content+=event.delta;onDelta?.(event.delta);}
      else if(event.type==='response.output_text.done'&&!content&&typeof event.text==='string'&&event.text){content=event.text;onDelta?.(event.text);}
      else if((event.type==='response.completed'||event.type==='response.incomplete')&&event.response){completedResponse=event.response;}
      else if(event.type==='response.failed'||event.type==='error'){throw Object.assign(Error('模型流式响应中断。'),{code:'stream-error'});}
      return;
    }
    if(event.error){throw Object.assign(Error('模型流式响应中断。'),{code:'stream-error'});}
    const choice=event.choices?.[0];
    const delta=choice?.delta?.content;
    if(typeof delta==='string'&&delta){content+=delta;onDelta?.(delta);}
    if(choice?.finish_reason)finishReason=choice.finish_reason;
    if(event.usage)usage=event.usage;
  };
  try{
    while(true){
      checkAbort();
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>maxBytes)throw Error('接口回复过大。');
      buffer+=decoder.decode(value,{stream:true});
      buffer=buffer.replace(/\r\n/g,'\n');
      let split;
      while((split=buffer.indexOf('\n\n'))!==-1){
        const block=buffer.slice(0,split);buffer=buffer.slice(split+2);
        if(block.trim())handleEvent(block);
      }
    }
    buffer+=decoder.decode();
    if(buffer.trim())handleEvent(buffer.replace(/\r\n/g,'\n'));
    checkAbort();
  }catch(error){
    await reader.cancel().catch(()=>{});
    throw combined.aborted?abortError():error;
  }finally{controller.abort();}
  if(provider==='responses'&&completedResponse){
    const normalized=fromResponsesData(completedResponse);
    const finalText=content||normalized.choices?.[0]?.message?.content||'';
    return {choices:[{finish_reason:normalized.choices?.[0]?.finish_reason||'stop',message:{content:finalText}}],...(normalized.usage?{usage:normalized.usage}:{})};
  }
  return {choices:[{finish_reason:finishReason||'stop',message:{content}}],...(usage?{usage}:{})};
}
module.exports={endpoint,toResponsesBody,fromResponsesData,chatRequest,streamChatRequest,requestJSON};
