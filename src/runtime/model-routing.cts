const {chatRequest,streamChatRequest}=require('./model-transport.cjs');
const cool=new Map();
function eligible(error,{signal,bodyStarted,attempt,remaining,allowUncertain}){
  if(signal?.aborted||bodyStarted||attempt!==0||remaining<=0)return false;
  return [429,500,502,503,504].includes(error.httpStatus)||error.code==='connection-refused'||allowUncertain&&['timeout','connection-uncertain'].includes(error.code);
}
async function requestChat(baseUrl,{routing,body,key,signal,timeoutMs=25000,onDelta,onAttempt,...options}){
  const totalTimeout=AbortSignal.timeout(timeoutMs);signal=AbortSignal.any([totalTimeout,...[signal].filter(Boolean)]);
  const deadline=Date.now()+timeoutMs,primary={baseUrl,provider:options.provider||'chat',key,model:body.model,maxOutputTokens:body.max_tokens},fallback=routing?.fallback,attempts=[];
  const candidates=[primary];if(routing?.failover&&fallback&&routing.fallbackModel&&(!options.hasImages||routing.fallbackVision))candidates.push({...fallback,model:routing.fallbackModel,maxOutputTokens:routing.fallbackMaxOutputTokens});
  let bodyStarted=false;
  for(let i=0;i<candidates.length;i++){
    const c=candidates[i],remaining=deadline-Date.now();if(signal?.aborted)throw Error('已取消这次对话。');if(remaining<=0)throw Object.assign(Error('等待回复超时。'),{code:'timeout'});
    if(i&&cool.get(c.baseUrl+'\0'+c.model)>Date.now())throw Error('备用模型暂时冷却，请稍后再试。');
    const attempt:{attempt:number;model:string;service:string;switched:boolean;status:string;usageKnown:boolean;usage?:unknown;reason?:string}={attempt:i+1,model:c.model,service:require('./model-log.cjs').service(c.baseUrl),switched:i>0,status:'running',usageKnown:false};attempts.push(attempt);options.trace?.note({routing:{attempts}});onAttempt?.(attempt);
    try{
      const outgoing={...body,model:c.model};if(c.maxOutputTokens!==undefined)outgoing.max_tokens=Math.min(body.max_tokens??c.maxOutputTokens,c.maxOutputTokens);
      const attemptTimeout=i===0&&candidates.length>1&&routing?.allowUncertain?Math.max(1,Math.floor(remaining*.6)):remaining;
      const opts={...options,provider:c.provider||'chat',profile:'chat',body:outgoing,key:c.key,signal,timeoutMs:attemptTimeout,onDelta:delta=>{bodyStarted=true;onDelta?.(delta);}};
      const streaming=routing?.streaming&&(i===0||routing.fallbackStreaming===true);const result=await (streaming?streamChatRequest(c.baseUrl,opts):chatRequest(c.baseUrl,opts));attempt.status='success';attempt.usage=result.usage;attempt.usageKnown=Number.isSafeInteger(result.usage?.prompt_tokens)&&Number.isSafeInteger(result.usage?.completion_tokens);options.trace?.note({routing:{attempts},actualModel:c.model});return result;
    }catch(caught){
      const error=totalTimeout.aborted?Object.assign(Error('等待回复超时。'),{code:'timeout'}):caught;attempt.status=signal?.aborted?'cancelled':'error';attempt.reason=error.httpStatus?String(error.httpStatus):error.code||'invalid-response';options.trace?.note({routing:{attempts}});
      const left=deadline-Date.now();if(i+1===candidates.length||!eligible(error,{signal,bodyStarted,attempt:i,remaining:left,allowUncertain:routing?.allowUncertain}))throw error;
      cool.set(c.baseUrl+'\0'+c.model,Date.now()+10000);if(cool.size>100)cool.delete(cool.keys().next().value);
      const wait=error.retryAfterMs||0;if(wait>=left)throw error;
      if(wait)await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(Error('已取消这次对话。'));};const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},wait);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});
    }
  }
}
module.exports={requestChat,eligible};
