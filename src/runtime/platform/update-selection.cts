// Durable selection and conservative recovery policy. This module never grants
// a writer lease and never restores profile bytes. The Windows supervisor owns
// exclusion and durable replacement; tests can inject its replace primitive.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs;
const HEX=/^[a-f0-9]{64}$/,UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const PHASES=['QUIESCING','SAVED','OLD_EXITED','CANDIDATE_READY','HEALTH_PENDING','HEALTH_OK','COMMIT_INTENT','SELECTED','COMMITTED','WRITE_GRANTED'];
function seal(value){return {...value,checksum:C.digest(Buffer.from(JSON.stringify(value)))};}
function unseal(value){C.need(value&&typeof value==='object'&&!Array.isArray(value),'update-selection');const {checksum,...body}=value;C.need(HEX.test(checksum)&&checksum===C.digest(Buffer.from(JSON.stringify(body))),'update-selection');return body;}
function selection(value){const v=unseal(value);C.exact(v,['format','schemaVersion','installId','generation','buildId','previousBuildId','transactionId']);C.need(v.format==='pet-platform-update-selection'&&v.schemaVersion===1&&UUID.test(v.installId)&&Number.isSafeInteger(v.generation)&&v.generation>=0&&HEX.test(v.buildId)&&(v.previousBuildId===null||HEX.test(v.previousBuildId))&&(v.transactionId===null||UUID.test(v.transactionId)),'update-selection');return v;}
function read(file){F.safe(file);C.need(fs.statSync(file).size<=C.LIMITS.metadata,'update-metadata-size');return C.strictJSON(fs.readFileSync(file));}
function createSelection({installId,buildId}){return seal({format:'pet-platform-update-selection',schemaVersion:1,installId,generation:0,buildId,previousBuildId:null,transactionId:null});}
function nextSelection(current,{transactionId,targetBuildId}){const v=selection(current);C.need(UUID.test(transactionId)&&HEX.test(targetBuildId)&&targetBuildId!==v.buildId,'update-selection');return seal({...v,generation:v.generation+1,buildId:targetBuildId,previousBuildId:v.buildId,transactionId});}
function record(value){const v=unseal(value);C.exact(v,['format','schemaVersion','installId','transactionId','sequence','phase','sourceBuildId','targetBuildId','sourceGeneration','profileRevision']);C.need(v.format==='pet-platform-update-activation'&&v.schemaVersion===1&&UUID.test(v.installId)&&UUID.test(v.transactionId)&&Number.isSafeInteger(v.sequence)&&v.sequence>=0&&PHASES[v.sequence]===v.phase&&HEX.test(v.sourceBuildId)&&HEX.test(v.targetBuildId)&&v.sourceBuildId!==v.targetBuildId&&Number.isSafeInteger(v.sourceGeneration)&&v.sourceGeneration>=0&&HEX.test(v.profileRevision),'update-transaction');return v;}
function append(directory,previous,phase,identity){
  F.safe(directory,{directory:true});const seq=previous?record(previous).sequence+1:0;C.need(PHASES[seq]===phase,'update-transaction-order');
  const value=seal({format:'pet-platform-update-activation',schemaVersion:1,...identity,sequence:seq,phase});record(value);
  if(previous){const old=record(previous);for(const key of ['installId','transactionId','sourceBuildId','targetBuildId','sourceGeneration','profileRevision'])C.need(value[key]===old[key],'update-transaction-identity');}
  F.writeNew(path.join(directory,String(seq).padStart(3,'0')+'-'+phase+'.json'),Buffer.from(JSON.stringify(value)+'\n'));return value;
}
function history(directory){
  F.safe(directory,{directory:true});const files=fs.readdirSync(directory).filter(f=>/^\d{3}-[A-Z_]+\.json$/.test(f)).sort();let previous=null;const result=[];
  for(const file of files){const value=read(path.join(directory,file)),v=record(value);C.need(file===String(v.sequence).padStart(3,'0')+'-'+v.phase+'.json'&&v.sequence===result.length,'update-transaction-order');if(previous){for(const key of ['installId','transactionId','sourceBuildId','targetBuildId','sourceGeneration','profileRevision'])C.need(v[key]===previous[key],'update-transaction-identity');}result.push(value);previous=v;}return result;
}
function recovery({current,records,profileRevision,writerInactive}){
  // Invalid/damaged inputs deliberately throw. A caller must stop startup and
  // retain originals; falling back to selection.prev on parse failure is unsafe.
  const selected=selection(current);C.need(Array.isArray(records),'update-transaction');
  if(!records.length)return selected.transactionId===null?{action:'start-selected',buildId:selected.buildId}:{action:'stop',reason:'missing-commit-proof'};
  let last;for(let i=0;i<records.length;i++){const v=record(records[i]);C.need(v.sequence===i,'update-transaction-order');if(last)for(const key of ['installId','transactionId','sourceBuildId','targetBuildId','sourceGeneration','profileRevision'])C.need(v[key]===last[key],'update-transaction-identity');last=v;}
  C.need(selected.installId===last.installId,'update-install-identity');
  if(!writerInactive)return {action:'stop',reason:'writer-not-excluded'};
  const before=selected.generation===last.sourceGeneration&&selected.buildId===last.sourceBuildId;
  const after=selected.generation===last.sourceGeneration+1&&selected.buildId===last.targetBuildId&&selected.previousBuildId===last.sourceBuildId&&selected.transactionId===last.transactionId;
  if(!before&&!after)return {action:'stop',reason:'selection-transaction-mismatch'};
  if(last.sequence>=PHASES.indexOf('COMMITTED'))return after?{action:'start-selected',buildId:last.targetBuildId}:{action:'stop',reason:'commit-selection-mismatch'};
  if(profileRevision!==last.profileRevision)return {action:'stop',reason:'profile-changed-before-commit'};
  // A selected target with no reliable COMMITTED record is ambiguous after a
  // restart. Missing log bytes alone cannot prove no writer was ever granted.
  if(after)return {action:'stop',reason:'selected-without-commit-proof'};
  return {action:'keep-source-selection',buildId:last.sourceBuildId,transactionId:last.transactionId};
}
function compatibleSwitch({current,targetBuildId,supportedBuildIds,writerInactive}){const v=selection(current);C.need(writerInactive&&Array.isArray(supportedBuildIds)&&supportedBuildIds.includes(v.buildId)&&supportedBuildIds.includes(targetBuildId)&&HEX.test(targetBuildId)&&v.buildId!==targetBuildId,'update-switch-incompatible');return {action:'switch-program-only',from:v.buildId,to:targetBuildId,profileAction:'preserve'};}
module.exports={PHASES,seal,unseal,selection,createSelection,nextSelection,record,append,history,recovery,compatibleSwitch};
