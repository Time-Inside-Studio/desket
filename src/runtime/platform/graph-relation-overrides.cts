// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Local pair annotations. Never modifies authored packages or AI/role state.
const crypto=require('node:crypto'),Profiles=require('./graph-profile-overrides.cjs');
const FORMAT='pet-graph-relation-overrides',hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v,list)=>object(v)&&Object.keys(v).every(k=>list.includes(k));
const text=(v,max)=>typeof v==='string'&&v.length<=max&&!v.includes('\0');
const pair=(a,b)=>[a,b].sort();
const key=(group,a,b)=>JSON.stringify([group,...pair(a,b)]);
const edgeId=(a,b)=>'pair:'+hash(pair(a,b).join('|')).slice(0,24);
function validate(value){
 if(value===undefined)return {format:FORMAT,version:1,entries:[]};
 if(!keys(value,['format','version','entries'])||value.format!==FORMAT||value.version!==1||!Array.isArray(value.entries)||value.entries.length>2000||Buffer.byteLength(JSON.stringify(value))>4*1024*1024)throw Error('关系编辑存档格式或大小无效，原文件已保留');
 const seen=new Set();for(const e of value.entries){
  if(!keys(e,['groupId','a','b','anchors','label','attitudes','notes','spoiler','updatedAt'])||!text(e.groupId,160)||!e.groupId||![e.a,e.b].every(v=>text(v,600)&&v)||e.a>=e.b||!Array.isArray(e.anchors)||e.anchors.length!==2||e.anchors.some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))||!text(e.label,120)||!e.label.trim()||!Array.isArray(e.attitudes)||e.attitudes.length!==2||e.attitudes.some(v=>!text(v,6000))||!text(e.notes,6000)||typeof e.spoiler!=='boolean'||!Number.isSafeInteger(e.updatedAt)||e.updatedAt<0)throw Error('关系编辑字段或方向无效');
  const id=key(e.groupId,e.a,e.b);if(seen.has(id))throw Error('关系编辑重复');seen.add(id);
 }
 const copy=structuredClone(value),I=require('./series-identities.cjs');
 for(const e of copy.entries){if(e.groupId!=='example-work'||[e.a,e.b].includes('entity:example-work:example-work.player')&&[e.a,e.b].includes('entity:example-work:example-work.speaker-31e267066ca9'))continue;const parts=[e.a,e.b].map((id,i)=>{const entity=id.startsWith('entity:example-work:')?id.slice('entity:example-work:'.length):null,next=I.legacyEntities[entity];return next&&e.anchors[i]===I.hash(['entity',e.groupId,entity])?{id:'entity:example-work:'+next,anchor:I.hash(['entity',e.groupId,next]),attitude:e.attitudes[i]}:{id,anchor:e.anchors[i],attitude:e.attitudes[i]};}).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if(parts.some(p=>![e.a,e.b].includes(p.id))&&parts[0].id!==parts[1].id&&!copy.entries.some(other=>other!==e&&key(other.groupId,other.a,other.b)===key(e.groupId,parts[0].id,parts[1].id))){e.a=parts[0].id;e.b=parts[1].id;e.anchors=parts.map(p=>p.anchor);e.attitudes=parts.map(p=>p.attitude);}
 }return copy;
}
function matching(graph,e){return [e.a,e.b].every((id,i)=>{const n=graph.nodes.find(n=>n.id===id);return n&&Profiles.anchor(n)===e.anchors[i];});}
function apply(graph,value,{spoilers=true}={}){
 const stored=validate(value);graph.relationReview=[];graph.hiddenLocalRelations=0;
 for(const e of stored.entries.filter(e=>e.groupId===graph.groupId)){
  if(!matching(graph,e)){if(spoilers)graph.relationReview.push({a:e.a,b:e.b,entry:structuredClone(e),reason:'人物身份或来源已变化，本地关系保留待复核'});continue;}
  const edge=graph.edges.find(v=>key(graph.groupId,v.source,v.target)===key(e.groupId,e.a,e.b));
  if(!spoilers&&e.spoiler){graph.hiddenLocalRelations++;if(edge)edge.hiddenLocal=true;continue;}
  const item={...(edge||{}),id:edge?.id||edgeId(e.a,e.b),groupId:graph.groupId,source:e.a,target:e.b,
   label:e.label,text:e.notes,notes:e.notes,attitudes:{[e.a]:e.attitudes[0],[e.b]:e.attitudes[1]},
   sources:edge?.sources||[],claims:edge?.claims||[],conditions:[],uncertain:false,userEdited:true,
   relationEdit:structuredClone(e)};
  if(edge){item.originalRelation={label:edge.label,claims:edge.claims||[]};graph.edges[graph.edges.indexOf(edge)]=item;}else{item.localOnly=true;graph.edges.push(item);}
 }
 for(const e of graph.edges){if(!e.attitudes){e.attitudes={};for(const claim of e.claims||[e])if(claim.text&&claim.source&&claim.target){const old=e.attitudes[claim.source];e.attitudes[claim.source]=old?old+'\n'+claim.text:claim.text;}}}
 return graph;
}
function save(settings,graph,input,{spoilers=true}={}){
 if(typeof settings?.writeCore!=='function')throw Error('当前资料库不可保存关系');
 const stored=structuredClone(settings.graphRelations?settings.graphRelations():validate(settings.core().data.graphRelations));

 const ids=pair(input.a,input.b);
 const old=stored.entries.find(e=>key(e.groupId,e.a,e.b)===key(graph.groupId,...ids));
 if(input.action==='relation-discard-review'){
  if(!spoilers||!old||matching(graph,old)||JSON.stringify(input.anchors)!==JSON.stringify(old.anchors))throw Error('待复核关系已变化，请重新载入后复核');
  stored.entries=stored.entries.filter(e=>e!==old);if(settings.saveGraphRelations)return settings.saveGraphRelations(stored);const {data,revision}=settings.core();data.graphRelations=stored;settings.writeCore(data,revision);return {ok:true};

 }
 if(ids[0]===ids[1]||!ids.every(id=>graph.nodes.some(n=>n.id===id)))throw Error('请选择当前作品中的两个不同人物');
 const a=graph.nodes.find(n=>n.id===ids[0]),b=graph.nodes.find(n=>n.id===ids[1]);
 if(old&&!matching(graph,old))throw Error('旧关系身份已变化，须先复核原资料');
 if(old?.spoiler&&!spoilers)throw Error('这段本地关系含剧透，请先开启剧透资料；隐藏字段已保留');
 if(input.action==='relation-save'){
  if(!keys(input.patch,['label','attitudes','notes','spoiler']))throw Error('关系编辑字段无效');
  const entry={groupId:graph.groupId,a:a.id,b:b.id,anchors:[Profiles.anchor(a),Profiles.anchor(b)],...structuredClone(input.patch),updatedAt:Date.now()};
  if(!spoilers&&entry.spoiler)throw Error('请先开启剧透资料再保存敏感关系');
  validate({format:FORMAT,version:1,entries:[entry]});stored.entries=stored.entries.filter(e=>e!==old);stored.entries.push(entry);
 }else if(input.action==='relation-reset'){
  if(!old)throw Error('此关系没有本地修订');stored.entries=stored.entries.filter(e=>e!==old);
 }else throw Error('不支持的关系编辑操作');
 validate(stored);if(settings.saveGraphRelations)return settings.saveGraphRelations(stored);const {data,revision}=settings.core();data.graphRelations=stored;settings.writeCore(data,revision);return {ok:true};

}
module.exports={FORMAT,validate,apply,save,pair,key,edgeId};
