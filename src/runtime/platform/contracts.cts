// M0 wire contracts. These schemas are independent of legacy save schemas.
const {createLazyValidators}=require('./lazy-validators.cjs');
const text=n=>({type:'string',minLength:1,maxCodeUnits:n});
const uuid={...text(36),pattern:'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'};
const name={...text(100),pattern:'^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$'};
const version={...text(80),pattern:'^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)(?:\\.(?:0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?$'};
const code={...text(64),pattern:'^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$'};
const integer={type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER};
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const choice=values=>({enum:values});
const logCatalog={
  'platform.started':['platform','info','succeeded'],'platform.stopped':['platform','info','stopped'],
  'instance.starting':['instance','info','started'],'instance.ready':['instance','info','succeeded'],'instance.stopped':['instance','info','stopped'],'instance.failed':['instance','error','failed'],
  'package.validated':['package','info','succeeded'],'package.rejected':['package','warn','rejected'],
  'storage.saved':['storage','info','succeeded'],'storage.failed':['storage','error','failed'],
  'task.started':['task','info','started'],'task.completed':['task','info','succeeded'],'task.cancelled':['task','info','cancelled'],
  'plugin.started':['plugin','info','started'],'plugin.stopped':['plugin','info','stopped'],'plugin.failed':['plugin','error','failed'],
  'log.cleared':['log','info','succeeded'],'log.closed':['log','info','stopped']
};
const target={oneOf:['instanceId','worldId'].map(key=>obj({[key]:uuid}))};
const scope={characterId:name,profileId:uuid,instanceId:uuid,worldId:uuid,pluginId:name,traceId:uuid,spanId:uuid};
const counters=Object.fromEntries(['count','bytes','durationMs','revision','attempt','timeoutMs','queueDepth','droppedCount','writeFailureCount','persistedCount','rejectedCount','evictedCount','clearCount'].map(key=>[key,{type:'number',minimum:0,maximum:Number.MAX_SAFE_INTEGER}]));
const details={...counters,saved:{type:'boolean'},released:{type:'boolean'},complete:{type:'boolean'}};
const schemas: Record<string,object>={
  uuid,name,version,
  pack:obj({schemaVersion:{const:1},characterId:name,packageVersion:version}),
  profile:obj({schemaVersion:{const:1},profileId:uuid,characterId:name}),
  instance:obj({schemaVersion:{const:1},instanceId:uuid,profileId:uuid,worldId:uuid,characterId:name,packageVersion:version}),
  world:obj({schemaVersion:{const:1},worldId:uuid}),
  manifest:obj({packageFormatVersion:{const:1},packageType:choice(['character','asset-extension','function-plugin','engine-update']),packageId:name,version,
    compatibility:obj({engine:obj({minVersion:version,maxExclusiveVersion:version}),pluginApiVersion:{const:1}},['engine']),
    fileIndex:obj({path:{const:'files.json'},sha256:{type:'string',pattern:'^[a-f0-9]{64}$'}}),
    platform:choice(['win32']),arch:choice(['x64','arm64'])},['packageFormatVersion','packageType','packageId','version','compatibility','fileIndex']),
  fileIndex:{type:'array',minItems:1,maxItems:10000,items:obj({path:text(240),bytes:integer,sha256:{type:'string',pattern:'^[a-f0-9]{64}$'}})},
  signature:obj({schemaVersion:{const:1},algorithm:{const:'ed25519'},keyId:name,signature:{type:'string',pattern:'^[A-Za-z0-9+/]{86}==$'}}),
  command:obj({schemaVersion:{const:1},commandId:uuid,code,target,requester:{oneOf:[obj({kind:{const:'core'},runId:uuid}),obj({kind:{const:'plugin'},pluginId:name,runId:uuid})]},expectedRevision:integer}),
  result:obj({schemaVersion:{const:1},commandId:uuid,status:choice(['accepted','rejected','failed','cancelled']),reasonCode:code,revision:integer}),
  event:obj({schemaVersion:{const:1},eventId:uuid,code,target,revision:integer,commandId:uuid},['schemaVersion','eventId','code','target','revision'])
};
schemas.logScope=obj(scope,[]);
schemas.logEvent=obj({format:{const:'pet-platform-diagnostics'},schemaVersion:{const:1},eventId:uuid,code:choice(Object.keys(logCatalog)),utcTime:{...text(24),pattern:'^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$'},runId:uuid,processBootId:uuid,
  producerSequence:integer,receiverSequence:integer,monotonicMs:{type:'number',minimum:0},epoch:integer,
  module:choice(['platform','instance','package','storage','task','plugin','log']),level:choice(['info','warn','error']),status:choice(['started','succeeded','rejected','failed','cancelled','stopped']),reasonCode:choice(['none','user-request','scope-stopped','validation','io','timeout','exception']),
  ...scope,details:obj(details,[]),redactedFields:integer},['format','schemaVersion','eventId','code','utcTime','runId','processBootId','producerSequence','receiverSequence','monotonicMs','epoch','module','level','status','reasonCode','details','redactedFields']);
const validators=createLazyValidators(schemas,()=>{
  const Ajv=require('ajv'),ajv=new Ajv({strict:true,allErrors:true,ownProperties:true});
  ajv.addKeyword({keyword:'maxCodeUnits',type:'string',schemaType:'number',validate:(n,s)=>s.length<=n});
  return ajv;
});
function is(kind,value){if(!Object.hasOwn(validators,kind))throw Error('Unknown platform schema');return validators[kind](value);}
function assert(kind,value){if(!is(kind,value)){throw Object.assign(Error('Invalid platform contract'),{code:'INVALID_CONTRACT',schema:kind});}return value;}
function compare(a,b){
  assert('version',a);assert('version',b);
  const parse=s=>{const raw=s.split('+')[0],dash=raw.indexOf('-'),main=dash<0?raw:raw.slice(0,dash);return {main:main.split('.').map(BigInt),pre:dash<0?null:raw.slice(dash+1).split('.')};};
  const x=parse(a),y=parse(b);
  for(let i=0;i<3;i++)if(x.main[i]!==y.main[i])return x.main[i]<y.main[i]?-1:1;
  if(!x.pre||!y.pre)return x.pre===y.pre?0:x.pre?-1:1;
  for(let i=0;i<Math.max(x.pre.length,y.pre.length);i++){
    const p=x.pre[i],q=y.pre[i];if(p===q)continue;if(p===undefined)return -1;if(q===undefined)return 1;
    const pn=/^\d+$/.test(p),qn=/^\d+$/.test(q);
    if(pn&&qn)return BigInt(p)<BigInt(q)?-1:1;
    if(pn!==qn)return pn?-1:1;return p<q?-1:1;
  }return 0;
}
function compatibility(manifest,{engineVersion,pluginApiVersion=1,platform=process.platform,arch=process.arch}:{engineVersion?:string;pluginApiVersion?:number;platform?:string;arch?:string}={}){
  assert('manifest',manifest);assert('version',engineVersion);
  const range=manifest.compatibility.engine;
  const reasonCode=compare(range.minVersion,range.maxExclusiveVersion)>=0?'invalid-version-range':
    compare(engineVersion,range.minVersion)<0||compare(engineVersion,range.maxExclusiveVersion)>=0?'engine-version':
    manifest.compatibility.pluginApiVersion!==undefined&&manifest.compatibility.pluginApiVersion!==pluginApiVersion?'plugin-api':
    manifest.platform&&manifest.platform!==platform?'platform':manifest.arch&&manifest.arch!==arch?'arch':'compatible';
  return Object.freeze({status:reasonCode==='compatible'?'accepted':'rejected',reasonCode});
}
function validateIndex(index,{maxBytes=512*1024*1024}={}){
  assert('fileIndex',index);if(!Number.isSafeInteger(maxBytes)||maxBytes<0)throw Error('Invalid index byte limit');const seen=new Set();let bytes=0;
  for(const row of index){
    const parts=row.path.split('/'),key=row.path.toLowerCase();
    if(parts[0]!=='payload'||parts.length<2||parts.some(p=>!p||p==='.'||p==='..'||/[\\:<>"|?*\u0000-\u001f]/.test(p)||/[. ]$/.test(p)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p))||seen.has(key))return {status:'rejected',reasonCode:'index-path'};
    seen.add(key);bytes+=row.bytes;if(!Number.isSafeInteger(bytes)||bytes>maxBytes)return {status:'rejected',reasonCode:'index-size'};
  }
  return {status:'accepted',reasonCode:'index-valid',files:index.length,bytes};
}
function freeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
freeze(schemas);freeze(logCatalog);
module.exports={schemas,logCatalog,is,assert,compare,compatibility,validateIndex,freeze};
