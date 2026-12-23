// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {Worker}=require('node:worker_threads');
const {MemorySearch}=require('./memory-search.cjs');
const Recall=require('./memory-recall-facts.cjs');
const {embed,Qdrant}=require('./memory-backends.cjs');
const hash=value=>crypto.createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const clone=v=>structuredClone(v),FILE='memory-catalog-v1.json';
function content(m){
  const fields=[m.text,m.topics,m.sources,m.importance,!!m.pinned];
  if(m.origin || m.review || m.expiresAt || m.supersedes) fields.push(m.origin,m.review,m.expiresAt,m.supersedes);
  if(m.retired) fields.push(true);
  return hash(fields);
}
function keyFor(role,id){return role+':'+id;}
function pointId(key){const h=hash(key);return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20,32);}
function valid(data){
  if(data?.format!=='pet-memory-catalog'||data.version!==1||typeof data.profileId!=='string'||!Array.isArray(data.records)||!Array.isArray(data.tombstones)||!Array.isArray(data.links)||!Array.isArray(data.outbox)||!data.sources||typeof data.sources!=='object'||!Number.isSafeInteger(data.seq)||data.records.length>5000||data.tombstones.length>20000||data.links.length>5000||data.outbox.length>5000)throw Error('共享记忆目录损坏，已停止修改');
  const name=v=>typeof v==='string'&&v.length>0&&v.length<=100&&!/[\0\r\n]/.test(v),digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),key=v=>typeof v==='string'&&v.length<=250&&v.includes(':')&&!/[\0\r\n]/.test(v),strings=(v,max)=>Array.isArray(v)&&v.length<=max&&v.every(name);
  if(data.seq<0||!digest(data.profileId)||Array.isArray(data.sources)||Object.keys(data.sources).length>20000||data.tombstones.some(v=>!key(v))||new Set(data.tombstones).size!==data.tombstones.length)throw Error('记忆目录身份无效');
  for(const [k,s]of Object.entries(data.sources))if(!s||!name(s.role)||!name(s.id)||k!==keyFor(s.role,s.id)||!digest(s.revision))throw Error('记忆来源无效');
  for(const r of data.records)if(!r||!name(r.id)||!name(r.ownerRoleId)||r.key!==keyFor(r.ownerRoleId,r.id)||typeof r.text!=='string'||!r.text.trim()||r.text.length>600||!strings(r.topics,8)||!strings(r.sources,12)||!Number.isFinite(r.importance)||!digest(r.revision)||r.revision!==content(r)||!['profile','roles'].includes(r.scope?.kind)||r.scope.kind==='roles'&&(!strings(r.scope.roleIds,24)))throw Error('共享记忆范围无效');
  if(new Set(data.records.map(r=>r.key)).size!==data.records.length)throw Error('共享记忆身份重复');
  for(const l of data.links)if(!l||!name(l.id)||!name(l.role)||!key(l.key)||!l.key.startsWith(l.role+':')||!digest(l.revision)||![l.subject,l.predicate,l.object].every(name))throw Error('记忆关联无效');
  for(const o of data.outbox)if(!o||!name(o.id)||!key(o.key)||!['upsert','delete'].includes(o.kind)||!Number.isInteger(o.attempts)||o.attempts<0||o.attempts>6||o.targets!==undefined&&(!Array.isArray(o.targets)||o.targets.some(k=>!digest(k))))throw Error('记忆同步任务无效');
  data.destinations??={};if(typeof data.destinations!=='object'||Array.isArray(data.destinations)||Object.keys(data.destinations).length>64)throw Error('远端索引位置无效');
  for(const [id,d]of Object.entries(data.destinations))if(!digest(id)||!digest(d.model)||typeof d.baseUrl!=='string'||typeof d.collection!=='string'||!/^pet_[a-zA-Z0-9_-]{1,60}$/.test(d.collection)||!Number.isInteger(d.dimensions)||d.dimensions<1||d.dimensions>8192||d.connectionId!==null&&!name(d.connectionId)||Object.hasOwn(d,'key'))throw Error('远端索引位置无效');
  return data;
}
class MemoryEngine{
  constructor(settings){this.settings=settings;this.root=settings.root;this.contexts=new Map();this.closed=false;this.pending=new Map();this.serial=0;this.status={};this.backoff=0;this.queryCache=new Map();this.vectorCache=new Map();this.vectorBytes=0;this.controller=new AbortController();}
  read(){const {readSafe}=require('./platform/settings-repository.cjs');const raw=readSafe(this.root,path.join(this.root,FILE));return {data:raw?valid(JSON.parse(raw)):{format:'pet-memory-catalog',version:1,profileId:hash(this.root),seq:0,sources:{},records:[],links:[],tombstones:[],outbox:[]},revision:hash(raw||'')};}
  change(fn){if(this.closed)throw Error('记忆服务已关闭');const {data,revision}=this.read(),result=fn(data);data.seq++;valid(data);require('./platform/settings-repository.cjs').atomic(this.root,path.join(this.root,FILE),data,revision);return result;}
  options(){return this.settings.resolvedExtensions();}
  snapshotValid(role,store,snapshot,session){const current=new Map(this.eligible(role,store,undefined,session).map(m=>[m.key,m.revision]));return snapshot.every(m=>current.get(m.key)===m.revision);}
  register(role,store){this.contexts.set(role,store);return ()=>{if(this.contexts.get(role)===store)this.contexts.delete(role);};}
  sourceValid(row,data){
    if(row.imported===true)return Recall.visible([row]).length>0 && content(row)===row.revision;
    const source=data.sources[row.key];
    if(!source||source.revision!==row.revision)return false;
    const matches=memory=>memory.id===source.id&&content(memory)===row.revision;
    const live=this.contexts.get(source.role);
    if(live)return Recall.visible(live.data.memories).some(matches);
    const location=this.settings.profiles?.findPrimary(source.role);
    if(!location||!this.settings.database)return false;
    try{return Recall.visible(this.settings.database.listMemories(location.profile.profileId)).some(matches);}catch{return false;}
  }
  overview(){const {data}=this.read();return {seq:data.seq,records:data.records.map(r=>({key:r.key,text:r.text,scope:r.scope,ownerRoleId:r.ownerRoleId})),pending:data.outbox.length,status:{...this.status}};}
  authorize(key,scope,seq){if(!['profile','roles'].includes(scope?.kind)||scope.kind==='roles'&&(!Array.isArray(scope.roleIds)||scope.roleIds.length>24||scope.roleIds.some(r=>typeof r!=='string'||r.length>100)))throw Error('共享授权范围无效');this.change(d=>{if(d.seq!==seq)throw Error('共享目录已改变，请重新载入');const row=d.records.find(r=>r.key===key);if(!row||d.tombstones.includes(key))throw Error('共享记录已失效');row.scope=clone(scope);this.enqueue(d,key,'delete');});}
  sync(role,store){
    const {data}=this.read(),rows=new Map(store.data.memories.map(m=>[keyFor(role,m.id),m])),before=Object.entries(data.sources).filter(([,r])=>r.role===role),removed=before.filter(([k])=>!rows.has(k)&&!data.tombstones.includes(k)).map(([k])=>k);
    const changed=[...rows].filter(([k,m])=>!data.tombstones.includes(k)&&data.sources[k]?.revision!==content(m));if(!removed.length&&!changed.length)return;
    this.change(d=>{for(const k of removed)this.eraseIn(d,k);for(const [k,m]of changed){const existed=!!d.sources[k];d.sources[k]={role,id:m.id,revision:content(m)};d.links=d.links.filter(l=>l.key!==k||l.revision===hash(m.text));const shared=d.records.find(r=>r.key===k);if(shared)Object.assign(shared,clone(m),{key:k,revision:content(m)});this.enqueue(d,k,existed?'delete':'upsert');}});for(const k of removed)this.removeCache(k);for(const [k]of changed)if(data.sources[k])this.removeCache(k);
  }
  enqueue(d,key,kind){const previous=d.outbox.find(o=>o.key===key);d.outbox=d.outbox.filter(o=>o.key!==key);d.outbox.push({id:crypto.randomUUID(),key,kind:previous?.kind==='delete'?'delete':kind,attempts:0,targets:[...new Set([...(previous?.targets||[]),...Object.keys(d.destinations||{})])]});}
  eraseIn(d,key){if(!d.tombstones.includes(key))d.tombstones.push(key);d.records=d.records.filter(r=>r.key!==key);d.links=d.links.filter(r=>r.key!==key);delete d.sources[key];this.enqueue(d,key,'delete');}
  forget(role,id){const key=keyFor(role,id);this.change(d=>this.eraseIn(d,key));this.removeCache(key);}
  removeCache(key){for(const [file,v]of this.vectorCache)if(file.includes(path.sep+hash(key)+path.sep)){this.vectorBytes-=v.byteLength;this.vectorCache.delete(file);}const root=path.join(this.root,'memory-index-v1'),{safePath}=require('./platform/settings-repository.cjs');safePath(this.root,root);if(!fs.existsSync(root))return;for(const model of fs.readdirSync(root)){if(!/^[a-f0-9]{64}$/.test(model))continue;const target=path.resolve(root,model,hash(key));safePath(this.root,target);if(fs.existsSync(target))fs.rmSync(target,{recursive:true,force:true});}}
  eligible(role,store,data=this.read().data,session={}){
    if(session.memoryPolicy==='isolated')return [];
    const rows=Recall.visible(store.data.memories,session).filter(m=>!data.tombstones.includes(keyFor(role,m.id))).map(m=>{const shared=data.records.find(r=>r.key===keyFor(role,m.id));return {...clone(m),key:keyFor(role,m.id),revision:content(m),readers:shared?.scope.kind==='profile'?['*']:[role,...shared?.scope.roleIds||[]],scope:{kind:'private'}};});
    for(const m of data.records)if(m.ownerRoleId!==role&&!data.tombstones.includes(m.key)&&this.sourceValid(m,data)&&(m.scope.kind==='profile'||m.scope.roleIds.includes(role))&&!rows.some(r=>r.key===m.key))rows.push({...clone(m),id:m.key,readers:m.scope.kind==='profile'?['*']:m.scope.roleIds});return rows;
  }
  share(role,store,id,scope){
    if(!scope||!['profile','roles','private'].includes(scope.kind)||scope.kind==='roles'&&(!Array.isArray(scope.roleIds)||!scope.roleIds.length||scope.roleIds.length>24||scope.roleIds.some(s=>typeof s!=='string'||s.length>100)))throw Error('共享范围无效');
    const m=store.data.memories.find(m=>m.id===id),key=keyFor(role,id);if(!m || m.review)throw Error('请选择已确认的记忆');this.sync(role,store);
    this.change(d=>{if(d.tombstones.includes(key))throw Error('此来源已遗忘');d.records=d.records.filter(r=>r.key!==key);if(scope.kind!=='private')d.records.push({...clone(m),key,revision:content(m),ownerRoleId:role,scope:clone(scope)});this.enqueue(d,key,'delete');});
  }
  link(role,store,{memoryId,subject,predicate,object,removeId}){
    if(removeId){this.change(d=>{d.links=d.links.filter(l=>l.id!==removeId||l.role!==role);});return;}
    if(!store.data.memories.some(m=>m.id===memoryId)||[subject,predicate,object].some(s=>typeof s!=='string'||!s.trim()||s.length>100))throw Error('关联需要本角色记忆及有效实体名称');
    this.change(d=>d.links.push({id:crypto.randomUUID(),role,key:keyFor(role,memoryId),revision:hash(store.data.memories.find(m=>m.id===memoryId).text),subject:subject.trim(),predicate:predicate.trim(),object:object.trim()}));
  }
  view(role,store){const {data}=this.read();return {seq:data.seq,index:this.indexPlan(role,store),shared:data.records.filter(r=>r.ownerRoleId===role).map(r=>({id:r.id,scope:r.scope})),received:this.eligible(role,store,data).filter(r=>r.scope.kind!=='private').map(r=>({id:r.key,text:r.text,scope:r.scope,ownerRoleId:r.ownerRoleId})),links:data.links.filter(l=>l.role===role),pending:data.outbox.length,status:{...this.status},localForgotten:data.tombstones.filter(k=>k.startsWith(role+':')).map(k=>k.slice(role.length+1))};}
  cacheFile(model,key,revision){const folder=path.join(this.root,'memory-index-v1',model,hash(key));return path.join(folder,revision+'.bin');}
  cacheVector(file,vector){const old=this.vectorCache.get(file);if(old)this.vectorBytes-=old.byteLength;this.vectorCache.delete(file);const stored=Float32Array.from(vector);this.vectorCache.set(file,stored);this.vectorBytes+=stored.byteLength;while(this.vectorBytes>64*1024*1024){const key=this.vectorCache.keys().next().value;this.vectorBytes-=this.vectorCache.get(key).byteLength;this.vectorCache.delete(key);}return stored;}
  pruneCache(maxBytes=256*1024*1024){const root=path.join(this.root,'memory-index-v1'),{safePath}=require('./platform/settings-repository.cjs'),files=[];safePath(this.root,root);if(!fs.existsSync(root))return;let total=0;for(const model of fs.readdirSync(root)){if(!/^[a-f0-9]{64}$/.test(model))continue;const modelRoot=path.join(root,model);safePath(this.root,modelRoot);for(const key of fs.readdirSync(modelRoot)){if(!/^[a-f0-9]{64}$/.test(key))continue;const folder=path.join(modelRoot,key);safePath(this.root,folder);for(const revision of fs.readdirSync(folder)){if(!/^[a-f0-9]{64}\.bin$/.test(revision))continue;const file=path.join(folder,revision);safePath(this.root,file);const stat=fs.statSync(file);total+=stat.size;files.push({file,size:stat.size,time:stat.mtimeMs});}}}for(const f of files.sort((a,b)=>a.time-b.time)){if(total<=maxBytes)break;safePath(this.root,f.file);fs.unlinkSync(f.file);const cached=this.vectorCache.get(f.file);if(cached){this.vectorBytes-=cached.byteLength;this.vectorCache.delete(f.file);}total-=f.size;}return {bytes:total,limit:maxBytes};}
  indexPlan(role,store){const config=this.options().embedding,rows=this.eligible(role,store),model=hash([config.baseUrl,config.model,config.revision,config.dimensions]);let cached=0;for(const row of rows)try{const file=this.cacheFile(model,row.key,row.revision);require('./platform/settings-repository.cjs').safePath(this.root,file);if(fs.statSync(file).size===config.dimensions*4)cached++;}catch{}return {enabled:config.enabled,total:rows.length,cached,pending:rows.length-cached,dimensions:config.dimensions,model:config.model,service:config.baseUrl||''};}
  async rebuild(role,store,signal){this.resume();this.sync(role,store);const config=this.options().embedding;if(!config.enabled)throw Error('请先在平台设置中启用向量模型');const rows=this.eligible(role,store),combined=AbortSignal.any([this.controller.signal,...[signal].filter(Boolean)]);this.status.index='重建中：'+rows.length+'条';try{await this.vectors(rows,config,combined);this.pruneCache();this.status.index='重建完成';return this.indexPlan(role,store);}catch(error){this.status.index=combined.aborted?'重建已取消，已完成缓存保留':error.message;throw error;}}
  loadVector(model,row,dimensions){const file=this.cacheFile(model,row.key,row.revision);const cached=this.vectorCache.get(file);if(cached?.length===dimensions)return cached;try{require('./platform/settings-repository.cjs').safePath(this.root,file);if(fs.statSync(file).size!==dimensions*4)return null;const bytes=fs.readFileSync(file),vector=Float32Array.from({length:dimensions},(_,i)=>bytes.readFloatLE(i*4));return vector.every(Number.isFinite)&&vector.some(n=>n!==0)?this.cacheVector(file,vector):null;}catch{return null;}}
  saveVector(model,row,vector){const file=this.cacheFile(model,row.key,row.revision),{safePath}=require('./platform/settings-repository.cjs');safePath(this.root,file);safePath(this.root,file+'.tmp');fs.mkdirSync(path.dirname(file),{recursive:true});const bytes=Buffer.alloc(vector.length*4);vector.forEach((n,i)=>bytes.writeFloatLE(n,i*4));fs.writeFileSync(file+'.tmp',bytes);fs.renameSync(file+'.tmp',file);this.cacheVector(file,vector);for(const old of fs.readdirSync(path.dirname(file)))if(old!==path.basename(file)&&/^[a-f0-9]{64}\.bin$/.test(old)){const target=path.join(path.dirname(file),old);safePath(this.root,target);fs.unlinkSync(target);}}
  async vectors(rows,config,signal){const model=hash([config.baseUrl,config.model,config.revision,config.dimensions]),result=new Map(),missing=[];for(const r of rows){const v=this.loadVector(model,r,config.dimensions);if(v)result.set(r.key,v);else missing.push(r);}
    for(let i=0;i<missing.length;i+=16){if(signal?.aborted)throw Error('记忆请求已取消');const batch=missing.slice(i,i+16),vectors=await embed(config,batch.map(r=>r.text),signal);if(signal?.aborted||this.closed)throw Error('记忆请求已取消');const current=this.read().data;batch.forEach((r,j)=>{if(!current.tombstones.includes(r.key)){this.saveVector(model,r,vectors[j]);result.set(r.key,vectors[j]);}});this.status.index='已编码 '+Math.min(i+16,missing.length)+' / '+missing.length;}if(missing.length)this.pruneCache();return {model,result};}
  score(query,rows,signal){if(!this.worker){this.worker=new Worker(path.join(__dirname,'memory-vector-worker.cjs'));this.worker.on('message',({id,scores})=>{const task=this.pending.get(id);if(task){this.pending.delete(id);task.resolve(scores);}});this.worker.on('error',()=>{for(const p of this.pending.values())p.reject(Error('向量检索线程失败'));this.pending.clear();this.worker=null;});this.worker.unref();}
    const id=++this.serial;return new Promise((resolve,reject)=>{const abort=()=>{this.pending.delete(id);signal?.removeEventListener('abort',abort);reject(Error('记忆请求已取消'));};const failed=error=>{signal?.removeEventListener('abort',abort);reject(error);};this.pending.set(id,{resolve:value=>{signal?.removeEventListener('abort',abort);resolve(value);},reject:failed});signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}this.worker.postMessage({id,query,rows});});}
  async search(role,store,query,{signal,timelineOrder=null,memoryPolicy='timeline',session={memoryPolicy,timelineOrder}}={}){
    if(this.closed||signal?.aborted)throw Error('记忆请求已取消');
    signal=AbortSignal.any([this.controller.signal,...[signal].filter(Boolean)]);
    this.sync(role,store);
    const snapshot=this.read().data;
    if(session.memoryPolicy==='isolated' || store.data.useMemories===false)return {items:[],snapshot:[],limits:Recall.limits,eligible:0,characters:0,omitted:{count:0,characters:0}};
    const rows=this.eligible(role,store,snapshot,session);
    const index=new MemorySearch(rows.map(row=>({...row,id:row.key})));
    const fusion=Recall.createRecallFusion(rows,query,snapshot.links,index.explain(query).items,hash);
    const options=this.options();let model,vectors,qvec;
    if(options.embedding.enabled)try{
      const built=await this.vectors(rows,options.embedding,signal);model=built.model;vectors=built.result;
      const qkey=hash([model,role,rows.map(row=>[row.key,row.revision,row.readers]),query]);qvec=this.queryCache.get(qkey);
      if(!qvec){[qvec]=await embed(options.embedding,[query],signal);this.queryCache.set(qkey,qvec);if(this.queryCache.size>32)this.queryCache.delete(this.queryCache.keys().next().value);}
      fusion.vectors(await this.score(qvec,[...vectors].map(([key,vector])=>({key,vector})),signal));this.status.embedding='可用';
    }catch(error){if(signal?.aborted)throw error;this.status.embedding=error.message;}
    if(options.backend.enabled&&qvec)try{
      const backend=this.remote(options,model);await backend.ensure(options.embedding.dimensions,signal);await this.flush({rows,vectors,model,signal});
      fusion.external(await backend.search(qvec,{profileId:snapshot.profileId,roleId:role,ids:rows.map(row=>pointId(row.key))},signal));this.status.backend='已连接';
    }catch(error){if(signal?.aborted)throw error;this.status.backend=error.message;this.schedule();}
    if(signal?.aborted||this.closed)throw Error('记忆请求已取消');
    return {...fusion.finish(this.eligible(role,store,undefined,session)),fallback:options.embedding.enabled&&this.status.embedding!=='可用'?'embedding-unavailable':null,status:{...this.status}};
  }
  remote(options,model){const identity=hash([options.backend,model]);if(this.remoteId!==identity){this.backend=new Qdrant(options.backend,model);this.remoteId=identity;}return this.backend;}
  destination(options,model){const d={connectionId:options.backend.connectionId||null,baseUrl:options.backend.baseUrl,collection:options.backend.collection,model,dimensions:options.embedding.dimensions},id=hash(d);if(!this.read().data.destinations?.[id])this.change(data=>{data.destinations??={};data.destinations[id]=d;for(const key of new Set([...Object.keys(data.sources),...data.records.map(r=>r.key)]))if(!data.tombstones.includes(key))this.enqueue(data,key,'upsert');});return id;}
  previousRemote(destination,options){let config;if(destination.connectionId){const c=this.settings.core().data.connections.find(c=>c.id===destination.connectionId);if(c&&c.baseUrl===destination.baseUrl)config={...destination,key:this.settings.secret(c)};else if(destination.baseUrl===options.backend.baseUrl)config={...destination,key:options.backend.key};else throw Error('旧外部副本待删除：请恢复原连接地址与凭据');}else if(destination.baseUrl===options.backend.baseUrl)config={...destination,key:options.backend.key};else throw Error('旧外部副本待删除：原服务连接不可用');return new Qdrant(config,destination.model);}
  remoteReferences(id){return Object.values(this.read().data.destinations||{}).some(d=>d.connectionId===id)?[{characterId:'platform',name:'外部记忆副本及删除账本'}]:[];}
  flush(input={}){if(this.flushTask)return this.flushTask;const task=this.runFlush(input);this.flushTask=task;task.then(()=>{if(this.flushTask===task)this.flushTask=null;},()=>{if(this.flushTask===task)this.flushTask=null;});return task;}
  async runFlush({rows=[],vectors=new Map(),model,signal}={}){
    if(this.flushing||this.closed||this.controller.signal.aborted)return;signal=AbortSignal.any([this.controller.signal,...[signal].filter(Boolean)]);const options=this.options();if(!options.backend.enabled)return;model||=hash([options.embedding.baseUrl,options.embedding.model,options.embedding.revision,options.embedding.dimensions]);const backend=this.remote(options,model);this.flushing=true;
    let readyKeys=new Set();try{this.destination(options,model);await backend.ensure(options.embedding.dimensions,signal);const local=new Map(rows.map(r=>[r.key,r]));for(const [role,store]of this.contexts)for(const r of this.eligible(role,store))local.set(r.key,r);const catalogue=this.read().data;for(const r of catalogue.records)if(!local.has(r.key)&&!catalogue.tombstones.includes(r.key)&&this.sourceValid(r,catalogue)&&(r.scope.kind==='profile'||r.scope.roleIds.length))local.set(r.key,{...r,readers:r.scope.kind==='profile'?['*']:r.scope.roleIds});readyKeys=new Set(local.keys());
      for(const op of this.read().data.outbox.filter(o=>o.attempts<6&&(o.kind==='delete'||local.has(o.key))).slice(0,8)){
        const state=this.read().data,row=local.get(op.key);if(op.kind==='delete'||state.tombstones.includes(op.key)){for(const d of Object.values(state.destinations||{})){const remote=this.previousRemote(d,options);await remote.ensure(d.dimensions,signal);await remote.remove(pointId(op.key),signal);}}
        else{let vector=vectors.get(row.key)||this.loadVector(model,row,options.embedding.dimensions);if(!vector){const built=await this.vectors([row],options.embedding,signal);vector=built.result.get(row.key);}if(!vector)throw Error('等待有效记忆向量');await backend.put({id:pointId(row.key),vector,payload:{profileId:state.profileId,key:row.key,revision:row.revision,readers:row.readers||[row.ownerRoleId],text:row.text}},signal);const latest=this.read().data;if(latest.tombstones.includes(op.key)||!latest.outbox.some(o=>o.id===op.id)){await backend.remove(pointId(op.key),signal);continue;}}
        this.change(d=>{d.outbox=d.outbox.filter(o=>o.id!==op.id);});
        if(op.kind==='delete'&&!state.tombstones.includes(op.key)&&(row||state.sources[op.key]))this.change(d=>this.enqueue(d,op.key,'upsert'));
      }this.backoff=0;this.status.backend='已连接';
    }catch(error){this.status.backend=error.message;if(!this.closed&&!signal?.aborted)this.change(d=>{for(const op of d.outbox.slice(0,8))op.attempts=Math.min(6,op.attempts+1);});throw error;}finally{this.flushing=false;if(!this.closed&&this.read().data.outbox.some(o=>o.attempts<6&&(o.kind==='delete'||readyKeys.has(o.key))))this.schedule();}
  }
  schedule(){if(this.timer||this.closed||this.controller.signal.aborted)return;this.timer=setTimeout(()=>{this.timer=null;if(this.closed)return;void this.flush({signal:this.controller.signal}).catch(()=>{});},Math.min(300000,10000*2**Math.min(this.backoff++,5)));this.timer.unref?.();}
  retry(){this.change(d=>{for(const op of d.outbox)op.attempts=0;});return this.flush({signal:this.controller.signal});}
  pause(){clearTimeout(this.timer);this.timer=null;this.queryCache.clear();this.vectorCache.clear();this.vectorBytes=0;this.controller.abort();}
  async quiesce(){this.pause();await this.flushTask?.catch(()=>{});}
  resume(){if(this.controller.signal.aborted&&!this.closed)this.controller=new AbortController();}
  backup(){const data=this.read().data;return {format:'pet-shared-memory-backup',version:1,profileId:data.profileId,records:clone(data.records),links:clone(data.links.filter(l=>data.records.some(r=>r.key===l.key))),tombstones:[...data.tombstones],destinations:clone(data.destinations||{})};}
  restore(input){if(input?.format!=='pet-shared-memory-backup'||input.version!==1||!Array.isArray(input.records)||!Array.isArray(input.tombstones)||!Array.isArray(input.links)||input.records.length>5000||input.tombstones.length>20000||input.tombstones.some(k=>typeof k!=='string'||k.length>300))throw Error('共享备份无效');this.change(d=>{d.destinations={...d.destinations,...clone(input.destinations||{})};d.tombstones=[...new Set([...d.tombstones,...input.tombstones])];d.links=d.links.filter(l=>!d.tombstones.includes(l.key));d.records=d.records.filter(r=>!d.tombstones.includes(r.key));for(const row of input.records)if(!d.tombstones.includes(row.key)&&!d.records.some(r=>r.key===row.key)){if(typeof row.ownerRoleId!=='string'||row.key!==keyFor(row.ownerRoleId,row.id)||row.revision!==content(row))throw Error('备份来源身份无效');d.records.push({...clone(row),imported:true,scope:{kind:'roles',roleIds:[]}});}for(const l of input.links)if(d.records.some(r=>r.key===l.key)&&!d.links.some(r=>r.id===l.id))d.links.push(l);d.outbox=d.outbox.filter(o=>o.kind==='delete');for(const key of d.tombstones)this.enqueue(d,key,'delete');});}
  async close(){this.closed=true;clearTimeout(this.timer);this.controller.abort();for(const p of this.pending.values())p.reject(Error('记忆服务已关闭'));this.pending.clear();await this.flushTask?.catch(()=>{});await this.worker?.terminate();this.worker=null;}
}
module.exports={MemoryEngine,FILE,valid,pointId,content};
