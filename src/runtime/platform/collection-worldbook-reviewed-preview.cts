'use strict';
// Explicit, opt-in review-contract selection. The existing v1 request path is
// intentionally unchanged until reviewed evidence and scope evaluators exist.
const Model=require('../collection-worldbook-model.cjs');
const Contract=require('./canon-review-contract.cjs');
const FORMAT='pet-collection-worldbook-review-bundle',VERSION=1;
function ensure(ok,message){if(!ok)throw Error(message);}
function decisions(base,bundle,context={}){
 ensure(base&&base.groupId===Model.GROUP&&Array.isArray(base.entries)&&base.version===Model.hash(base.entries),'基础世界书身份或摘要无效');
 ensure(bundle&&bundle.format===FORMAT&&bundle.version===VERSION&&bundle.groupId===base.groupId&&bundle.baseVersion===base.version&&Array.isArray(bundle.records),'审定包身份或基础版本无效');
 ensure(bundle.records.length===base.entries.length,'审定记录数量不匹配');
 const reviews=new Map();
 for(const item of bundle.records){
  ensure(item&&typeof item.id==='string'&&!reviews.has(item.id),'审定条目标识重复或无效');reviews.set(item.id,item);
 }
 const seen=new Set(),result=new Map();
 for(const entry of base.entries){
  ensure(!seen.has(entry.id),'基础条目标识重复');seen.add(entry.id);
  const normalized=Model.entry(entry);
  ensure(entry.eligibility==='reviewed'&&Array.isArray(entry.sourceIds)&&entry.sourceIds.length===entry.sourceCount&&entry.baseHash===Model.hash({...normalized,eligibility:entry.eligibility,sourceIds:entry.sourceIds,sourceCount:entry.sourceCount}),'基础条目摘要或来源无效');
  const item=reviews.get(entry.id);ensure(item&&item.baseHash===entry.baseHash,'审定条目不存在或基础摘要变化');
  const review=Contract.validate(item.review);
  ensure(review.groupId===base.groupId&&review.id===entry.id&&review.scope===entry.scope&&JSON.stringify(review.sourceRefs)===JSON.stringify(entry.sourceIds),'审定范围或来源引用不匹配');
  const state=Object.hasOwn(context,entry.id)?context[entry.id]:{};
  ensure(state&&typeof state==='object'&&!Array.isArray(state),'运行条件格式无效');
  result.set(entry.id,Contract.eligibility(review,{scopeMatches:state.scopeMatches,conditionSatisfied:state.conditionSatisfied}));
 }
 return result;
}
function preview(base,workspace,bundle,options={},revision='new',context={}){
 const verdicts=decisions(base,bundle,context),w=Model.validate(workspace);
 const replacements=new Set(w.overrides.filter(o=>o.replacement!==null).map(o=>o.id));
 const reviewed={...base,entries:base.entries.map(entry=>{const verdict=verdicts.get(entry.id);return {...entry,eligibility:verdict.eligible&&!replacements.has(entry.id)?'reviewed':'pending-corroboration'};})};
 // Keep the original version and hashes so existing overrides remain intact.
 const result=structuredClone(Model.preview(reviewed,w,options,revision));
 for(const row of result.rows){
  if(row.reason!=='pending-review'||!verdicts.has(row.id))continue;
  const verdict=verdicts.get(row.id);
  row.reason=verdict.eligible&&replacements.has(row.id)?'override-needs-review':verdict.reason;
 }
 function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
 return freeze(result);
}
module.exports={FORMAT,VERSION,decisions,preview};
