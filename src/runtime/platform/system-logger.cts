// @ts-nocheck — Runtime modules use CommonJS contracts.
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const {AsyncLocalStorage}=require('node:async_hooks'),{randomUUID,createHash}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {JsonlWriter}=require('./jsonl-writer.cjs'),C=require('./contracts.cjs');

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DIRECTORY=/^([0-9a-f-]{36})-([0-9a-f-]{36})$/;
const IDENTIFIER=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;
const EVENT=/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
const LEVELS=new Set(['trace','debug','info','warn','error','fatal']);
const STATUSES=new Set(['started','succeeded','rejected','failed','cancelled','stopped','partial']);
const CATEGORIES=new Set(['action','business','state','system','error','performance','recovery']);
const SCOPES=new Set(['traceId','spanId','parentSpanId','instanceId','profileId','worldId','characterId','packageId','packageVersion','incidentId','buildId']);
const IDS=new Set(['traceId','spanId','parentSpanId','instanceId','profileId','worldId','buildId']);
const LABELS=new Set(['protocol','service','finish','shape','outcome','operation','stage','phase','fromPhase','toPhase','reason','check','packageId','packageVersion','characterId','version','kind','systemCode','errorCode','source','trigger','command','channel','method','event','result','transactionId','requestId','part','pose']);
const COUNTS=new Set(['outputBudget','thinkingTokens','inputTokens','outputTokens','totalTokens','headersMs','httpStatus','outputChars','durationMs','sourceEpochMs','count','bytes','windowId','revision','generation','attempt','timeoutMs','queueDepth','expectedBytes','actualBytes','neededBytes','freeBytes','capacity','activeCount','droppedCount','writeFailureCount','evictedCount','exitCode','hungerBefore','hungerAfter','energyBefore','energyAfter','cleanlinessBefore','cleanlinessAfter']);
const FLAGS=new Set(['duplicate','existing','writable','released','saved','recovered','complete','cancelled','applied','carePaused']);
const INCIDENT=/^DSK-[A-Z0-9]{8}$/;
const APP_FILE=/^(?:dist|src)\/(?:runtime|host|desktop|renderer)\/[A-Za-z0-9_./-]+\.(?:cjs|js|cts|ts|tsx)$/;
const HASH=/^[a-f0-9]{64}$/;
const REFERENCE=/^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;
const MAX_HISTORY_BYTES=130*1024*1024,MAX_AGE_MS=14*24*60*60*1000,MAX_LINE_BYTES=16*1024;
const newIncident=()=>`DSK-${parseInt(randomUUID().replaceAll('-','').slice(0,10),16).toString(36).toUpperCase().padStart(8,'0')}`;

function eventSequence(row){return [row.sequence,row.receiverSequence,row.producerSequence].find(value=>Number.isSafeInteger(value)&&value>=0)??0;}
function compareEvents(left,right){
  if(left.utcTime!==right.utcTime)return left.utcTime<right.utcTime?-1:1;
  if(left.processBootId!==right.processBootId)return left.processBootId<right.processBootId?-1:1;
  const sequence=eventSequence(left)-eventSequence(right);if(sequence)return sequence;
  return left.eventId===right.eventId?0:left.eventId<right.eventId?-1:1;
}
function safeScope(value={}){
  const result={};
  if(!value||typeof value!=='object')return result;
  for(const [key,item] of Object.entries(value)){
    if(!SCOPES.has(key)||typeof item!=='string')continue;
    if(IDS.has(key)?UUID.test(item):key==='incidentId'?INCIDENT.test(item):key==='packageVersion'?/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,99}$/.test(item):IDENTIFIER.test(item))result[key]=item;
  }
  return result;
}
function safeResource(value){
  if(typeof value!=='string'||value.length>240||!['payload/','dist/renderer/'].some(prefix=>value.startsWith(prefix)))return undefined;
  const normalized=value.replaceAll('\\','/');
  if(/[\u0000-\u001f\u007f-\u009f?#]/.test(normalized)||normalized.split('/').some(part=>!part||part==='.'||part==='..'||part.includes(':')))return undefined;
  return normalized;
}
function safeDetails(value={}){
  const result={};let redactedFields=0;
  if(!value||typeof value!=='object'||Array.isArray(value))return {details:result,redactedFields};
  for(const [key,item] of Object.entries(value).slice(0,48)){
    if(item===undefined)continue;
    if((key==='version'||key==='packageVersion')&&typeof item==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,99}$/.test(item))result[key]=item;
    else if(key==='proxy'&&['direct','system','environment'].includes(item))result[key]=item;
    else if(key==='reasoningEffort'&&(item==='default'||require('../model-providers.cjs').reasoningLevels('responses').includes(item)))result[key]=item;
    else if(key==='route'&&['models','chat/completions','responses','messages','interactions'].includes(item))result[key]=item;
    else if(LABELS.has(key)&&typeof item==='string'&&IDENTIFIER.test(item))result[key]=item;
    else if(COUNTS.has(key)&&typeof item==='number'&&Number.isFinite(item)&&item>=0&&item<=Number.MAX_SAFE_INTEGER)result[key]=item;
    else if(FLAGS.has(key)&&typeof item==='boolean')result[key]=item;
    else if(key==='resource'&&safeResource(item))result[key]=safeResource(item);
    else if(key==='runtimeHash'&&typeof item==='string'&&HASH.test(item))result[key]=item;
    else if(key==='resourceType'&&['image','script','link','audio','video','source','other'].includes(item))result[key]=item;
    else if(key==='resourceScheme'&&['character','content','file','http','https','data','blob','other'].includes(item))result[key]=item;
    else redactedFields++;
  }
  return {details:result,redactedFields};
}
function appFile(appRoot,relative){
  if(typeof appRoot!=='string'||!path.isAbsolute(appRoot)||typeof relative!=='string'||!APP_FILE.test(relative)||relative.split('/').some(part=>part==='.'||part==='..'))return undefined;
  try{
    const root=fs.realpathSync(appRoot),file=fs.realpathSync(path.join(root,...relative.split('/'))),inside=path.relative(root,file);
    if(!inside||inside==='..'||inside.startsWith('..'+path.sep)||path.isAbsolute(inside))return undefined;
    const stat=fs.statSync(file);if(!stat.isFile()||stat.size>8*1024*1024)return undefined;
    const bytes=fs.readFileSync(file);return {hash:createHash('sha256').update(bytes).digest('hex'),text:bytes.toString('utf8')};
  }catch{return undefined;}
}
function fileHash(appRoot,relative){return appFile(appRoot,relative)?.hash;}
function appFrame(line,appRoot,frame){
  try{
    const roots=new Set([path.resolve(appRoot),fs.realpathSync(appRoot)]);
    return [...roots].some(root=>{
      const location=root.replaceAll('\\','/').replace(/\/$/,'')+'/'+frame[1]+':'+frame[2]+':'+frame[3];
      const text=process.platform==='win32'?line.toLowerCase():line,needle=process.platform==='win32'?location.toLowerCase():location;
      const offset=text.indexOf(needle),before=text[offset-1],after=text[offset+needle.length];
      return offset>=0&&(!before||/[\s(]/.test(before))&&(!after||/[\s)]/.test(after));
    });
  }catch{return false;}
}
function safeError(error,appRoot=path.resolve(__dirname,'../../..')){
  if(!error||typeof error!=='object')return undefined;
  const result={};
  if(typeof error.code==='string'&&/^(?:[A-Z][A-Z0-9_]{1,39}|[a-z][a-z0-9-]{1,79})$/.test(error.code))result.code=error.code;
  if(typeof error.name==='string'&&/^(?:Error|[A-Za-z][A-Za-z0-9]{0,39}(?:Error|Exception))$/.test(error.name))result.type=error.name;
  if(typeof error.stack==='string'){
    const frames=[],locations=[];
    for(const line of error.stack.split('\n').slice(1,41)){
      const location=line.replaceAll('\\','/'),match=location.match(/(?:^|\/)((?:dist|src)\/(?:runtime|host|desktop|renderer)\/[A-Za-z0-9_./-]+\.(?:cjs|js|cts|ts|tsx):\d+:\d+)/);
      if(match&&match[1].length<=400){frames.push('<APP>/'+match[1]);locations.push(location);}
      if(frames.length===20)break;
    }
    if(frames.length){
      result.stack=frames;
      const frame=/^<APP>\/(.+):(\d+):(\d+)$/.exec(frames[0]),file=frame&&appFrame(locations[0],appRoot,frame)&&appFile(appRoot,frame[1]);
      if(file){
        result.fileHash=file.hash;
        const message=typeof error.message==='string'&&result.type==='ReferenceError'?/^(?:([A-Za-z_$][A-Za-z0-9_$]{0,63}) is not defined|Can't find variable: ([A-Za-z_$][A-Za-z0-9_$]{0,63}))$/.exec(error.message):null;
        const reference=message&&(message[1]||message[2]),line=Number(frame[2]),column=Number(frame[3]);
        if(reference&&REFERENCE.test(reference)&&line>0&&column>0&&file.text.split('\n')[line-1]?.slice(column-1,column-1+reference.length)===reference)result.reference=reference;
      }
    }
  }
  if(error.cause&&error.cause!==error&&typeof error.cause==='object'){
    const cause={};
    if(typeof error.cause.code==='string'&&/^(?:[A-Z][A-Z0-9_]{1,39}|[a-z][a-z0-9-]{1,79})$/.test(error.cause.code))cause.code=error.cause.code;
    if(Object.keys(cause).length)result.cause=cause;
  }
  return Object.keys(result).length?result:undefined;
}
function validRecord(row){
  return !!row&&typeof row==='object'&&row.format==='desket-diagnostics'&&row.schemaVersion===2&&
    UUID.test(row.eventId||'')&&UUID.test(row.runId||'')&&UUID.test(row.processBootId||'')&&
    typeof row.utcTime==='string'&&Number.isFinite(Date.parse(row.utcTime))&&EVENT.test(row.code||'')&&
    IDENTIFIER.test(row.module||'')&&LEVELS.has(row.level)&&STATUSES.has(row.status)&&CATEGORIES.has(row.category)&&
    ['host','runtime','worker','renderer'].includes(row.process)&&Number.isSafeInteger(row.sequence)&&row.sequence>0&&
    row.details&&typeof row.details==='object'&&!Array.isArray(row.details);
}
function createSystemLogger({root,runId=randomUUID(),processBootId=randomUUID(),processName='runtime',writerOptions={},hostRoot,profileRoot,appRoot=path.resolve(__dirname,'../../..'),buildId}){
  if(!path.isAbsolute(root)||!UUID.test(runId)||!UUID.test(processBootId)||!['host','runtime','worker','renderer'].includes(processName))throw Error('Invalid diagnostics configuration');
  const capture=require('../model-http.cjs').createModelCapture();
  const writer=new JsonlWriter({root,runId,processBootId,maxQueue:2048,maxLineBytes:MAX_LINE_BYTES,maxFileBytes:5*1024*1024,maxFiles:8,...writerOptions,validateRecord:validRecord});
  const als=new AsyncLocalStorage(),fallback=[],lifetime=Symbol('diagnostic-lifetime');
  const profileName=typeof profileRoot==='string'?path.normalize(profileRoot):null;
  const profileRef=profileName?createHash('sha256').update(process.platform==='win32'?profileName.replace(/[A-Z]/g,char=>char.toLowerCase()):profileName).digest('hex'):null;
  let sequence=0,closed=false,closePromise,historyFailures=0,retentionFailures=0,invalidEvents=0,emergencyFailures=0,redactedFields=0,debugUntil=0;
  const rejected=()=>{invalidEvents++;return {status:'rejected',persisted:Promise.resolve(false)};};
  function context(){
    const scope={...als.getStore()};
    if(scope[lifetime]&&!scope[lifetime].active){delete scope.traceId;delete scope.spanId;delete scope.parentSpanId;delete scope[lifetime];}
    return scope;
  }
  function capturedScope(scope){
    const value={...scope};
    if(value[lifetime]&&!value[lifetime].active){delete value.traceId;delete value.spanId;delete value.parentSpanId;}
    return safeScope(value);
  }
  function event(code,options={}){
    try{
      if(closed&&!options.final||!EVENT.test(code)||!IDENTIFIER.test(options.module||'system'))return rejected();
      const level=options.level||'info',status=options.status||'succeeded',category=options.category||'system';
      if(!LEVELS.has(level)||!STATUSES.has(status)||!CATEGORIES.has(category))return rejected();
      if((level==='debug'||level==='trace')&&Date.now()>=debugUntil)return {status:'disabled',persisted:Promise.resolve(false)};
      const clean=safeDetails(options.details),error=safeError(options.error,appRoot);
      if(typeof options.error?.message==='string'&&options.error.message)clean.redactedFields++;
      redactedFields+=clean.redactedFields;
      const row={format:'desket-diagnostics',schemaVersion:2,eventId:randomUUID(),utcTime:new Date().toISOString(),runId,processBootId,process:options.process==='renderer'?'renderer':processName,processId:process.pid,sequence:++sequence,monotonicMs:performance.now(),module:options.module||'system',code,level,status,category,...(options.detached?{}:safeScope(context())),...safeScope(options.scope),...safeScope({buildId}),...clean,...(error?{error}:{})};
      if(!UUID.test(buildId||''))delete row.buildId;
      if(options.emergency){
        const boot=randomUUID(),directory=path.join(root,'platform-diagnostics',runId+'-'+boot);
        for(let cursor=directory;;cursor=path.dirname(cursor)){
          try{if(fs.lstatSync(cursor).isSymbolicLink())throw Error('Unsafe diagnostic root');}catch(error){if(error.code!=='ENOENT')throw error;}
          const parent=path.dirname(cursor);if(parent===cursor)break;
        }
        fs.mkdirSync(directory,{recursive:true,mode:0o700});
        fs.writeFileSync(path.join(directory,'0.jsonl'),JSON.stringify({...row,processBootId:boot,sequence:1})+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
        return {status:'persisted',persisted:Promise.resolve(true)};
      }
      const receipt=writer.enqueue(row,{priority:level==='error'||level==='fatal'||status==='failed'});
      void receipt.persisted.then(ok=>{if(!ok){fallback.push(row);if(fallback.length>256)fallback.shift();}});
      return receipt;
    }catch{if(options?.emergency)emergencyFailures++;return rejected();}
  }
  function withScope(scope,fn){
    const inherited=context(),token=scope?.[lifetime]?.active?scope[lifetime]:inherited[lifetime];
    return als.run({...inherited,...capturedScope(scope),...(token?{[lifetime]:token}:{})},fn);
  }
  function child(scope){
    const captured={...context(),...safeScope(scope)};
    return Object.freeze({captureModel:capture.start,event:(code,options)=>withScope(captured,()=>event(code,options)),withScope:(extra,fn)=>withScope({...captured,...safeScope(extra)},fn),child:extra=>withScope(captured,()=>child(extra)),context:()=>capturedScope(captured)});
  }
  async function operation(module,name,fn,scope={}){
    const parent=context(),traceId=safeScope(scope).traceId||parent.traceId||randomUUID(),spanId=randomUUID();
    const token={active:true},next={...parent,...safeScope(scope),traceId,spanId,[lifetime]:token};
    if(parent.spanId&&(!scope.traceId||scope.traceId===parent.traceId))next.parentSpanId=parent.spanId;else delete next.parentSpanId;
    return als.run(next,async()=>{
      const started=performance.now();
      event('operation.started',{module,category:'action',status:'started',details:{operation:name}});
      try{
        const value=await fn();
        const failed=!!(value&&typeof value==='object'&&value.error),cancelled=!!(value&&typeof value==='object'&&value.cancelled);
        const incidentId=failed?newIncident():undefined;
        event('operation.finished',{module,category:failed?'error':'action',level:failed?'error':'info',status:failed?'failed':cancelled?'cancelled':'succeeded',scope:{incidentId},details:{operation:name,durationMs:Math.round(performance.now()-started),...(failed?{reason:'returned-error',errorCode:value.code}:{})}});
        return incidentId?{...value,incidentId}:value;
      }catch(error){
        const incidentId=INCIDENT.test(error?.incidentId||'')?error.incidentId:newIncident();
        event('operation.finished',{module,category:'error',level:'error',status:'failed',scope:{incidentId},details:{operation:name,durationMs:Math.round(performance.now()-started)},error});
        if(error&&typeof error==='object')try{error.incidentId=incidentId;}catch{}
        throw error;
      }finally{token.active=false;}
    });
  }
  async function files(includeHost=false){
    const found=[],bases=[{base:path.join(root,'platform-diagnostics'),host:false}];
    if(includeHost&&profileRef&&typeof hostRoot==='string'&&path.isAbsolute(hostRoot))bases.push({base:hostRoot,host:true});
    for(const {base,host} of bases){
    let directories;
    try{directories=await fs.promises.readdir(base,{withFileTypes:true});}catch(error){if(error.code!=='ENOENT')historyFailures++;continue;}
    for(const entry of directories){
      const match=DIRECTORY.exec(entry.name);
      if(!entry.isDirectory()||entry.isSymbolicLink()||!match||!UUID.test(match[1])||!UUID.test(match[2]))continue;
      const dir=path.join(base,entry.name);
      try{
        for(const file of await fs.promises.readdir(dir,{withFileTypes:true})){
          if(!file.isFile()||file.isSymbolicLink()||!/^\d+\.jsonl$/.test(file.name))continue;
          const location=path.join(dir,file.name),stat=await fs.promises.lstat(location);
          if(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=16*1024*1024)found.push({location,dir,runId:match[1],processBootId:match[2],bytes:stat.size,mtime:stat.mtimeMs,host});
        }
      }catch{historyFailures++;}
    }
    }
    return found;
  }
  async function scan(accept){
    await writer.flush();let corrupt=0;
    for(const file of await files(true)){
      try{
        const hostRows=[];
        const input=fs.createReadStream(file.location,{encoding:'utf8'}),lines=readline.createInterface({input,crlfDelay:Infinity});
        for await(const line of lines){
          if(!line)continue;
          if(Buffer.byteLength(line)>65536){corrupt++;continue;}
          try{
            const row=JSON.parse(line);
            if(!validRecord(row)&&!C.is('logEvent',row)){corrupt++;continue;}
            if(row.runId!==file.runId||row.processBootId!==file.processBootId){corrupt++;continue;}
            if(file.host)hostRows.push(row);else accept(row);
          }catch{corrupt++;}
        }
        if(file.host&&(file.runId===runId||hostRows.some(row=>row.profileRef===profileRef)))for(const row of hostRows)accept(row);
      }catch{historyFailures++;}
    }
    for(const row of fallback)accept(row);
    return corrupt;
  }
  function health(){return {...writer.health(),captureUntil:capture.active(),historyFailures,retentionFailures,invalidEvents,emergencyFailures,redactedFields,buffered:fallback.length,debugUntil:debugUntil>Date.now()?new Date(debugUntil).toISOString():null};}
  function setLevel(level){
    if(!['info','debug'].includes(level))throw Error('Invalid diagnostic level');
    debugUntil=level==='debug'?Date.now()+30*60*1000:0;
    event('diagnostics.level.changed',{module:'log',details:{result:level}});return {level,debugUntil:health().debugUntil};
  }
  function summarize(summaries,row){
    let item=summaries.get(row.runId);
    if(!item){item={runId:row.runId,startedAt:row.utcTime,lastAt:row.utcTime,errors:0,stopped:false,failed:false};summaries.set(row.runId,item);}
    if(row.utcTime<item.startedAt)item.startedAt=row.utcTime;if(row.utcTime>item.lastAt)item.lastAt=row.utcTime;
    if(row.level==='error'||row.level==='fatal')item.errors++;
    if(['runtime.stopped','platform.stopped','host.stopped','host.restarting'].includes(row.code))item.stopped=true;
    if(['host.failed','host.panicked','host.worker.panicked','native.render.panicked','runtime.uncaught-exception','runtime.unhandled-rejection','runtime.start-failed','platform.start.failed'].includes(row.code)||row.code==='runtime.stopped'&&row.status==='failed')item.failed=true;
  }
  function sortedRuns(summaries){return [...summaries.values()].map(item=>({...item,outcome:item.failed?'failed':item.stopped?'completed':item.runId===runId?'running':'interrupted'})).sort((a,b)=>b.lastAt.localeCompare(a.lastAt));}
  async function query(filter={},options={}){
    const {limit=200,before,runId:run,traceId,incidentId,instanceId,characterId,packageId,level,module,code,from,to}=filter;
    if(!Number.isInteger(limit)||limit<1||limit>1000||run&&!UUID.test(run)||traceId&&!UUID.test(traceId)||incidentId&&!INCIDENT.test(incidentId)||instanceId&&!UUID.test(instanceId)||characterId&&!IDENTIFIER.test(characterId)||packageId&&!IDENTIFIER.test(packageId)||level&&!LEVELS.has(level)||module&&!IDENTIFIER.test(module)||code&&!EVENT.test(code)||[from,to].some(value=>value!==undefined&&!Number.isFinite(Date.parse(value))))throw Error('Invalid diagnostic query');
    let cursor;
    if(before){try{if(typeof before!=='string'||before.length>512)throw Error();cursor=JSON.parse(Buffer.from(before,'base64url').toString('utf8'));if(!Array.isArray(cursor)||cursor.length!==4||!Number.isFinite(Date.parse(cursor[0]))||!UUID.test(cursor[1])||!Number.isSafeInteger(cursor[2])||cursor[2]<0||!UUID.test(cursor[3]))throw Error();}catch{throw Error('Invalid diagnostic cursor');}}
    const rows=[],summaries=new Map(),incidents=[],historicalGaps=new Map();let matches=0;
    const compare=compareEvents,cursorEvent=cursor&&{utcTime:cursor[0],processBootId:cursor[1],sequence:cursor[2],eventId:cursor[3]};
    const fromTime=from?new Date(from).toISOString():null,toTime=to?new Date(to).toISOString():null;
    function retain(row){
      if(rows.length<limit){
        rows.push(row);let index=rows.length-1;
        while(index>0){const parent=Math.floor((index-1)/2);if(compare(rows[parent],rows[index])<=0)break;[rows[parent],rows[index]]=[rows[index],rows[parent]];index=parent;}
      }else if(compare(row,rows[0])>0){
        rows[0]=row;let index=0;
        while(true){const left=index*2+1,right=left+1;let smallest=index;if(left<rows.length&&compare(rows[left],rows[smallest])<0)smallest=left;if(right<rows.length&&compare(rows[right],rows[smallest])<0)smallest=right;if(smallest===index)break;[rows[index],rows[smallest]]=[rows[smallest],rows[index]];index=smallest;}
      }
    }
    const corrupt=await scan(row=>{
      if(row.code==='runtime.stopped'||row.code==='log.closed'){
        const missing=historicalGaps.get(row.runId)||new Set();
        if(row.details?.droppedCount)missing.add('previous-dropped');
        if(row.details?.writeFailureCount)missing.add('previous-write-failures');
        if(row.details?.evictedCount)missing.add('previous-rotation');
        historicalGaps.set(row.runId,missing);
      }
      if(options.overview){
        summarize(summaries,row);
        if(row.incidentId){const previous=incidents.findIndex(item=>item.incidentId===row.incidentId);if(previous<0||compare(row,incidents[previous])>0){if(previous>=0)incidents.splice(previous,1);incidents.push(row);incidents.sort((a,b)=>compare(b,a));if(incidents.length>30)incidents.pop();}}
      }
      if(run&&row.runId!==run||traceId&&row.traceId!==traceId||incidentId&&row.incidentId!==incidentId||instanceId&&row.instanceId!==instanceId||characterId&&row.characterId!==characterId||packageId&&row.packageId!==packageId||level&&row.level!==level||module&&row.module!==module||code&&row.code!==code||fromTime&&row.utcTime<fromTime||toTime&&row.utcTime>toTime||cursorEvent&&compare(row,cursorEvent)>=0)return;
      matches++;retain(row);
    });
    rows.sort((a,b)=>compare(b,a));const last=rows.at(-1),next=matches>limit&&last?Buffer.from(JSON.stringify([last.utcTime,last.processBootId,eventSequence(last),last.eventId])).toString('base64url'):null;
    const state=health(),gaps=[];
    for(const key of ['dropped','writeFailures','historyFailures','retentionFailures','invalidEvents','emergencyFailures'])if(state[key])gaps.push(key);
    if(corrupt)gaps.push('corrupt');
    for(const id of new Set(run?[run]:rows.map(row=>row.runId)))for(const gap of historicalGaps.get(id)||[])if(!gaps.includes(gap))gaps.push(gap);
    return {events:rows,next,health:state,gaps,corrupt,...(options.overview?{overview:{runId,runs:sortedRuns(summaries),incidents,health:state,gaps}}:{})};
  }
  async function runs(){
    const summaries=new Map();
    await scan(row=>summarize(summaries,row));return sortedRuns(summaries);
  }
  async function prune(){
    const all=await files(),groups=new Map();
    for(const file of all){let group=groups.get(file.dir);if(!group){group={files:[],bytes:0,mtime:0,runId:file.runId};groups.set(file.dir,group);}group.files.push(file);group.bytes+=file.bytes;group.mtime=Math.max(group.mtime,file.mtime);}
    let total=all.reduce((sum,file)=>sum+file.bytes,0);
    for(const group of [...groups.values()].sort((a,b)=>a.mtime-b.mtime)){
      if(group.runId===runId||Date.now()-group.mtime<=MAX_AGE_MS&&total<=MAX_HISTORY_BYTES)continue;
      try{
        const file=group.files.sort((a,b)=>a.location.localeCompare(b.location,undefined,{numeric:true}))[0],handle=await fs.promises.open(file.location,'r');
        let first;try{const buffer=Buffer.alloc(Math.min(file.bytes,65536)),read=await handle.read(buffer,0,buffer.length,0);first=JSON.parse(buffer.subarray(0,read.bytesRead).toString('utf8').split('\n')[0]);}finally{await handle.close();}
        if(!validRecord(first)||first.runId!==file.runId||first.processBootId!==file.processBootId||!Number.isSafeInteger(first.processId)||first.processId<1)continue;
        try{process.kill(first.processId,0);continue;}catch(error){if(error.code!=='ESRCH')continue;}
      }catch{retentionFailures++;continue;}
      try{for(const file of group.files){const stat=await fs.promises.lstat(file.location);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Invalid log file');await fs.promises.unlink(file.location);total-=file.bytes;}await fs.promises.rmdir(group.files[0].dir).catch(()=>{});}catch{retentionFailures++;}
    }
  }
  async function clearHistory({runId:requestedRun}={}){
    if(requestedRun&&!UUID.test(requestedRun))throw Error('Invalid diagnostic run');
    const all=await files(true),groups=new Map();
    for(const file of all){
      if(file.runId===runId||requestedRun&&file.runId!==requestedRun)continue;
      const group=groups.get(file.dir)||{files:[],host:file.host};group.files.push(file);groups.set(file.dir,group);
    }
    let deleted=0,skipped=0,failed=0;
    for(const group of groups.values()){
      try{
        const first=group.files.sort((a,b)=>a.location.localeCompare(b.location,undefined,{numeric:true}))[0],handle=await fs.promises.open(first.location,'r');
        let rows;try{const buffer=Buffer.alloc(Math.min(first.bytes,65536)),read=await handle.read(buffer,0,buffer.length,0);rows=buffer.subarray(0,read.bytesRead).toString('utf8').split('\n').filter(Boolean).slice(0,20).map(line=>{try{return JSON.parse(line);}catch{return null;}});}finally{await handle.close();}
        const owned=rows.filter(row=>validRecord(row)&&row.runId===first.runId&&row.processBootId===first.processBootId);
        if(!owned.length||group.host&&!owned.some(row=>row.profileRef===profileRef)){skipped++;continue;}
        const pid=owned.find(row=>Number.isSafeInteger(row.processId))?.processId;
        if(!pid){skipped++;continue;}
        try{process.kill(pid,0);skipped++;continue;}catch(error){if(error.code!=='ESRCH'){skipped++;continue;}}
        for(const file of group.files){const stat=await fs.promises.lstat(file.location);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Invalid log file');await fs.promises.unlink(file.location);}
        await fs.promises.rmdir(first.dir).catch(()=>{});deleted++;
      }catch{failed++;}
    }
    event('diagnostics.history.cleared',{module:'log',category:'action',details:{count:deleted}});
    return {deleted,skipped,failed};
  }
  function close({exitCode=0,restarting=false}={}){
    if(closePromise)return closePromise;
    capture.clear();closed=true;closePromise=(async()=>{await writer.flush();const state=writer.health();
      const failed=exitCode!==0&&!restarting;
      event('runtime.stopped',{module:'system',level:failed?'error':'info',status:failed?'failed':'stopped',final:true,details:{exitCode,result:restarting?'restarting':failed?'failed':'completed',droppedCount:state.dropped,writeFailureCount:state.writeFailures,evictedCount:state.evicted}});
      return writer.close();})();return closePromise;
  }
  function log(level,module,code,details={},error){
    const status=level==='error'||level==='fatal'?'failed':'succeeded';
    return event(code,{module,level,status,category:level==='error'||level==='fatal'?'error':'system',details,error});
  }
  const trace=(module,code,details={},error)=>log('trace',module,code,details,error);
  const debug=(module,code,details={},error)=>log('debug',module,code,details,error);
  const info=(module,code,details={},error)=>log('info',module,code,details,error);
  const warn=(module,code,details={},error)=>log('warn',module,code,details,error);
  const error=(module,code,details={},cause)=>log('error',module,code,details,cause);
  const fatal=(module,code,details={},cause)=>log('fatal',module,code,details,cause);
  void prune().catch(()=>{retentionFailures++;});
  return Object.freeze({captureModel:capture.start,readCapture:capture.read,readCaptureAttempt:capture.readAttempt,captureStatus:capture.status,setCapture:enabled=>closed?{until:0,batchId:null,active:false}:capture.set(enabled),event,trace,debug,info,warn,error,fatal,log,emergency:(code,options)=>event(code,{...options,emergency:true}),operation,withScope,child,context,query,runs,health,setLevel,clearHistory,flush:()=>writer.flush(),close,runId,processBootId});
}
module.exports={createSystemLogger,validRecord,safeScope,safeDetails,safeError,safeResource,fileHash,compareEvents};
