// P0 candidate contract. Not connected to installation or the trusted PluginHost.
const crypto=require('node:crypto'),C=require('./contracts.cjs');
const {createLazyValidators}=require('./lazy-validators.cjs');
const {strictJSON}=require('./update-contract.cjs');
const SDK_VERSION='0.1.0',PROTOCOL=1;
const LIMITS=C.freeze({wireBytes:16384,metadataBytes:65536,archiveBytes:64*1024**2,payloadBytes:128*1024**2,fileBytes:16*1024**2,files:512,inflight:4,requestsPerSecond:32,requestHistory:128,timeoutMs:1500,dependencies:32,candidates:128,solverSteps:10000});
const string=maxLength=>({type:'string',minLength:1,maxLength});
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const list=(items,maxItems)=>({type:'array',items,maxItems});
const name=C.schemas.name,version=C.schemas.version;
const range=obj({minVersion:version,maxExclusiveVersion:version});
const permissions=['state.read','storage.read','storage.write','ui.contribute','network.request'];
const permission=obj({id:{enum:permissions},required:{type:'boolean'},purpose:string(300),scope:{enum:['plugin','character','profile','world']},origins:list(string(200),16)},['id','required','purpose','scope']);
const dependency=obj({id:name,range,optional:{type:'boolean'},allowPrerelease:{type:'boolean'}},['id','range','optional']);
const contribution=obj({id:name,kind:{enum:['command','menu','settings']},title:string(80),command:name},['id','kind','title']);
const digest={type:'string',pattern:'^[a-f0-9]{64}$'};
const requestId={type:'string',pattern:'^[a-zA-Z0-9-]{1,64}$'};
const request=(method,args)=>obj({protocol:{const:PROTOCOL},requestId,method:{const:method},args});
const schemas={
  manifest:obj({packageFormatVersion:{const:2},packageType:{const:'function-plugin'},packageId:name,publisherId:name,version,
    displayName:string(80),description:string(1000),license:string(200),noticeFile:{const:'payload/NOTICE.txt'},platform:{const:'win32'},arch:{enum:['any','x64','arm64']},
    sdkApi:range,host:range,entrypoint:{const:'payload/main.js'},fileIndex:obj({path:{const:'files.json'},sha256:digest}),
    dependencies:list(dependency,LIMITS.dependencies),permissions:list(permission,16),contributions:list(contribution,64),
    data:obj({readMin:{type:'integer',minimum:1},readMax:{type:'integer',minimum:1},write:{type:'integer',minimum:1},migration:{const:'none'}})}),
  request:{oneOf:[request('capabilities.get',obj({})),request('state.read',obj({target:string(100)}))]}
};
const validators=createLazyValidators(schemas,()=>{
  const Ajv=require('ajv'),ajv=new Ajv({strict:true,allErrors:false,ownProperties:true});
  ajv.addKeyword({keyword:'maxCodeUnits',type:'string',schemaType:'number',validate:(n,s)=>s.length<=n});
  return ajv;
});
function fault(code){return Object.assign(Error(code),{code});}
function need(value,code){if(!value)throw fault(code);}
function parse(bytes,maxBytes=LIMITS.metadataBytes){
  need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=maxBytes,'LIMIT_EXCEEDED');
  try{return strictJSON(bytes);}catch{throw fault('INVALID_JSON');}
}
function assert(kind,value){need(Object.hasOwn(validators,kind)&&validators[kind](value),'INVALID_CONTRACT');return value;}
function validRange(value){return C.compare(value.minVersion,value.maxExclusiveVersion)<0;}
function includes(value,range){return C.compare(value,range.minVersion)>=0&&C.compare(value,range.maxExclusiveVersion)<0;}
function validateManifest(value){
  assert('manifest',value);need(validRange(value.sdkApi)&&validRange(value.host),'INVALID_RANGE');
  const ids=new Set();
  for(const d of value.dependencies){need(d.id!==value.packageId&&!ids.has(d.id)&&validRange(d.range),'INVALID_DEPENDENCY');ids.add(d.id);}
  const grants=new Set();
  for(const p of value.permissions){
    need(!grants.has(p.id),'INVALID_PERMISSION');grants.add(p.id);
    if(p.id==='network.request'){
      need(p.scope==='plugin'&&p.origins?.length>0&&new Set(p.origins).size===p.origins.length,'INVALID_PERMISSION');
      for(const origin of p.origins){let u;try{u=new URL(origin);}catch{throw fault('INVALID_ORIGIN');}
        need(u.protocol==='https:'&&u.origin===origin&&!u.username&&!u.password&&!u.hostname.includes('*'),'INVALID_ORIGIN');}
    }else need(p.origins===undefined,'INVALID_PERMISSION');
    if(['storage.read','storage.write','ui.contribute'].includes(p.id))need(p.scope==='plugin','INVALID_PERMISSION');
    if(p.id==='state.read')need(['character','profile','world'].includes(p.scope),'INVALID_PERMISSION');
  }
  const contributed=new Map();
  for(const c of value.contributions){
    need(c.id.startsWith(value.packageId+'.')&&!contributed.has(c.id),'INVALID_CONTRIBUTION');
    need((c.kind==='menu')===(c.command!==undefined),'INVALID_CONTRIBUTION');contributed.set(c.id,c);
  }
  for(const c of value.contributions)if(c.kind==='menu')need(contributed.get(c.command)?.kind==='command','INVALID_CONTRIBUTION');
  need(!value.contributions.length||grants.has('ui.contribute'),'INVALID_PERMISSION');
  need(value.data.readMin<=value.data.write&&value.data.write<=value.data.readMax,'DATA_INCOMPATIBLE');
  return C.freeze(structuredClone(value));
}
function compatibility(manifest,{hostVersion,sdkVersion=SDK_VERSION,platform=process.platform,arch=process.arch}){
  validateManifest(manifest);C.assert('version',hostVersion);C.assert('version',sdkVersion);
  need(includes(hostVersion,manifest.host),'HOST_INCOMPATIBLE');need(includes(sdkVersion,manifest.sdkApi),'SDK_INCOMPATIBLE');
  need(manifest.platform===platform,'PLATFORM_INCOMPATIBLE');need(manifest.arch==='any'||manifest.arch===arch,'ARCH_INCOMPATIBLE');return true;
}
// Domain separation and length framing; sign original bytes, never reserialized JSON.
function signedBytes(raw){
  const chunks=[Buffer.from('pet-platform-external-plugin-v2\0','utf8')];
  for(const name of ['manifest.json','files.json']){const b=raw[name];need(Buffer.isBuffer(b)&&b.length>0&&b.length<=LIMITS.metadataBytes,'LIMIT_EXCEEDED');const n=Buffer.alloc(8);n.writeBigUInt64BE(BigInt(b.length));chunks.push(n,b);}
  return Buffer.concat(chunks);
}
// A trusted key record is supplied by the host, never accepted from the package.
// This verifies metadata only: P1 still must stream-check every payload byte.
function verifyMetadata(raw,{trustedKeys,revokedKeyIds=new Set()}:{trustedKeys:Map<string,{publisherId:string;publicKey:Buffer}>;revokedKeyIds?:Set<string>}){
  const manifest=validateManifest(parse(raw['manifest.json'])),index=parse(raw['files.json']),signature=parse(raw['signature.json']);
  need(C.is('signature',signature),'INVALID_SIGNATURE');
  const key=trustedKeys instanceof Map?trustedKeys.get(signature.keyId):null;
  need(key&&key.publisherId===manifest.publisherId,'UNTRUSTED_PUBLISHER');need(!revokedKeyIds.has(signature.keyId),'REVOKED_PUBLISHER');
  const bytes=Buffer.from(signature.signature,'base64');need(bytes.length===64&&bytes.toString('base64')===signature.signature,'INVALID_SIGNATURE');
  let verified=false;try{verified=crypto.verify(null,signedBytes(raw),key.publicKey,bytes);}catch{/* Safe code only. */}need(verified,'INVALID_SIGNATURE');
  need(crypto.createHash('sha256').update(raw['files.json']).digest('hex')===manifest.fileIndex.sha256,'INDEX_DIGEST_MISMATCH');
  need(Array.isArray(index)&&index.length<=LIMITS.files,'INVALID_INDEX');
  let result;try{result=C.validateIndex(index,{maxBytes:LIMITS.payloadBytes});}catch{throw fault('INVALID_INDEX');}need(result.status==='accepted','INVALID_INDEX');
  const paths=new Set(index.map(row=>row.path.toLowerCase()));
  for(const row of index){need(row.bytes<=LIMITS.fileBytes&&row.path===row.path.normalize('NFC'),'INVALID_INDEX');const parts=row.path.split('/');while(parts.length>1){parts.pop();need(!paths.has(parts.join('/').toLowerCase()),'INVALID_INDEX');}}
  need(index.some(row=>row.path===manifest.entrypoint),'ENTRYPOINT_MISSING');
  need(index.some(row=>row.path===manifest.noticeFile),'NOTICE_MISSING');
  return C.freeze({manifest,index,publisherId:manifest.publisherId,keyId:signature.keyId,payloadBytes:result.bytes});
}
C.freeze(schemas);
module.exports={SDK_VERSION,PROTOCOL,LIMITS,schemas,fault,need,parse,assert,validateManifest,compatibility,signedBytes,verifyMetadata};
