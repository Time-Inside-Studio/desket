// @ts-nocheck — Existing JavaScript contracts need explicit types.
// The SDK is ESM; keep one import promise behind this CommonJS boundary.
let sdkPromise;
function loadSdk(){return sdkPromise??=Promise.all([import('ai'),import('@ai-sdk/openai-compatible')]);}
function endpoint(baseUrl){
  let u;try{u=new URL(baseUrl);}catch{throw Error('请填写有效的接口地址。');}
  if(u.username||u.password||u.search||u.hash)throw Error('接口地址不能包含账号、参数或片段。');
  if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('远程接口请使用 HTTPS；本机服务可以使用 HTTP。');
  const pathname=u.pathname.replace(/\/+$/,'');u.pathname=pathname.endsWith('/chat/completions')?pathname:pathname+'/chat/completions';return u.href;
}
function sdkMessages(messages){return messages.map(message=>({role:message.role,content:Array.isArray(message.content)?message.content.map(part=>{
  if(part.type==='text')return {type:'text',text:part.text};
  if(part.type==='image_url'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(part.image_url?.url))return {type:'file',data:new URL(part.image_url.url),mediaType:'image/jpeg'};
  throw Error('图片输入无效。');
}):message.content}));}
function statusError(status,chat){
  if(chat)return Object.assign(Error(status===401||status===403?'接口未授权，请检查密钥。':status===429?'接口请求过于频繁或余额不足，稍后再试。':`接口返回错误（${status}），请检查模型和地址。`),{httpStatus:status});
  return Error(status===401||status===403?'接口未授权（'+status+'），请检查密钥及模型权限。':status===429?'请求过于频繁或额度不足（429），请检查账户额度。':status===404||status===405?'接口路径或模型不可用（'+status+'），请检查接口类型、基础地址和模型名称。':'接口请求失败（'+status+'）');
}
function requestJSON(url,options={}){
  return require('./platform/request-budget.cjs').request(signal=>requestJSONNow(url,{...options,signal}),options);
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
  }catch(error){
    if(originalError)throw originalError;if(combined.aborted)throw aborted();
    // Reuse this exact bounded response for older compatible providers. Never
    // issue a replacement request, and leave domain errors to existing parsers.
    if(captured){onDiagnostic?.({backend:'sdk',compatibility:true,attempts});return captured.data;}
    throw Error('模型适配器无法完成请求，请检查接口配置或依赖安装。');
  }
}
function chatRequest(url,options){return requestJSON(endpoint(url),{...options,useSdk:true});}
function retryDelay(value){if(!value)return 0;const n=Number(value);return Math.max(0,Math.min(600000,Number.isFinite(n)?n*1000:Date.parse(value)-Date.now()||0));}
function streamChatRequest(url,options={}){return require('./platform/request-budget.cjs').request(signal=>streamNow(endpoint(url),{...options,signal}),options);}
async function streamNow(url,{key,body,signal,timeoutMs=25000,maxBytes=256000,onDelta,trace}={}){
  const timeout=AbortSignal.timeout(Math.max(1,timeoutMs)),controller=new AbortController(),combined=AbortSignal.any([timeout,controller.signal,...[signal].filter(Boolean)]);let attempts=0,networkError;
  const abortError=()=>Object.assign(Error(timeout.aborted?'等待回复超时。':'已取消这次对话。'),{code:timeout.aborted?'timeout':'cancel'});
  if(combined.aborted)throw abortError();
  const [core,compatible]=await loadSdk();if(combined.aborted)throw abortError();
  const provider=compatible.createOpenAICompatible({name:'bunji',baseURL:url.replace(/\/chat\/completions$/,''),apiKey:key||undefined,fetch:async(input,init)=>{
    if(combined.aborted)throw abortError();if(attempts++)throw Error('同次请求不允许自动重试');
    let res;try{res=await fetch(url,{...init,signal:combined,redirect:'error'});}catch(error){networkError=combined.aborted?abortError():Object.assign(Error('接口连接失败。'),{code:error.cause?.code==='ECONNREFUSED'?'connection-refused':'connection-uncertain'});throw networkError;}
    trace?.note({httpStatus:res.status});
    if(!res.ok){networkError=statusError(res.status,true);networkError.retryAfterMs=retryDelay(res.headers.get('retry-after'));await res.body?.cancel();throw networkError;}
    let size=0;const bounded=res.body.pipeThrough(new TransformStream({transform(bytes,output){size+=bytes.byteLength;if(size>maxBytes){networkError=Error('接口回复过大。');output.error(networkError);controller.abort();return;}output.enqueue(bytes);}}));
    return new Response(bounded,{status:res.status,headers:res.headers});
  }});
  let content='',failure;
  const result=core.streamText({model:provider.chatModel(body.model),messages:sdkMessages(body.messages),allowSystemInMessages:true,maxOutputTokens:body.max_tokens,temperature:body.temperature,maxRetries:0,abortSignal:combined,telemetry:{isEnabled:false},onError:()=>{}});
  try{
    for await(const event of result.fullStream){
      if(combined.aborted)throw networkError||abortError();
      if(event.type==='text-delta'){content+=event.text;onDelta?.(event.text);}
      if(event.type==='error')failure=networkError||Object.assign(Error('模型流式响应中断。'),{code:'stream-error'});
    }
    if(networkError)throw networkError;if(combined.aborted)throw abortError();if(failure)throw failure;
    const finish=await result.finishReason;if(!finish||finish==='unknown'||finish==='error'||finish==='content-filter')throw Object.assign(Error('模型未正常结束回复。'),{code:'invalid-content'});
    const usage=await result.totalUsage;
    return {choices:[{finish_reason:finish==='length'?'length':'stop',message:{content}}],usage:{prompt_tokens:usage?.inputTokens,completion_tokens:usage?.outputTokens,total_tokens:usage?.totalTokens}};
  }finally{controller.abort();}
}
module.exports={endpoint,chatRequest,streamChatRequest,requestJSON};
