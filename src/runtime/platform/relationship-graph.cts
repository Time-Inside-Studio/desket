// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Package projection with optional personal display annotations. Never opens role saves.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const Identity=require('./series-identities.cjs'),{SeriesIndex}=require('./series-index.cjs');
const Profiles=require('./graph-profile-overrides.cjs'),{freeze}=require('./contracts.cjs');
const Canon=require('./series-canon.cjs'),Views=require('./graph-views.cjs'),Relations=require('./graph-relation-overrides.cjs');
const LIMITS=Object.freeze({nodes:300,edges:2000,details:600,sources:3000,bytes:8*1024*1024});
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text=(v,max=6000)=>typeof v==='string'?v.slice(0,max):'';
const array=v=>Array.isArray(v)?v:[];
const unique=v=>[...new Set(v)];
function validate(graph){
  if(graph?.formatVersion!==1||typeof graph.groupId!=='string'||!Array.isArray(graph.nodes)||!Array.isArray(graph.edges)||graph.nodes.length>LIMITS.nodes||graph.edges.length>LIMITS.edges)throw Error('人物关系图格式或规模不支持');
  const ids=new Set(),edgeIds=new Set();
  for(const n of graph.nodes){if(typeof n.id!=='string'||!n.id||ids.has(n.id)||n.groupId!==graph.groupId||typeof n.name!=='string'||!n.name.trim()||!Array.isArray(n.details)||n.details.length>LIMITS.details)throw Error('人物身份、归属或资料无效');ids.add(n.id);}
  for(const e of graph.edges){if(typeof e.id!=='string'||edgeIds.has(e.id)||!ids.has(e.source)||!ids.has(e.target)||e.source===e.target||e.groupId!==graph.groupId||!Array.isArray(e.sources))throw Error('关系引用或分类无效');edgeIds.add(e.id);}
  if(graph.edges.reduce((sum,e)=>sum+(e.claims?.length||1),0)>LIMITS.edges)throw Error('关系声明超过首批读取上限');
  for(const e of graph.edges)for(const c of e.claims||[])if(!ids.has(c.source)||!ids.has(c.target)||c.source===c.target||![e.source,e.target].includes(c.source)||![e.source,e.target].includes(c.target))throw Error('关系声明身份无效');
  for(const item of [...graph.nodes.flatMap(n=>n.details),...graph.edges,...graph.edges.flatMap(e=>e.claims||[])])for(const id of item.sources||[])if(!Object.hasOwn(graph.sources,id))throw Error('关系来源引用无效');
  if(Object.keys(graph.sources).length>LIMITS.sources||Buffer.byteLength(JSON.stringify(graph))>LIMITS.bytes)throw Error('人物关系资料超过首批读取上限');
  return graph;
}
function avatar(pack){
  try{
    const relative=pack.manifest.presentation.avatar,ext=path.extname(relative).toLowerCase();
    if(!['.png','.jpg','.jpeg','.webp'].includes(ext))return null;
    const max=512*1024,type=ext==='.jpg'||ext==='.jpeg'?'jpeg':ext.slice(1);
    const data=pack.readAsset?pack.readAsset(relative,max)?.data:(()=>{const file=pack.file(relative);return fs.statSync(file).size<=max?fs.readFileSync(file):null;})();
    return data?'data:image/'+type+';base64,'+data.toString('base64'):null;
  }catch{return null;}
}
class RelationshipGraph{
 constructor({library,content,readAvatar=avatar}){this.library=library;this.content=content;this.readAvatar=readAvatar;this.cache=new Map();this.series=content.settings?.series||new SeriesIndex({library,content,settings:content.settings||{core:()=>({data:{},revision:'readonly'}),liveRoles:new Map()}});}
 groups(items,core){return this.content.groups(items,core).groups.map(g=>({id:g.id,name:g.name}));}
 snapshot(groupId,options={}){
  const settings=this.content.settings,view=this.library.view(),core=settings?.core()||{data:{}};
  const groups=this.groups(view.items,core),group=groups.find(g=>g.id===groupId);
  if(!group)throw Error('作品分类不存在，请重新选择');
  const membership=new Map(view.items.map(row=>[row.characterId,this.content.groupFor(row.characterId,row.presentation??{},core.data)]));
  const versions=new Map([...this.series.versions(view)].filter(([id])=>membership.get(id)===groupId));
  if(options.selection){const selected=view.items.find(r=>r.characterId===options.selection.characterId&&r.version===options.selection.version);if(!selected||membership.get(selected.characterId)!==groupId)throw Error('所选角色版本已失效，请重新选择');versions.set(selected.characterId,selected);}
  if(versions.size>LIMITS.nodes)throw Error('此分类已安装角色超过首批读取上限');
  const profiles=[...versions.values()].map(row=>{
   try{
    const pack=this.library.sourcePack?.(row.characterId,row.version,{refresh:false})??this.library.resolve(row.characterId,row.version);
    const profile=pack.read('profile');
    let facts,warning;
    if(pack.manifest.entrypoints?.facts)try{facts=pack.read('facts');}catch{warning=row.name+'：事实入口无法读取，显示包内兼容资料。';}
    return {row,pack,profile,facts,warning,avatar:this.readAvatar(pack)};
   }catch{return {row,profile:{},warning:row.name+'：资料不可读取，保留空资料人物节点'};}
  });
  const profileOverrides=Profiles.validate(settings?.graphProfiles?settings.graphProfiles():core.data.graphProfiles);
  const relationOverrides=Relations.validate(settings?.graphRelations?settings.graphRelations():core.data.graphRelations);
  profileOverrides.entries=profileOverrides.entries.filter(e=>e.groupId===groupId);
  relationOverrides.entries=relationOverrides.entries.filter(e=>e.groupId===groupId);
  const bindings=this.series.read(core).bindings.filter(row=>versions.has(row.characterId));
  let collection,collectionWarning;
  try{collection=this.library.collectionRelations?.(groupId);}catch{collectionWarning='集合关系资料不可读取，已保留角色包资料。';}
  const key=hash([groups,[...membership],options,bindings,profileOverrides,relationOverrides,collection?.hash,collectionWarning,
   profiles.map(({row,pack,profile,facts,warning,avatar})=>[row.characterId,row.version,row.name,pack?.manifest.presentation.localized,profile,facts,warning,avatar])]);
  const finish=({graph,sourceHandles})=>({graph:{...graph,warnings:[...graph.warnings,...Views.warnings(this.view(groupId))]},evidence:id=>{
   if(options.canon&&id.startsWith('canon:')&&Object.hasOwn(graph.sources,id))return Canon.evidence(id);
   const h=sourceHandles.get(id),meta=graph.sources[id];if(!h||!meta)throw Error('来源不属于当前分类或版本');
   if(h.collection)return {...meta,text:h.collection.text};
   if(!h.id)return {...meta,text:'此条来自角色包已收录的资料字段：'+h.field+'。资料包未声明逐条原文，不补造来源。'};
   const source=profiles.find(item=>item.row.characterId===h.characterId);
   let row;try{row=(source?.facts??source?.pack?.read('facts'))?.evidence?.[h.id];}catch{}
   if(!row)try{row=source?.pack?.read('dialogue')?.lines?.find(r=>r.id===h.id);}catch{}
   if(!row)return {...meta,text:'此来源已被资料包引用，但当前包未收录可直接显示的原文。请到角色档案查看原资料。'};
   return {...meta,actor:text(row.actor,120),text:text(row.zhHans||row.zhHant||row.en||row.ja)||'当前来源没有可显示的文本。',ja:text(row.ja)};
  }});
  const cacheId=JSON.stringify([groupId,!!options.canon,!!options.spoilers]);
  const cached=this.cache.get(cacheId);
  if(cached?.key===key)return finish(cached);
  const context=this.series.context(versions,{groups:membership,profiles:new Map(profiles.filter(p=>p.pack).map(p=>[p.row.characterId,p.profile])),bindings});
  const graph={formatVersion:1,groupId,groupName:group.name,groups,nodes:[],edges:[],sources:Object.create(null),warnings:[...profiles.flatMap(p=>p.warning?[p.warning]:[]),...(collectionWarning?[collectionWarning]:[])],coverage:'仅展示当前分类已安装角色及其资源包已收录人物；不是完整原作人物名单。'};
  const sourceHandles=new Map(),nodeById=new Map();
  const entityKey=id=>'entity:'+groupId+':'+id,keyFor=row=>entityKey(context.identities.get(row.characterId)?.entityId||row.characterId);
  const addNode=n=>{if(!nodeById.has(n.id)){if(graph.nodes.length>=LIMITS.nodes)throw Error('此分类人物超过首批读取上限');n.aliases=[];n.associations=[];nodeById.set(n.id,n);graph.nodes.push(n);}const node=nodeById.get(n.id);if(!node.aliases.includes(n.name))node.aliases.push(n.name);return node;};
  for(const {row,pack,avatar} of profiles){const own=context.identities.get(row.characterId),localized=pack?.manifest?.presentation?.localized||{},localizedNames=Object.fromEntries(['zh-CN','zh-HK','zh-TW','en'].flatMap(language=>typeof localized[language]?.name==='string'&&localized[language].name?[[language,localized[language].name]]:[]));addNode({id:keyFor(row),entityId:own?.entityId||row.characterId,groupId,name:row.name,localizedNames,role:'已安装角色',installed:true,associationStatus:own?.status||'installed',characterId:row.characterId,version:row.version,avatar:avatar||null,details:[],traits:[]});}
  for(const {row,profile:p,facts:declared} of profiles){
   let facts=array(p.canonFacts);
   if(Array.isArray(declared?.facts)){if(JSON.stringify(facts)!==JSON.stringify(declared.facts))graph.warnings.push(row.name+'：事实资料版本冲突，显示 facts。');facts=declared.facts;}
   const origin='character:'+row.characterId+'@'+row.version,selfId=keyFor(row),self=nodeById.get(selfId),persons=new Map(this.series.self(row.characterId,row.version,p).subjectIds.map(id=>[id,selfId]));
   function sourceRefs(ids,field){
    const declared=unique(array(ids).filter(id=>typeof id==='string'&&id.length<=160)).slice(0,100),refs=[];
    for(const id of declared){const key=origin+':evidence:'+id;if(!Object.hasOwn(graph.sources,key)){graph.sources[key]={id:key,title:id,characterName:row.name,version:row.version,kind:'原作证据',field};sourceHandles.set(key,{characterId:row.characterId,id,field});}refs.push(key);}
    if(!refs.length){const key=origin+':field:'+field;if(!Object.hasOwn(graph.sources,key)){graph.sources[key]={id:key,title:row.name+' · 角色包资料',characterName:row.name,version:row.version,kind:'包内设定（未声明逐条原文）',field};sourceHandles.set(key,{field});}refs.push(key);}return refs;
   }
   const addDetail=(node,kind,id,title,body,ids,conditions=[])=>{if(!body)return;node.details.push({id:origin+':'+id,kind,title:text(title,160),text:text(body),characterName:row.name,characterId:row.characterId,version:row.version,sources:sourceRefs(ids,id),conditions:array(conditions).filter(x=>typeof x==='string').slice(0,30)});};
   addDetail(self,'background','identity','身份与背景',p.identity?.summary,p.identity?.sourceIds);
   self.traits=array(p.traits).filter(t=>typeof t==='string').map(t=>text(t,200)).slice(0,50);
   for(const [i,t] of self.traits.entries())addDetail(self,'trait','trait-'+i,'性格与行动',t,[]);
   const relations=array(p.relationships);if(relations.length>LIMITS.nodes)throw Error('角色关系条目过多');
   for(const r of relations){
    if(typeof r.id!=='string'||!r.id||!text(r.name).trim()||persons.has(r.id))throw Error('角色资料中的人物标识重复或无效');
    const binding=this.series.resolve(row.characterId,row.version,r,versions,context),linked=binding.characterId?versions.get(binding.characterId):null;
    if(binding.warning)graph.warnings.push(binding.warning);
    if(r.characterId&&!linked&&membership.has(r.characterId)&&membership.get(r.characterId)!==groupId)throw Error('人物关系不能跨作品分类绑定');
    const id=linked?keyFor(linked):binding.entityId?entityKey(binding.entityId):'person:'+groupId+':'+row.characterId+':'+r.id;
    if(id===selfId)throw Error('人物关系不能绑定自身');persons.set(r.id,id);
    const target=addNode({id,entityId:binding.entityId||null,groupId,name:binding.entityId?Identity.name(binding.entityId)||text(r.name,100):text(r.name,100),role:binding.entityId==='example-work.player'?'当前桌宠使用者':text(r.role,200)||'资料人物',installed:false,associationStatus:binding.status,avatar:null,details:[],traits:[]});
    if(!target.aliases.includes(r.name))target.aliases.push(text(r.name,100));target.associations.push({characterId:row.characterId,characterName:row.name,version:row.version,relationId:r.id,status:binding.status,sourceHash:context.identities.get(row.characterId)?.hash??Identity.hash(p)});
    addDetail(target,'background','relation-'+r.id,'已收录背景',text(r.role)+'\n'+text(r.attitude),r.sourceIds,r.requiresGroups);
    graph.edges.push({id:origin+':relation:'+r.id,groupId,source:selfId,target:id,characterName:row.name,characterId:row.characterId,version:row.version,label:text(r.role,120)||'资料关联',text:text(r.attitude)||'角色包已声明的关联；未提供更多说明。',sources:sourceRefs(r.sourceIds,'relation-'+r.id),conditions:array(r.requiresGroups).filter(x=>typeof x==='string').slice(0,30),uncertain:false});
   }
   if(facts.length>LIMITS.details)throw Error('角色事实条目过多');
   for(const f of facts){const id=persons.get(f.subject),target=id?nodeById.get(id):f.subject==='world'?self:null;if(!target)continue;addDetail(target,f.subject==='world'?'world':'experience','fact-'+text(f.id,120),f.subject==='world'?'世界观资料':'已核对事实',f.text,f.sourceIds,f.requiresGroups);}
   for(const w of array(p.worldview).slice(0,100))addDetail(self,'world','world-'+text(w.id,120),w.topic,w.fact,w.sourceIds,w.requiresGroups);
   // Reviewed, explicit lateral relation from the existing fact. Preserve its uncertainty.
   if(row.characterId==='example-work.bunji'){
    const f=array(p.canonFacts).find(f=>f.id==='sasakichi-history'),a=persons.get('kumade'),b=persons.get('sasakichi');
    if(f&&a&&b&&String(f.text).includes('好像是亲方发小'))graph.edges.push({id:origin+':lateral:sasakichi-kumade',groupId,source:a,target:b,characterName:row.name,characterId:row.characterId,version:row.version,label:'好像是发小（未确证）',text:text(f.text),sources:sourceRefs(f.sourceIds,f.id),conditions:array(f.requiresGroups).filter(x=>typeof x==='string').slice(0,30),uncertain:true});
   }
  }
  if(collection){
   const endpoints=new Map();
   for(const node of collection.nodes){
    const member=collection.members.find(m=>m.characterId===node.characterId||m.entityId&&Identity.canonical(m.entityId)===Identity.canonical(node.entityId));
    const characterId=node.characterId??member?.characterId,entityId=Identity.canonical(node.entityId??member?.entityId??characterId);
    if(characterId&&membership.has(characterId)&&membership.get(characterId)!==groupId)throw Error('集合关系不能跨作品分类绑定');
    const installed=characterId?versions.get(characterId):context.entities.get(JSON.stringify([groupId,entityId]));
    const id=installed?keyFor(installed):entityId?entityKey(entityId):'person:'+groupId+':collection:'+node.id;
    endpoints.set(node.id,id);
    const target=addNode({id,entityId:entityId??null,groupId,name:node.name,role:node.role||'集合资料人物',installed:false,associationStatus:'declared',avatar:null,details:[],traits:[]});
    target.collection=true;
   }
   for(const edge of collection.edges){
    if(edge.spoiler&&!options.spoilers)continue;
    const source=endpoints.get(edge.source),target=endpoints.get(edge.target);
    if(source===target)throw Error('集合关系不能绑定自身');
    const sources=unique(edge.sourceIds||[]).map(id=>{
     const ref='collection:'+groupId+':evidence:'+id,source=collection.sources[id];
     graph.sources[ref]={id:ref,title:source.title,characterName:collection.name,version:collection.version,kind:'集合资料'};
     sourceHandles.set(ref,{collection:source});return ref;
    });
    graph.edges.push({id:'collection:'+groupId+':relation:'+edge.id,groupId,source,target,characterName:collection.name,
     version:collection.version,label:edge.label,basicLabel:edge.spoiler?undefined:edge.label,text:edge.text||'',sources,conditions:[],uncertain:false,collection:true});
   }
  }
  if(options.canon){
   try{Canon.project(graph,true);}
   catch(error){if(error.code!=='ENOENT')throw error;}
   if(graph.canon)graph.canon.spoilers=options.spoilers===true;
  }
  for(const n of graph.nodes){n.aliases=unique([...n.aliases,...Identity.aliases(n.entityId)]);if(n.entityId==='example-work.player')n.aliases=n.aliases.filter(a=>!['主角 / 当前玩家','主人公','主角'].includes(a));if(['example-work.president','example-work.player','example-work.protagonist','example-work.mother'].includes(n.entityId)&&!n.installed)n.name=Identity.name(n.entityId);}
  for(const n of graph.nodes)if(n.entityId==='example-work.player')n.role='当前桌宠使用者，与原作主人公分开';else if(n.entityId==='example-work.protagonist')n.role='原作主人公';else if(n.entityId==='example-work.mother')n.role='原作主角的母亲';
  const pairs=new Map();for(const claim of graph.edges){const key=[claim.source,claim.target].sort().join('|'),edge=pairs.get(key);if(edge){edge.claims.push(claim);edge.sources=unique([...edge.sources,...claim.sources]);edge.uncertain=edge.uncertain||claim.uncertain;}else pairs.set(key,{...claim,id:'pair:'+hash(key).slice(0,24),claims:[claim]});}
  for(const edge of pairs.values()){
   const reviewed=edge.claims.filter(c=>c.networkReviewed);edge.label=unique((reviewed.length?reviewed:edge.claims).map(c=>c.label)).join(' · ');
   edge.categories=unique(edge.claims.map(c=>c.category).filter(Boolean));if(!edge.categories.length)edge.categories=['other'];
   edge.attitudes={};for(const c of edge.claims){const directions=c.attitudes||(!c.networkReviewed&&c.text?{[c.source]:c.text}:{});for(const [id,value]of Object.entries(directions))if(value)edge.attitudes[id]=unique([...(edge.attitudes[id]||'').split('\n').filter(Boolean),value]).join('\n');}
  }
  graph.declarationCount=graph.edges.length;graph.edges=[...pairs.values()];graph.warnings=unique(graph.warnings);
  graph.editable=!!this.content.settings?.writeCore;Profiles.apply(graph,profileOverrides);

  if(graph.profileReview.length)graph.warnings.push(graph.profileReview.length+' 项本地人物编辑待复核，请查看顶部入口');
  if(options.canon&&groupId==='example-work'&&options.spoilers!==true){
   const people=graph.canon?Canon.manifest().people:[];
   const publicIds=new Set([...people.filter(p=>p.public).map(p=>p.id),'example-work.player']);
   const allEdges=graph.edges,safeEdges=allEdges.flatMap(e=>{const claims=e.claims.filter(c=>(c.networkReviewed||c.collection)&&c.basicLabel);if(!claims.length){if(![e.source,e.target].includes('entity:example-work:example-work.player'))return [];return [{id:e.id,groupId,source:e.source,target:e.target,label:'桌宠互动',categories:['other'],text:'',sources:[],claims:[],conditions:[],attitudes:{},uncertain:false,basic:true}];}return [{id:e.id,groupId,source:e.source,target:e.target,label:unique(claims.map(c=>c.basicLabel)).join(' · '),categories:unique(claims.map(c=>c.category)),text:'',sources:[],claims:[],conditions:[],attitudes:{},uncertain:false,basic:true}];});
   const safeNodes=new Set(safeEdges.flatMap(e=>[e.source,e.target]));graph.nodes=graph.nodes.filter(n=>n.installed||n.collection||publicIds.has(n.entityId)||safeNodes.has(n.id));
   for(const n of graph.nodes)n.hiddenRelationCount=allEdges.filter(e=>(e.source===n.id||e.target===n.id)&&e.claims.some(c=>!(c.networkReviewed||c.collection)||!c.basicLabel)).length;
   const safeNames=new Map(graph.nodes.map(n=>[n.id,n.original?.name||n.name]));graph.edges=safeEdges;
   graph.hiddenRelations=allEdges.reduce((sum,e)=>sum+e.claims.filter(c=>!(c.networkReviewed||c.collection)||!c.basicLabel).length,0);graph.hiddenDetails=graph.nodes.reduce((sum,n)=>sum+n.details.length,0);
   for(const n of graph.nodes){n.name=safeNames.get(n.id);n.role=n.installed?'已安装角色':n.entityId==='example-work.player'?'当前桌宠使用者':n.entityId==='example-work.protagonist'?'原作主人公':n.entityId==='example-work.mother'?'原作主角的母亲':'原作人物';n.roleUiKey=n.role;n.aliases=unique([n.name,...Identity.aliases(n.entityId)]);n.details=[];n.traits=[];n.original={name:n.name,role:n.role,aliases:[n.name],details:[]};n.profileEdit={fields:{},additions:[],changes:[]};n.associations=[];n.userEdited=false;}
   graph.sources={};graph.profileReview=[];graph.warnings=[];graph.declarationCount=graph.edges.length;graph.editable=false;
  }
  if(options.canon&&groupId==='example-work'&&!graph.canon)graph.warnings.push('当前安装仅提供角色包内的人物资料。');
  graph.relationEditable=!!this.content.settings?.writeCore;
  Relations.apply(graph,relationOverrides,{spoilers:!options.canon||options.spoilers===true});

  if(options.canon&&graph.groupId==='example-work'){graph.coverage='原作资料仍待语义与条件核对。'+(options.spoilers?' 已开启剧透资料。':` 已显示基础关系；另有${graph.hiddenRelations||0}条原作关系说明及${graph.hiddenLocalRelations||0}条本地关系、${graph.hiddenDetails||0}项资料因剧透隐藏。`);}
  for(const edge of graph.edges)if(edge.userEdited)edge.categories=unique([...(edge.categories||[]),'local']);
  if(graph.relationReview.length)graph.warnings.push(graph.relationReview.length+'项本地关系身份待复核，旧内容仍保留。');
  validate(graph);graph.revision=hash([key,graph]);
  if(!this.cache.has(cacheId)&&this.cache.size>=4)this.cache.delete(this.cache.keys().next().value);
  const result={key,graph:freeze(graph),sourceHandles};this.cache.set(cacheId,result);
  return finish(result);
 }
 save(input,options={}){
  const {graph}=this.snapshot(input.groupId,options);if(input.action?.startsWith('relation-')){if(input.revision!==graph.revision)throw Error('关系资料已改变，草稿已保留，请重新载入');return Relations.save(this.content.settings,graph,input,{spoilers:!options.canon||options.spoilers===true});}if(!graph.editable)throw Error('请先开启剧透资料，再编辑完整原文');if(input.revision!==graph.revision)throw Error('人物资料已在其他位置变化，草稿已保留，请重新载入后复核');
  return Profiles.save(this.content.settings,graph,input);
 }
 view(groupId){return Views.read(this.content.settings,groupId);}
 saveView(groupId,value){if(!this.groups().some(g=>g.id===groupId))throw Error('作品分类不存在');return Views.save(this.content.settings,groupId,value);}
}
module.exports={RelationshipGraph,validate,LIMITS};
