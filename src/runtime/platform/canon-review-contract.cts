'use strict';
// Versioned review contract. The v1 worldbook continues to use its existing
// selection rules until records have been reviewed and migrated explicitly.
const FORMAT='pet-canon-review-contract',VERSION=1;
const STATES={
 source:['pending','matched','ambiguous','unlocated','changed'],
 identity:['pending','reviewed','conflict','not-applicable'],
 semantic:['pending','reviewed','needs-corroboration','conflict','withdrawn'],
 condition:['uninvestigated','partial','proven','unresolved','not-applicable'],
 publication:['unchecked','permitted','forbidden','uncertain']
} as const;
type ReviewStates = { [K in keyof typeof STATES]: (typeof STATES)[K][number] };
interface CanonReview {
 format: typeof FORMAT;
 version: typeof VERSION;
 groupId: string;
 id: string;
 scope: string;
 states: ReviewStates;
 sourceRefs: string[];
 conditionRefs: string[];
 enabled: boolean;
 conflict: boolean;
}
function isRecord(value: unknown): value is Record<string, unknown> {
 return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function nonempty(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0 && value.length <= 512; }
function includes(values: readonly string[], value: unknown): value is string { return typeof value === 'string' && values.includes(value); }
function isCanonReview(value: unknown): value is CanonReview {
 if (!isRecord(value) || value.format !== FORMAT || value.version !== VERSION || !nonempty(value.groupId) || !nonempty(value.id) || !nonempty(value.scope) || !isRecord(value.states)) return false;
 const states = value.states;
 if (!includes(STATES.source, states.source) || !includes(STATES.identity, states.identity) ||
     !includes(STATES.semantic, states.semantic) || !includes(STATES.condition, states.condition) ||
     !includes(STATES.publication, states.publication)) return false;
 return Array.isArray(value.sourceRefs) && value.sourceRefs.length > 0 && value.sourceRefs.every(nonempty) &&
  new Set(value.sourceRefs).size === value.sourceRefs.length && Array.isArray(value.conditionRefs) &&
  value.conditionRefs.every(nonempty) && new Set(value.conditionRefs).size === value.conditionRefs.length &&
  (value.states.condition !== 'proven' || value.conditionRefs.length > 0) &&
  (value.states.condition !== 'not-applicable' || value.conditionRefs.length === 0) &&
  typeof value.enabled === 'boolean' && typeof value.conflict === 'boolean';
}
function validate(value: unknown): CanonReview {
 if (!isCanonReview(value)) throw Error('审定记录无效');
 return structuredClone(value);
}
interface EligibilityContext { scopeMatches?: boolean; conditionSatisfied?: boolean }
function eligibility(value: unknown, {scopeMatches,conditionSatisfied}: EligibilityContext = {}){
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
