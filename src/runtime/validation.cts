// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Main-process schemas. Validation never coerces, removes or defaults user data.
const {createLazyValidators}=require('./platform/lazy-validators.cjs');
const str=max=>({type:'string',...(max===undefined?{}:{maxCodeUnits:max})});
const num={type:'number'},bool={type:'boolean'};
const obj=(properties={},required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:true});
const arr=(items,maxItems)=>({type:'array',...(items===undefined?{}:{items}),...(maxItems===undefined?{}:{maxItems})});
const choice=values=>({type:'string',enum:values});
const integer=(minimum,maximum=Number.MAX_SAFE_INTEGER)=>({type:'integer',minimum,maximum});
const route=obj({provider:choice(['chat','responses','messages','interactions','jev']),enabled:bool,baseUrl:str(),model:str()});
const adapter=choice(['onebot-v11','qq-official']);
const replyContext=obj({kind:choice(['private','group','guild','dm']),targetId:str(256),messageId:str(256),eventId:str(256),deadline:integer(1)},['kind','targetId','messageId','deadline']);
const inbox=obj({id:str(),text:str(2000),status:choice(['pending','generating','done','failed','expired']),adapter,replyContext},['id','text','status']);
const characterFields={characterId:{...str(100),pattern:'^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$'},name:str(60),packageVersion:{...str(),pattern:'^\\d+\\.\\d+\\.\\d+(?:-[a-zA-Z0-9.-]+)?$'},entrypoints:obj(),identity:obj({actor:str()}),presentation:obj({latinName:str(),avatar:str(),localized:obj()},['latinName','avatar'])};
const schemas={
  image:obj({baseUrl:str(500),model:str(500)}),
  characterManifest:obj({...characterFields,formatVersion:{type:'integer',enum:[1,2]},runtime:obj({adapter:choice(['bunji-v1','layered-v1'])}),capabilities:obj({poses:{...arr(str()),minItems:1}}),packageType:{const:'character'}},['formatVersion','characterId','name','packageVersion','entrypoints','runtime','identity','presentation','capabilities']),
  characterManifestV3:obj({...characterFields,formatVersion:{const:3},packageType:{const:'character'}}),
  companion:obj({version:{const:1},routes:obj({presentation:route,memory:route}),memories:arr(undefined,1000),events:arr(undefined,200),pending:arr(undefined,60),pendingRefs:arr(undefined,60),pendingUncollected:integer(0),memoryContextConsent:str(128),forgotten:arr(undefined,10000),qq:obj(),usage:obj(),occurrences:obj(),outbox:arr(undefined,1000),qqSeen:arr(undefined,5000),proactive:obj(),automaticMemory:bool,memoryPaused:bool,qqInbox:arr(undefined,100),image:obj({baseUrl:str(500),model:str(500)})},['version','routes','memories','events','pending','forgotten','qq','usage','occurrences','outbox','qqSeen','proactive','automaticMemory','memoryPaused']),
  memory:obj({id:str(),text:str(600),topics:arr(),sources:arr(),importance:num,updated:num,mentions:num,sourceTime:num},['id','text','topics','sources','importance','updated','mentions']),
  pending:obj({id:str(),text:str(2000),issue:choice(['invalid-shape','invalid-source','invalid-text','invalid-quote','invalid-field','invalid-event','conflict','unattributable','truncated','refused','unfinished-wrapper','reasoning-only','missing','empty','invalid-json','invalid-memory']),contextConsent:str(128),contextRefs:arr({type:'object',properties:{id:str(200),time:num,sequence:integer(1),turnId:str(200)},required:['id','time','sequence'],additionalProperties:false},4)},['id','text']),
  pendingRef:{type:'object',properties:{id:str(200),time:num,origin:{type:'object',properties:{sessionId:str(200),timelineId:str(64),timelineOrder:{type:['integer','null']},startedAt:num},required:['sessionId','timelineId','timelineOrder','startedAt'],additionalProperties:false},consent:str(128),contextConsent:str(128),contextRefs:arr({type:'object',properties:{id:str(200),time:num,sequence:integer(1),turnId:str(200)},required:['id','time','sequence'],additionalProperties:false},4),issue:choice(['invalid-shape','invalid-source','invalid-text','invalid-quote','invalid-field','invalid-event','conflict','unattributable','truncated','refused','unfinished-wrapper','reasoning-only','missing','empty','invalid-json','invalid-memory'])},required:['id','time','origin'],additionalProperties:false},
  forgotten:{...str(),pattern:'^[a-f0-9]{64}$'},
  event:obj({id:str(),title:str(160),revision:integer(1),confirmed:bool,enabled:bool,advanceHours:num,remindMinutes:num,channel:choice(['desktop','qq','both'])}),
  occurrence:obj(),
  inbox,
  inboxMedia:obj({media:arr(obj({url:str(4096),file:str(256),summary:str(100)}),3),semantic:bool,omitted:integer(0,100)},[]),
  outbox:obj({id:str(),text:str(require('./reply-text.cjs').MAX_RECORD),status:choice(['pending','sending','sent','failed','uncertain','expired']),expires:num,adapter,replyContext,mediaReply:bool,errorCode:str(50)},['id','text','status','expires']),
  proactive:obj({day:str(),attempts:integer(0,3),next:num,lastChat:num}),
  dialogue:obj({segments:{...arr(obj({text:str()}),100),minItems:1}}),
  mood:obj({expressions:{...arr(str(),3),minItems:1},intent:str(),interest:str(),engagement:str()}),
  memoryEnvelope:obj({memories:arr(undefined,12)}),
  memoryCandidate:obj({text:str(600),quote:str()})
};
const validators=createLazyValidators(schemas,()=>{
  const Ajv=require('ajv'),ajv=new Ajv({strict:true,allErrors:true,coerceTypes:false,useDefaults:false,removeAdditional:false,verbose:false,ownProperties:true});
  ajv.addKeyword({keyword:'maxCodeUnits',type:'string',schemaType:'number',validate:(limit,value)=>value.length<=limit});
  return ajv;
});
function is(name,value){const validate=validators[name];if(!validate)throw Error('Unknown validation schema');return validate(value);}
function assert(name,value,message){
  if(!is(name,value)){
    const error=new Error(message);
    // Deliberately omit values, params and additional-property names.
    error.validation={schema:name,issues:validators[name].errors.slice(0,8).map(e=>({path:e.schemaPath,keyword:e.keyword}))};
    throw error;
  }
  return value;
}
module.exports={is,assert};
