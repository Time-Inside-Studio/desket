// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Read-only archive bound to one package. No active-package lookup or save context.
const fs=require('node:fs'),crypto=require('node:crypto');
const array=value=>Array.isArray(value)?value:[];
const object=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function features(pack){
  let profile={},files=[];try{profile=object(pack.read('profile'));}catch{}try{files=array(pack.read('archive')?.files);}catch{}
  return {archive:!!profile.identity||['traits','speech','canonFacts','relationships'].some(k=>array(profile[k]).length>0)||files.length>0,archiveDocuments:files.length>0};
}
function createArchive({pack,canon,shell,io=fs,projection}){
  if(!pack)throw Error('档案缺少明确角色包。');
  let legacyEvidence;
  const manifest=pack.manifest||{};
  function snapshot(){
    const warnings=[],read=(name,fallback)=>{try{
      const file=manifest.entrypoints?.[name];
      if(file){const absolute=pack.file(file);if(io.statSync(absolute).size>16*1024*1024)throw Error('资料过大');return JSON.parse(io.readFileSync(absolute,'utf8'));}
      return pack.read(name)??fallback;
    }catch{warnings.push('无法读取 '+name+'，已保留其余资料。');return fallback;}};
    const raw=object(pack.manifest?read('profile',{}):canon?.profile),factData=object(pack.manifest?read('facts',{}):legacyEvidence),index=object(read('archive',{})),premise=object(read('relationship',{}));
    const profile={...raw};for(const key of ['traits','speech','styleRules','catchphrases','worldview','scenarioRules','oocBoundaries'])profile[key]=array(raw[key]);
    const facts=Object.hasOwn(manifest.entrypoints||{},'facts')&&Array.isArray(factData.facts)?factData.facts:array(raw.canonFacts);
    if(Array.isArray(factData.facts)&&Array.isArray(raw.canonFacts)&&JSON.stringify(factData.facts)!==JSON.stringify(raw.canonFacts))warnings.push('事实资料版本冲突：显示 facts，未合并 profile.canonFacts。');
    const known=new Set(),files=array(index.files).filter(row=>{const valid=row&&typeof row.id==='string'&&row.id&&!known.has(row.id)&&['title','file','relative'].every(k=>typeof row[k]==='string');if(!valid){warnings.push('已忽略无效或重复的档案索引。');return false;}known.add(row.id);return true;}).map(row=>{
      let available=false,external=false,stamp=null;try{const absolute=pack.file(row.file),stat=io.statSync(absolute);available=stat.isFile();external=available&&!absolute.split(/[\\/]/).some(p=>p.endsWith('.asar'));stamp=[stat.size,stat.mtimeMs,stat.ctimeMs];}catch{}
      return {...row,available,external,readable:/\.(md|txt)$/i.test(row.file),stamp};
    });
    let effective=null;
    if(projection)try{effective=projection();}catch{warnings.push('人际网资料暂不可用，当前仅展示角色包原文；可重新读取。');}
    const localizedNames=Object.fromEntries(Object.entries(manifest.presentation?.localized||{}).filter(([,value])=>typeof value?.name==='string'&&value.name).map(([language,value])=>[language,value.name]));
    const identity={characterId:manifest.characterId,name:manifest.name||raw.identity?.name,version:manifest.packageVersion,localizedNames};
    const catalog={ok:true,identity,profile,facts,sections:object(raw.factSections),relationships:array(raw.relationships),premise,playerRelationship:raw.playerRelationship,files,topics:array(raw.topicCoverage),warnings,effective:effective?.data||null,features:{archive:!!raw.identity||facts.length>0||files.length>0,archiveDocuments:files.length>0}};
    catalog.revision=hash(catalog);return {catalog,factData,effective,read};
  }
  function fileFor(files,id){if(typeof id!=='string')throw Error('无效资料 ID。');const row=files.find(f=>f.id===id);if(!row)throw Error('无效资料 ID。');return {...row,absolute:pack.file(row.file)};}
  function document(files,id){const row=fileFor(files,id);if(!row.readable)throw Error('此文件请通过源文件入口阅读。');if(io.statSync(row.absolute).size>2*1024*1024)throw Error('文件过大，请打开源文件阅读。');return {ok:true,title:row.title,text:io.readFileSync(row.absolute,'utf8')};}
  async function read(command,id,options={}){
    try{
      const s=snapshot(),data=s.catalog;if(command==='catalog')return data;
      if(options?.revision&&options.revision!==data.revision)throw Error('资料或个人修改已变化，请重新读取档案。');
      if(command==='document')return document(data.files,id);
      if(command==='search'){
        if(typeof id!=='string'||id.length>100)throw Error('搜索词过长。');const query=id.trim().toLocaleLowerCase(),ids=[],warnings=[];
        if(query)for(const file of data.files.filter(f=>f.readable))try{if((file.title+'\n'+document(data.files,file.id).text).toLocaleLowerCase().includes(query))ids.push(file.id);}catch{warnings.push(file.title+' 无法搜索。');}
        return {ok:true,ids,warnings};
      }
      if(command==='evidence'){
        if(typeof id!=='string'||!id||id.length>600)throw Error('无效来源 ID。');
        if(id.startsWith('graph:')){
          if(!s.effective)throw Error('人际网来源已失效，请重新读取。');const result=s.effective.evidence(id.slice(6));
          return {ok:true,row:{id,actor:result.actor,zhHans:result.text,ja:result.ja}};
        }
        const dialogue=pack.manifest?object(s.read('dialogue',{})):{},row=array(dialogue.lines).find(r=>r.id===id)||(Object.hasOwn(s.factData.evidence||{},id)?s.factData.evidence[id]:null)||canon?.byId?.get(id)||(!pack.manifest?(legacyEvidence??=object(pack.read('facts'))).evidence?.[id]:null);
        if(!row)throw Error('此来源未收录可直接阅读的原文，请查看专题证据文件。');
        return {ok:true,row:Object.fromEntries(['id','actor','ja','zhHans','zhHant','en'].map(k=>[k,k==='id'?id:row[k]]))};
      }
      throw Error('不支持的资料操作。');
    }catch(error){return {error:error.code==='ENOENT'?'资料文件不存在。':error.message||'资料读取失败。'};}
  }
  async function open(id,action,options={}){
    try{
      if(!['open','reveal'].includes(action))throw Error('无效文件操作。');const data=snapshot().catalog;
      if(options?.revision&&options.revision!==data.revision)throw Error('资料或个人修改已变化，请重新读取档案。');
      const file=fileFor(data.files,id);if(file.absolute.split(/[\\/]/).some(p=>p.endsWith('.asar')))throw Error('资料位于应用归档中，不能直接打开。请在档案页阅读。');
      if(!io.statSync(file.absolute).isFile())throw Error('资料文件不存在。');
      if(action==='open'){if(await shell.openPath(file.absolute))throw Error('无法打开源文件，请先关联文本编辑器，或在文件夹中定位。');}else shell.showItemInFolder(file.absolute);
      return {ok:true};
    }catch(error){return {error:error.code==='ENOENT'?'资料文件不存在。':error.message||'打开资料失败。'};}
  }
  return {read,open};
}
function createProjection({library,content,characterId,version}){
  const repository=new (require('./platform/relationship-graph.cjs').RelationshipGraph)({library,content,readAvatar:()=>null}),groupId=content.groupFor(characterId);
  const result=repository.snapshot(groupId,{canon:true,spoilers:true,selection:{characterId,version}}),graph=result.graph;
  const self=graph.nodes.find(n=>n.characterId===characterId);if(!self)throw Error('所选角色不在人际网中。');
  const relations=graph.edges.filter(e=>e.source===self.id||e.target===self.id).map(e=>{
    const target=graph.nodes.find(n=>n.id===(e.source===self.id?e.target:e.source));
    return {id:e.id,name:target.name,role:e.label,attitude:e.attitudes?.[self.id]||e.text||'',sourceIds:e.sources.map(id=>'graph:'+id),requiresGroups:e.conditions||[],userEdited:!!e.userEdited,nodeId:target.id};
  });
  const ownPrefix='character:'+characterId+'@'+version+':',details=new Map(self.details.map(d=>[d.id,d]));
  for(const node of graph.nodes)for(const detail of node.details)if(detail.id.startsWith(ownPrefix))details.set(detail.id,detail);
  if(self.profileEdit?.fields?.role)details.set('local:role',{id:'local:role',kind:'background',title:'个人身份简介',text:self.role,userEdited:true,sources:[]});
  if(self.profileEdit?.fields?.aliases?.length)details.set('local:aliases',{id:'local:aliases',kind:'note',title:'个人别名',text:self.profileEdit.fields.aliases.join('、'),userEdited:true,sources:[]});
  return {data:{name:self.name,nodeId:self.id,groupId,version,revision:graph.revision,details:[...details.values()].map(d=>({...d,sourceIds:(d.sources||[]).map(id=>'graph:'+id)})),relationships:relations,warnings:graph.warnings,reviewCount:graph.profileReview.length+graph.relationReview.length},evidence:result.evidence};
}
function createLibraryArchive({library,content,shell}){
  return async(command,input={})=>{
    if(typeof input.characterId!=='string'||typeof input.version!=='string')throw Error('请选择角色及资源版本。');
    const pack=library.resolve(input.characterId,input.version);
    const archive=createArchive({pack,shell,projection:content?()=>createProjection({library,content,characterId:input.characterId,version:input.version}):undefined});
    return ['open','reveal'].includes(command)?archive.open(input.id,command,input):archive.read(command,input.id,input);
  };
}
module.exports={createArchive,createProjection,createLibraryArchive,features};
