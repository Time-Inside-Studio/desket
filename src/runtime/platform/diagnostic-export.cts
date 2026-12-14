// @ts-nocheck — Runtime modules use CommonJS contracts.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pipeline}=require('node:stream/promises');
const {safeScope,safeDetails,compareEvents}=require('./system-logger.cjs');

function exportedEvents(events){
  const identities={instanceId:new Map(),profileId:new Map()};
  return events.map(row=>{
    const event={};
    for(const key of ['format','eventId','utcTime','runId','processBootId','process','module','code','level','status','category'])if(typeof row[key]==='string'&&row[key].length<=128)event[key]=row[key];
    if(row.format==='pet-platform-diagnostics'&&['none','user-request','scope-stopped','validation','io','timeout','exception'].includes(row.reasonCode))event.reasonCode=row.reasonCode;
    for(const key of ['schemaVersion','sequence','producerSequence','receiverSequence','monotonicMs','epoch','redactedFields'])if(typeof row[key]==='number'&&Number.isFinite(row[key])&&row[key]>=0&&row[key]<=Number.MAX_SAFE_INTEGER)event[key]=row[key];
    const scope=safeScope(row);
    for(const key of ['instanceId','profileId'])if(scope[key]){
      const known=identities[key];if(!known.has(scope[key]))known.set(scope[key],`${key==='instanceId'?'instance':'profile'}-${known.size+1}`);
      scope[key]=known.get(scope[key]);
    }
    Object.assign(event,scope,{details:safeDetails(row.details).details});
    if(row.error&&typeof row.error==='object'){
      const error={};
      if(typeof row.error.code==='string'&&/^(?:[A-Z][A-Z0-9_]{1,39}|[a-z][a-z0-9-]{1,79})$/.test(row.error.code))error.code=row.error.code;
      if(typeof row.error.type==='string'&&/^(?:Error|[A-Za-z][A-Za-z0-9]{0,39}(?:Error|Exception))$/.test(row.error.type))error.type=row.error.type;
      if(Array.isArray(row.error.stack))error.stack=row.error.stack.filter(frame=>typeof frame==='string'&&/^<APP>\/(?:dist|src)\/(?:runtime|host|desktop|renderer)\/[A-Za-z0-9_./-]+\.(?:cjs|js|cts|ts|tsx):\d+:\d+$/.test(frame)).slice(0,20);
      if(typeof row.error.fileHash==='string'&&/^[a-f0-9]{64}$/.test(row.error.fileHash))error.fileHash=row.error.fileHash;
      if(error.type==='ReferenceError'&&typeof row.error.reference==='string'&&/^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(row.error.reference))error.reference=row.error.reference;
      if(Object.keys(error).length)event.error=error;
    }
    return event;
  });
}
async function prepareExport(logger,filter={}){
  if(!filter||typeof filter!=='object'||Array.isArray(filter))throw Error('Invalid diagnostic export');
  const {incidentId,traceId,runId,from,to,module,level,code,characterId,packageId,instanceId}=filter;
  if(Object.keys(filter).some(key=>!['incidentId','traceId','runId','from','to','module','level','code','characterId','packageId','instanceId'].includes(key)))throw Error('Invalid diagnostic export');
  let selectedTrace=traceId,incident;
  if(incidentId){
    const selected=await logger.query({incidentId,limit:1});incident=selected.events[0];
    if(!incident)throw Error('Diagnostic incident unavailable');
    selectedTrace=incident.traceId;
  }
  const primary=await logger.query({...(!selectedTrace&&!runId&&!from&&!to&&!module&&!level&&!code&&!characterId&&!packageId&&!instanceId?{runId:logger.runId}:{}),...(runId?{runId}:{}),...(selectedTrace?{traceId:selectedTrace}:{}),...(from?{from}:{}),...(to?{to}:{}),...(module?{module}:{}),...(level?{level}:{}),...(code?{code}:{}),...(characterId?{characterId}:{}),...(packageId?{packageId}:{}),...(instanceId?{instanceId}:{}),limit:1000});
  let context={events:[],gaps:[],next:null};
  if(incident){
    const time=Date.parse(incident.utcTime);
    context=await logger.query({runId:incident.runId,from:new Date(time-120000).toISOString(),to:new Date(time+120000).toISOString(),limit:500});
  }
  const unique=new Map([...primary.events,...context.events].map(event=>[event.eventId,event]));
  const raw=[...unique.values()].sort(compareEvents);
  const gaps=[...new Set([...primary.gaps,...context.gaps,...(primary.next||context.next?['truncated']:[])])];
  return {createdAt:new Date().toISOString(),incidentId:incidentId||null,traceId:selectedTrace||null,events:exportedEvents(raw),gaps,health:primary.health};
}
async function writeExport(file,report,{version='unknown'}={}){
  if(typeof file!=='string'||!path.isAbsolute(file)||!report||!Array.isArray(report.events))throw Error('Invalid diagnostic export destination');
  const {ZipFile}=require('yazl'),zip=new ZipFile();
  const summary=['Desket diagnostics',`Created: ${report.createdAt}`,`Incident: ${report.incidentId||'none'}`,`Trace: ${report.traceId||'none'}`,`Events: ${report.events.length}`,`Evidence gaps: ${report.gaps.join(', ')||'none'}`,'',...report.events.filter(row=>row.status==='failed'||row.status==='rejected').slice(-30).map(row=>`${row.utcTime} ${row.module} ${row.code} ${row.error?.code||row.details?.reason||''}`)].join('\n')+'\n';
  const environment={appVersion:version,platform:process.platform,architecture:process.arch,release:os.release()};
  const manifest={format:'desket-diagnostics-export',version:1,createdAt:report.createdAt,incidentId:report.incidentId,traceId:report.traceId,eventCount:report.events.length,gaps:report.gaps};
  zip.addBuffer(Buffer.from(summary,'utf8'),'summary.txt');
  zip.addBuffer(Buffer.from(JSON.stringify(environment,null,2)+'\n','utf8'),'environment.json');
  zip.addBuffer(Buffer.from(report.events.map(row=>JSON.stringify(row)).join('\n')+'\n','utf8'),'events.jsonl');
  zip.addBuffer(Buffer.from(JSON.stringify(report.health,null,2)+'\n','utf8'),'health.json');
  zip.addBuffer(Buffer.from(JSON.stringify(manifest,null,2)+'\n','utf8'),'manifest.json');
  const handle=await fs.promises.open(file,'wx',0o600);
  try{const output=handle.createWriteStream();zip.end();await pipeline(zip.outputStream,output);}
  catch(error){await handle.close().catch(()=>{});throw error;}
  return {ok:true,count:report.events.length,gaps:report.gaps};
}
module.exports={prepareExport,writeExport,exportedEvents};
