// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Versioned review contract. The v1 worldbook continues to use its existing
// selection rules until records have been reviewed and migrated explicitly.
const FORMAT='pet-canon-review-contract',VERSION=1;
const STATES=Object.freeze({
 source:['pending','matched','ambiguous','unlocated','changed'],
 identity:['pending','reviewed','conflict','not-applicable'],
 semantic:['pending','reviewed','needs-corroboration','conflict','withdrawn'],
 condition:['uninvestigated','partial','proven','unresolved','not-applicable'],
 publication:['unchecked','permitted','forbidden','uncertain']
});
function ensure(value,message){if(!value)throw Error(message);}
function nonempty(value){return typeof value==='string'&&value.trim().length>0&&value.length<=512;}
function validate(record){
 ensure(record&&typeof record==='object'&&!Array.isArray(record),'审定记录无效');
 ensure(record.format===FORMAT&&record.version===VERSION,'审定合同版本无效');
 ensure(nonempty(record.groupId)&&nonempty(record.id)&&nonempty(record.scope),'审定标识或范围无效');
 ensure(record.states&&typeof record.states==='object','审定状态缺失');
 for(const [key,values] of Object.entries(STATES))ensure(values.includes(record.states[key]),'审定状态无效: '+key);
 ensure(Array.isArray(record.sourceRefs)&&record.sourceRefs.length>0&&record.sourceRefs.every(nonempty)&&new Set(record.sourceRefs).size===record.sourceRefs.length,'来源引用无效');
 ensure(Array.isArray(record.conditionRefs)&&record.conditionRefs.every(nonempty)&&new Set(record.conditionRefs).size===record.conditionRefs.length,'条件引用无效');
 ensure(record.states.condition!=='proven'||record.conditionRefs.length>0,'已证明条件缺少依据');
 ensure(record.states.condition!=='not-applicable'||record.conditionRefs.length===0,'不适用条件不能包含调用引用');
 ensure(typeof record.enabled==='boolean'&&typeof record.conflict==='boolean','审定开关无效');
 return structuredClone(record);
}
function eligibility(value,{scopeMatches,conditionSatisfied}={}){
 const r=validate(value),s=r.states;
 if(!r.enabled)return {eligible:false,reason:'disabled'};
 if(r.conflict||s.identity==='conflict'||s.semantic==='conflict')return {eligible:false,reason:'conflict'};
 if(s.semantic!=='reviewed'||!['reviewed','not-applicable'].includes(s.identity)||s.source!=='matched')return {eligible:false,reason:'pending-review'};
 if(scopeMatches!==true)return {eligible:false,reason:scopeMatches===false?'scope-mismatch':'scope-unknown'};
 if(s.condition!=='not-applicable'){
  if(s.condition!=='proven')return {eligible:false,reason:'condition-unknown'};
  if(conditionSatisfied!==true)return {eligible:false,reason:conditionSatisfied===false?'condition-mismatch':'condition-unknown'};
 }
 return {eligible:true,reason:'eligible'};
}
module.exports={FORMAT,VERSION,STATES,validate,eligibility};
