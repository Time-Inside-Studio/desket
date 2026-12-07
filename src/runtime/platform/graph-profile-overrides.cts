// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Personal graph annotations only. Never changes packages, AI prompts or identity resolution.
const {createHash}=require('node:crypto');
const FORMAT='pet-graph-profile-overrides',MAX_ENTRIES=600,MAX_ADDITIONS=100,MAX_CHANGES=600;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const text=(v,max)=>typeof v==='string'&&v.length<=max&&!v.includes('\0');
const keys=(v,allowed)=>object(v)&&Object.keys(v).every(k=>allowed.includes(k));
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const kinds=['background','trait','experience','world','note'];
function validateEntry(e){
 if(!keys(e,['groupId','nodeId','anchor','fields','additions','changes','updatedAt'])||!text(e.groupId,160)||!e.groupId||!text(e.nodeId,600)||!e.nodeId||!digest(e.anchor)||!Number.isSafeInteger(e.updatedAt)||e.updatedAt<0)throw Error('人物编辑身份或时间无效');
 if(!keys(e.fields,['name','role','aliases'])||Object.entries(e.fields).some(([k,v])=>k==='aliases'? !Array.isArray(v)||v.length>30||v.some(a=>!text(a,100)||!a.trim())||new Set(v).size!==v.length:!text(v,k==='name'?100:600)||!v.trim()))throw Error('人物名称、别名或身份简介无效');
 if(!Array.isArray(e.additions)||e.additions.length>MAX_ADDITIONS||!Array.isArray(e.changes)||e.changes.length>MAX_CHANGES)throw Error('人物编辑条目过多');
 const ids=new Set();
 for(const a of e.additions){if(!keys(a,['id','kind','title','text'])||!text(a.id,80)||!/^[-a-zA-Z0-9]+$/.test(a.id)||ids.has(a.id)||!kinds.includes(a.kind)||!text(a.title,160)||!text(a.text,6000)||!a.text.trim())throw Error('新增人物资料无效');ids.add(a.id);}
 const changes=new Set();
 for(const c of e.changes){const id=c?.key+'|'+c?.signature;if(!keys(c,['key','signature','text','hidden','original'])||!text(c.key,600)||!c.key||changes.has(id)||!digest(c.signature)||c.text!==undefined&&(!text(c.text,6000)||!c.text.trim())||c.hidden!==undefined&&typeof c.hidden!=='boolean'||!keys(c.original,['title','text'])||!text(c.original.title,160)||!text(c.original.text,6000))throw Error('人物资料修订无效');changes.add(id);}
 return e;
}
function validate(value){
 if(value===undefined)return {format:FORMAT,version:1,entries:[]};
 if(!keys(value,['format','version','entries'])||value.format!==FORMAT||value.version!==1||!Array.isArray(value.entries)||value.entries.length>MAX_ENTRIES||Buffer.byteLength(JSON.stringify(value))>1024*1024)throw Error('人物编辑资料格式或大小无效，原文件已保留');
 const ids=new Set();for(const e of value.entries){validateEntry(e);const id=JSON.stringify([e.groupId,e.nodeId]);if(ids.has(id))throw Error('人物编辑身份重复');ids.add(id);}
 const copy=structuredClone(value);
 for(const [oldEntity,newEntity]of Object.entries(require('./series-identities.cjs').legacyEntities)){
  const oldId='entity:example-work:'+oldEntity,newId='entity:example-work:'+newEntity,old=copy.entries.find(e=>e.groupId==='example-work'&&e.nodeId===oldId);
  if(old&&!copy.entries.some(e=>e.groupId==='example-work'&&e.nodeId===newId)&&old.anchor===hash(['entity','example-work',oldEntity])){old.nodeId=newId;old.anchor=hash(['entity','example-work',newEntity]);}
 }
 return copy;
}
const detailKey=d=>d.id.replace(/^(character:[^@]+)@[^:]+:/,'$1:');
const signature=d=>hash([d.kind,d.title,d.text,(d.sources||[]).map(id=>detailKey({id})),d.conditions||[]]);
function anchor(n){
 // Known entities survive version changes and reference -> installed upgrades.
 // Unknown references require an unchanged source profile, never a name match.
 return hash(n.entityId?['entity',n.groupId,n.entityId]:['reference',n.groupId,n.id,n.associations.map(a=>[a.characterId,a.relationId,a.sourceHash])]);
}
function apply(graph,value){
 const stored=validate(value),entries=stored.entries.filter(e=>e.groupId===graph.groupId),used=new Set();graph.profileReview=[];
 for(const n of graph.nodes){
  n.editAnchor=anchor(n);n.original={name:n.name,role:n.role,aliases:[...n.aliases],details:n.details.map(d=>({...d,editKey:detailKey(d),editSignature:signature(d)}))};
  n.profileEdit={fields:{},additions:[],changes:[]};const e=entries.find(e=>e.nodeId===n.id);
  if(!e)continue;used.add(e.nodeId);
  if(e.anchor!==n.editAnchor){graph.profileReview.push({nodeId:e.nodeId,reason:'资料人物的来源或身份已变化，旧编辑暂不应用',entry:e});continue;}
  n.profileEdit=structuredClone(e);n.userEdited=true;
  n.name=e.fields.name||n.name;n.role=e.fields.role||n.role;n.aliases=[...new Set([n.name,...(e.fields.aliases||[]),...n.aliases])];
  const applied=new Set();n.details=n.original.details.flatMap(d=>{
   const c=e.changes.find(c=>c.key===d.editKey&&c.signature===d.editSignature);if(!c)return [d];applied.add(c.key+'|'+c.signature);if(c.hidden)return [];
   return c.text===undefined?[d]:[{...d,text:c.text,userEdited:true,sources:[],original:d}];
  });
  const unmatched=e.changes.filter(c=>!applied.has(c.key+'|'+c.signature));if(unmatched.length)graph.profileReview.push({nodeId:e.nodeId,reason:'部分原文已变化或不在当前版本，旧修订保留待复核',entry:{...e,fields:{},additions:[],changes:unmatched}});
  n.details.push(...e.additions.map(a=>({...a,id:'local:'+n.id+':'+a.id,userEdited:true,sources:[],conditions:[]})));
 }
 for(const e of entries)if(!used.has(e.nodeId))graph.profileReview.push({nodeId:e.nodeId,reason:'人物当前未出现，或关联身份已变化；旧编辑保留待复核',entry:e});
 graph.profileRevision=hash(stored);return graph;
}
function save(settings,graph,input){
 if(!settings?.writeCore)throw Error('当前资料库不支持保存人物编辑');
  const stored=structuredClone(settings.graphProfiles?settings.graphProfiles():validate(settings.core().data.graphProfiles));

 const node=graph.nodes.find(n=>n.id===input.nodeId),previous=stored.entries.find(e=>e.groupId===graph.groupId&&e.nodeId===input.nodeId);
 if(input.action==='reset'){
  if(!previous||input.anchor!==previous.anchor)throw Error('本地编辑已改变，请重新载入');
 }else{
  if(input.action!=='save'||!node||node.editAnchor!==input.anchor)throw Error('人物身份已改变，请重新载入');
  if(previous&&previous.anchor!==node.editAnchor)throw Error('此人物存在待复核编辑，请先查看并清除旧编辑');
  const patch=structuredClone(input.patch),entry={groupId:graph.groupId,nodeId:node.id,anchor:node.editAnchor,...patch,updatedAt:Date.now()};
  if(!keys(patch,['fields','additions','changes']))throw Error('人物编辑字段无效');validateEntry(entry);
  // A client cannot invent original evidence or silently discard outdated edits.
  for(const c of entry.changes){const d=node.original.details.find(d=>d.editKey===c.key&&d.editSignature===c.signature);const old=previous?.changes.find(o=>JSON.stringify(o)===JSON.stringify(c));if(!old&&(!d||c.original.title!==d.title||c.original.text!==d.text))throw Error('原文已改变，请重新载入后复核');}
  const active=new Set(node.original.details.map(d=>d.editKey+'|'+d.editSignature));for(const c of previous?.changes||[])if(!active.has(c.key+'|'+c.signature)&&!entry.changes.some(o=>JSON.stringify(o)===JSON.stringify(c)))throw Error('待复核修订须先显式清除，不能被保存覆盖');
  if(node.original.details.length+entry.additions.length>600)throw Error('此人物资料超过显示上限');
  stored.entries=stored.entries.filter(e=>e!==previous);stored.entries.push(entry);
 }
  if(input.action==='reset')stored.entries=stored.entries.filter(e=>e!==previous);

  validate(stored);if(settings.saveGraphProfiles)return settings.saveGraphProfiles(stored);
  const {data,revision}=settings.core();data.graphProfiles=stored;settings.writeCore(data,revision);return {ok:true};

}
module.exports={FORMAT,validate,validateEntry,apply,save,detailKey,signature,anchor};
