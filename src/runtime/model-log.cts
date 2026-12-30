// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {AsyncLocalStorage}=require('node:async_hooks');
const context=new AsyncLocalStorage();
const LEVELS=['off','basic','detailed'],MAX_BYTES=2*1024*1024,MAX_ROWS=120,MAX_AGE=7*86400000;
function clean(value,secrets=[]){
  let budget=24000;
  const text=value=>{
    let s=String(value).replace(/<think\b[\s\S]*?(?:<\/think\s*>|$)/gi,'[思考内容已省略]');
    for(const secret of secrets)if(secret)s=s.split(secret).join('[已脱敏]');
    s=s.replace(/Bearer\s+[^\s"'<>]+/gi,'Bearer [已脱敏]').replace(/\bsk-[\w-]{8,}/g,'[已脱敏]')
      .replace(/([?&](?:api[_-]?key|token|secret|signature|password)=)[^\s&#"']+/gi,'$1[已脱敏]')
      .replace(/data:[^\s"']+/gi,'[附件已省略]');
    const n=Math.max(0,Math.min(6000,budget));budget-=Math.min(n,s.length);
    return s.length>n?s.slice(0,n)+'…[已截断]':s;
  };
  const walk=(v,depth=0)=>{
    if(depth>8||budget<=0)return '[已截断]';
    if(v==null||typeof v==='boolean'||typeof v==='number')return v;
    if(typeof v==='string')return text(v);
    if(Array.isArray(v))return v.slice(0,32).map(x=>walk(x,depth+1));
    if(typeof v!=='object')return text(v);
    const out={};for(const [key,item] of Object.entries(v).slice(0,50)){
      if(/reasoning|chain.of.thought|^analysis$|^thinking$/i.test(key))continue;
      if(/authorization|api.?key|password|secret|^token$|^headers$/i.test(key)){out[key]='[已脱敏]';continue;}
      if(/image_url|image_data|base64|^audio$/i.test(key)){out[key]='[附件已省略]';continue;}
      out[text(key)]=walk(item,depth+1);
    }return out;
  };return walk(value);
}
class Store{
  constructor(file,{onChange=()=>{},version='0.3.0-preview.4',diagnostics,diagnosticScope={}}={}){
    this.file=file;this.onChange=onChange;this.version=version;this.diagnostics=diagnostics;this.diagnosticScope=diagnosticScope;this.level='basic';this.rows=[];this.totals=[];this.prices=[];this.revision=0;this.epoch=0;this.error='';
    try{if(fs.statSync(file).size<=MAX_BYTES){const data=JSON.parse(fs.readFileSync(file,'utf8'));if(LEVELS.includes(data.level))this.level=data.level;if(Array.isArray(data.rows))this.rows=data.rows.filter(r=>r&&typeof r.id==='string'&&Number.isFinite(r.time)).map(r=>({...clean(r),status:r.status==='running'?'interrupted':r.status}));}}catch{}
    try{if(fs.statSync(file).size>MAX_BYTES)throw Error('oversize');const data=JSON.parse(fs.readFileSync(file,'utf8'));if(Array.isArray(data.totals))this.totals=data.totals.filter(require('./model-usage.cjs').valid).filter(x=>x.day>=require('./model-usage.cjs').day(Date.now()-30*86400000)).slice(-3000);if(Array.isArray(data.prices))this.prices=data.prices.map(require('./model-usage.cjs').price).slice(-200);}catch{}
    this.prune();
  }
  prune(){
    this.rows=this.rows.filter(r=>r.time>Date.now()-MAX_AGE).slice(-MAX_ROWS);
    while(Buffer.byteLength(JSON.stringify({level:this.level,rows:this.rows,totals:this.totals,prices:this.prices}))>MAX_BYTES-1024){if(this.rows.length)this.rows.shift();else if(this.totals.length)this.totals.shift();else break;}
  }
  changed(immediate=false){
    if(this.closed)return;
    this.prune();this.revision++;
    if(immediate)this.flush();else if(!this.flushTimer){this.flushTimer=setTimeout(()=>this.flush(),80);this.flushTimer.unref();}
    try{this.onChange(this.revision);}catch{}
  }
  flush(){if(this.closed)return;clearTimeout(this.flushTimer);this.flushTimer=null;try{fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify({level:this.level,rows:this.rows,totals:this.totals,prices:this.prices}));fs.renameSync(this.file+'.tmp',this.file);this.error='';}catch{this.error='日志写入失败，当前记录暂存于内存。';}}
  dispose(){if(this.closed)return;this.flush();if(this.error)throw Error(this.error);this.closed=true;this.epoch++;if(active===this)active=null;}
  view(){this.prune();this.flush();return structuredClone({level:this.level,rows:[...this.rows].reverse(),totals:this.totals,prices:this.prices,revision:this.revision,error:this.error,version:this.version});}
  setPrice(input){const value=require('./model-usage.cjs').price(input);this.prices=this.prices.filter(x=>x.model!==value.model).concat(value).slice(-200);this.changed(true);return this.view();}
  setLevel(level){if(!LEVELS.includes(level))throw Error('日志等级无效');this.level=level;if(level==='off')for(const row of this.rows)if(row.status==='running'){row.status='interrupted';row.durationMs=Date.now()-row.time;}this.changed();return this.view();}
  clear(){this.rows=[];this.totals=[];this.epoch++;this.changed();return this.view();}
  start(role,meta={},secrets=[]){
    const epoch=this.epoch,level=this.level;if(this.closed)return {request(){},response(){},note(){},end(){}};
    const scoped=context.getStore(),id=crypto.randomUUID(),started=Date.now(),traceId=this.diagnostics?(this.diagnostics.context().traceId||scoped?.turn||crypto.randomUUID()):null;
    const logScope={...this.diagnosticScope,traceId};let ended=false;
    if(!this.closed)this.diagnostics?.event('model.request.started',{module:'model',category:'business',status:'started',scope:logScope,details:{operation:role,requestId:id}});
    const finish=(status,value)=>{if(ended)return;ended=true;const text=String(value?.message||value||'').toLowerCase();const outcome=status==='cancelled'?'cancelled':status==='partial'?'partial':status==='error'&&/(timeout|超时)/.test(text)?'timeout':status==='error'?'failed':'succeeded';this.diagnostics?.event('model.request.finished',{module:'model',category:outcome==='failed'||outcome==='timeout'?'error':'business',level:outcome==='failed'?'error':outcome==='timeout'?'warn':'info',status:outcome==='cancelled'?'cancelled':outcome==='succeeded'?'succeeded':outcome==='partial'?'partial':'failed',scope:logScope,details:{operation:role,requestId:id,durationMs:Date.now()-started,outcome},...(status==='error'?{error:value}:{})});};
    if(this.closed||level==='off')return {request(){},response(){},note(){},end:finish};

    const row={id,turn:scoped?.store===this?scoped.turn:'',time:started,role,status:'running',level,...clean(meta,secrets),...(traceId?{traceId}:{})};
    this.rows.push(row);this.changed(true);
    const update=fn=>{if(epoch!==this.epoch||this.level==='off'||!this.rows.includes(row))return;fn();this.changed();};
    const detail=(name,value)=>update(()=>{if(level==='detailed'&&this.level==='detailed')(row.details||={})[name]=clean(value,secrets);});
    return {
      request:value=>detail('request',value),response:value=>detail('response',value),
      note:value=>update(()=>{row.diagnostic={...row.diagnostic,...clean(value,secrets)};}),
      end:(status,value)=>{finish(status,value);update(()=>{row.status=status;row.durationMs=Date.now()-row.time;if(value!==undefined){if(status==='success'){if(level==='detailed'&&this.level==='detailed')(row.details||={}).result=clean(value,secrets);}else row.error=clean(String(value?.message||value),secrets);}require('./model-usage.cjs').record(this.totals,row);});this.flush();}
    };
  }
  export(ids){
    const chosen=new Set(Array.isArray(ids)?ids.slice(0,MAX_ROWS):[]);
    const rows=this.view().rows.filter(r=>chosen.has(r.id)).reverse();
    if(!rows.length)throw Error('没有可复制的日志');
    return `示例角色模型调试日志 · ${this.version}\n导出时间：${new Date().toISOString()}\n仅为本地记录，详细内容可能包含私人对话，请检查后再分享。\n`+JSON.stringify(rows,null,2);
  }
}
let active=null;
function init(file,options){active=new Store(file,options);return active;}
async function trackStore(store,role,meta,secrets,run){
  const trace=store?.start(role,meta,secrets)||{request(){},response(){},note(){},end(){}};
  trace.character=store?.diagnosticScope?.characterId;
  trace.feature=role;
  try{const result=await run(trace);trace.end('success');return result;}
  catch(error){trace.end(/取消|超时|abort|timeout/i.test(error.message)?'cancelled':'error',error);throw error;}
}
function noteStore(store,role,value){const trace=store?.start(role);trace?.note(value);trace?.end(/appearance|mood|validation/.test(role)?'partial':'success');}
function createLogger({store}){
  // null is an explicit non-persistent target for platform-only diagnostics.
  if(store!==null&&!(store instanceof Store))throw new TypeError('日志缺少显式记录库');
  return Object.freeze({
    track:(role,meta,secrets,run)=>trackStore(store,role,meta,secrets,run),
    note:(role,value)=>noteStore(store,role,value),
    scope:run=>{const turn=crypto.randomUUID(),execute=()=>context.run({store,turn},run);return store?.diagnostics?store.diagnostics.withScope({...store.diagnosticScope,traceId:store.diagnostics.context().traceId||turn},execute):execute();}
  });
}
function track(...args){return trackStore(active,...args);}
function note(role,value){return noteStore(active,role,value);}
function scope(run){return context.run({store:active,turn:crypto.randomUUID()},run);}
function service(url){try{const u=new URL(url);return u.origin+u.pathname;}catch{return '';}}
function visible(data){
  // Join text parts before sanitizing: think tags may span multiple parts.
  const content=value=>typeof value==='string'?value:Array.isArray(value)?value.filter(p=>['text','output_text'].includes(p?.type)&&typeof p.text==='string').map(p=>p.text).join(''):null;
  return {choices:Array.isArray(data?.choices)?data.choices.slice(0,4).map(c=>({finish_reason:c?.finish_reason,content:content(c?.message?.content)})):[],answers:data?.answers&&Object.fromEntries(Object.entries(data.answers).map(([id,a])=>[id,{type:a?.type,choice:a?.choice,confidence:a?.confidence}])),usage:data?.usage};
}
module.exports={Store,createLogger,clean,init,track,note,scope,service,visible};
