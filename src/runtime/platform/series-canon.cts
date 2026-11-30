// Bounded lazy access to build-time original-game quotations. Never reads game saves.
const fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'../../../assets/series-canon/example-work');
let index=null,evidenceCache=null;const cache=new Map();
function cachedManifest(){if(!index)index=JSON.parse(fs.readFileSync(path.join(ROOT,'index.json'),'utf8'));return index;}
function manifest(){return structuredClone(cachedManifest());}
function cachedRecords(entityId){
 const m=cachedManifest(),p=m.people.find(p=>p.id===entityId);if(!p)throw Error('原作人物不存在');
 const key=entityId.slice('example-work.'.length);if(!/^[a-z0-9-]+$/.test(key))throw Error('原作人物标识无效');
 if(!cache.has(key)){if(cache.size>=3)cache.delete(cache.keys().next().value);cache.set(key,JSON.parse(fs.readFileSync(path.join(ROOT,key+'.json'),'utf8')));}
 return cache.get(key);
}
function records(entityId){return structuredClone(cachedRecords(entityId));}
function page(entityId,offset=0){if(!Number.isSafeInteger(offset)||offset<0)throw Error('原作资料页码无效');const all=cachedRecords(entityId);return {total:all.length,offset,next:offset+20<all.length?offset+20:null,items:structuredClone(all.slice(offset,offset+20))};}
function evidence(id){if(!evidenceCache)evidenceCache=JSON.parse(fs.readFileSync(path.join(ROOT,'evidence.json'),'utf8'));const key=id.slice('canon:'.length),row=evidenceCache[key];if(!row)throw Error('原作来源不存在');return {title:key,actor:row.actor,text:row.text,ja:row.ja,locations:structuredClone(row.locations)};}
function project(graph,spoilers){
 if(graph.groupId!=='example-work')return;
 const m=cachedManifest();graph.canon={digest:m.sourceDigest,networkDigest:m.networkDigest,coverage:structuredClone(m.coverage),spoilers};
 for(const p of m.people){if(!spoilers&&!p.public)continue;const id='entity:example-work:'+p.id;let n=graph.nodes.find(n=>n.id===id);
  if(!n){n={id,entityId:p.id,groupId:graph.groupId,name:p.name,role:'原作说话者资料（身份待逐条核对）',installed:false,associationStatus:'canon',avatar:null,details:[],traits:[],aliases:[],associations:[]};graph.nodes.push(n);}
  n.aliases=[...new Set([...(n.aliases||[]),...p.aliases])];n.canonCount=p.count;
 }
 if(spoilers){
  const node=(key,name)=>{const entityId=key.startsWith('example-work.')?key:'example-work.'+key,id='entity:example-work:'+entityId;let n=graph.nodes.find(n=>n.id===id);if(!n){n={id,entityId,groupId:graph.groupId,name,role:'已整理原作资料人物',installed:false,associationStatus:'canon',avatar:null,details:[],traits:[],aliases:[name],associations:[]};graph.nodes.push(n);}return n;};
  const refs=ids=>ids.map(id=>{const key='canon:'+id;graph.sources[key]={id:key,title:id,characterName:'原作资料库',version:m.sourceDigest.slice(0,12),kind:'原作引文'};return key;});
  const identities=require('./series-identities.cjs');node('player',identities.name('example-work.player'));
  for(const p of m.reviewed||[]){const own=node(p.id,p.name);if(own.installed)continue;for(const d of p.details){const target=node(d.subject,d.subject===p.id.slice('example-work.'.length)?p.name:require('./series-identities.cjs').name('example-work.'+d.subject)||d.subject);target.details.push({...structuredClone(d),id:'canon:'+p.id+':'+d.id,characterName:p.name,version:m.sourceDigest.slice(0,12),sources:refs(d.sourceIds)});}
   for(const r of p.relations){const target=node(r.target,r.name);graph.edges.push({id:'canon:'+p.id+':'+r.id,source:own.id,target:target.id,groupId:graph.groupId,label:r.label,text:r.text,sources:refs(r.sourceIds),conditions:structuredClone(r.conditions),uncertain:r.uncertain,characterName:p.name,version:m.sourceDigest.slice(0,12)});}
  }
  for(const r of m.network||[]){const a=node(r.a,identities.name('example-work.'+r.a)||r.a),b=node(r.b,identities.name('example-work.'+r.b)||r.b);
   graph.edges.push({id:'canon:network:'+r.id,source:a.id,target:b.id,groupId:graph.groupId,label:r.label,basicLabel:r.basicLabel,category:r.category,networkReviewed:true,text:r.text,attitudes:{[a.id]:r.attitudes[0],[b.id]:r.attitudes[1]},sources:refs(r.sourceIds),conditions:[],conditionStatus:'完整触发条件未还原；关系说明引用原作台词',uncertain:false,characterName:'原作关系审定',version:m.networkDigest.slice(0,12)});
  }
 }
 graph.coverage='原作全量语料已索引；说话者标签及剧情条件仍有待核对项，不代表全原作语义或条件已还原。'+(spoilers?' 已开启剧透资料。':' 剧透资料默认隐藏。');
}
module.exports={manifest,records,page,project,evidence};
