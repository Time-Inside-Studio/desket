// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {AsyncLocalStorage}=require('node:async_hooks'),{randomUUID}=require('node:crypto'),{performance}=require('node:perf_hooks');
const C=require('./contracts.cjs'),{JsonlWriter}=require('./jsonl-writer.cjs');
const events=C.logCatalog;
const detailSchema=C.schemas.logEvent.properties.details.properties;
function safeDetails(input){
  const details={};let redactedFields=0,visited=0;
  if(input&&typeof input==='object')for(const key in input){
    if(!Object.hasOwn(input,key))continue;if(++visited>32){redactedFields++;break;}
    const value=input[key],type=detailSchema[key]?.type;
    if(Object.hasOwn(detailSchema,key)&&((type==='boolean'&&typeof value==='boolean')||(type==='number'&&typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=Number.MAX_SAFE_INTEGER)))details[key]=value;
    else redactedFields++;
  }
  return {details,redactedFields};
}
function createDiagnostics({root,runId=randomUUID(),processBootId=randomUUID(),writerOptions={}}){
  // IDs and destination are host-owned, never accepted from a plugin event body.
  const writer=new JsonlWriter({...writerOptions,root,runId,processBootId}),als=new AsyncLocalStorage();
  let sequence=0,epoch=0,invalid=0,stale=0,redacted=0,afterCloseRejected=0,duringClearRejected=0,closing=false,closePromise,clearPromise;
  const declined=status=>({status,persisted:Promise.resolve(false)});
  function emit(scope,boundEpoch,code,input={}){
    if(closing){afterCloseRejected++;return declined('closed');}
    const inherited=als.getStore();if(boundEpoch!==undefined&&boundEpoch!==epoch||inherited&&inherited.epoch!==epoch){stale++;return declined('stale');}
    if(clearPromise){duringClearRejected++;return declined('clearing');}
    if(!Object.hasOwn(events,code)||!input||typeof input!=='object'){invalid++;return declined('rejected');}
    const [module,level,status]=events[code],clean=safeDetails(input.details),n=++sequence;
    const record={format:'pet-platform-diagnostics',schemaVersion:1,eventId:randomUUID(),code,utcTime:new Date().toISOString(),runId,processBootId,producerSequence:n,receiverSequence:n,monotonicMs:performance.now(),epoch,module,level,status,reasonCode:input.reasonCode??'none',...inherited?.scope,...scope,...clean};
    if(!C.is('logEvent',record)){invalid++;return declined('rejected');}
    redacted+=clean.redactedFields;return writer.enqueue(record);
  }
  function scoped(scope={},boundEpoch){
    C.assert('logScope',scope);const snapshot=Object.freeze({...scope});
    return Object.freeze({
      emit:(code,input)=>emit(snapshot,boundEpoch,code,input),
      child:extra=>{C.assert('logScope',extra);return scoped({...snapshot,...extra},boundEpoch??als.getStore()?.epoch??epoch);},
      withScope:(extra,fn)=>{C.assert('logScope',extra);return als.run({scope:{...als.getStore()?.scope,...snapshot,...extra},epoch:boundEpoch??als.getStore()?.epoch??epoch},fn);}
    });
  }
  const health=()=>({...writer.health(),invalid,stale,redactedFields:redacted,afterCloseRejected,duringClearRejected,epoch});
  const logger=scoped();
  return Object.freeze({...logger,health,flush:()=>writer.flush(),
    clear:()=>{
      if(closing)return Promise.resolve({ok:false,reasonCode:'closed'});if(clearPromise)return clearPromise;
      epoch++;clearPromise=writer.clear().then(result=>{clearPromise=null;if(result.ok)emit({},undefined,'log.cleared');return result;},()=>{clearPromise=null;return {ok:false,reasonCode:'io'};});return clearPromise;
    },
    close:()=>{
      if(closePromise)return closePromise;closing=true;
      closePromise=(async()=>{if(clearPromise)await clearPromise;
        const [module,level,status]=events['log.closed'],n=++sequence;
        await writer.flush();const h=health();
        const receipt=writer.enqueue({format:'pet-platform-diagnostics',schemaVersion:1,eventId:randomUUID(),code:'log.closed',utcTime:new Date().toISOString(),runId,processBootId,producerSequence:n,receiverSequence:n,monotonicMs:performance.now(),epoch,module,level,status,reasonCode:'none',details:{droppedCount:h.dropped,writeFailureCount:h.writeFailures,persistedCount:h.persisted,rejectedCount:h.invalid+h.stale+h.afterCloseRejected+h.duringClearRejected,evictedCount:h.evicted,clearCount:h.cleared},redactedFields:0});
        await receipt.persisted;await writer.close();return health();})();return closePromise;
    },
    query:async(filter={})=>{
      const {limit=200,code,level,module,from,to,...scope}=filter;C.assert('logScope',scope);
      if(!Number.isInteger(limit)||limit<1||limit>1000||code!==undefined&&!Object.hasOwn(events,code)||level!==undefined&&!['info','warn','error'].includes(level)||module!==undefined&&!['platform','instance','package','storage','task','plugin','log'].includes(module)||[from,to].some(t=>t!==undefined&&(typeof t!=='string'||!Number.isFinite(Date.parse(t)))))throw Error('Invalid diagnostic query');
      const read=await writer.read(),all=read.events.filter(row=>(!code||row.code===code)&&(!level||row.level===level)&&(!module||row.module===module)&&(!from||row.utcTime>=new Date(from).toISOString())&&(!to||row.utcTime<=new Date(to).toISOString())&&Object.entries(scope).every(([key,value])=>row[key]===value));
      const gaps=[];const h=health();
      for(const key of ['dropped','writeFailures','queryFailures','clearFailures','closeFailures','evicted','cleared','invalid','stale'])if(h[key])gaps.push(key);
      if(read.corrupt)gaps.push('corrupt');if(all.length>limit)gaps.push('truncated');if(!all.length)gaps.push('no-evidence');
      return {format:'pet-platform-diagnostics',schemaVersion:1,events:all.slice(-limit),health:h,gaps};
    }
  });
}
// Completeness of selected facts only. This is not proof of UI or task behavior.
function checkEvidence(query,{requiredCodes,applicable=true}={}){
  if(!Array.isArray(requiredCodes)||!requiredCodes.length||requiredCodes.some(code=>!Object.hasOwn(events,code)))throw Error('Explicit evidence requirements required');
  const base={ruleVersion:1,evidenceIds:query.events.map(row=>row.eventId),missing:requiredCodes.filter(code=>!query.events.some(row=>row.code===code))};
  if(!applicable)return {...base,status:'not_applicable'};
  if(query.events.some(row=>row.status==='failed'))return {...base,status:'fail'};
  if(base.missing.length||query.gaps.length)return {...base,status:'inconclusive'};
  return {...base,status:'pass'};
}
module.exports={createDiagnostics,checkEvidence,events,safeDetails};
