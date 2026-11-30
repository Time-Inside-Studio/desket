// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Durable generation pointer + immutable objects. No package payload is visible
// to adapters until the registry pointer commits its transaction generation.
const path = require('node:path');
const crypto = require('node:crypto');
const C = require('./package-contract.cjs');
const P = require('./package-files.cjs');
const A = require('./package-archive.cjs');
const D = require('./package-dependencies.cjs');
const semver = require('semver');
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
function empty() { return {format: 'pet-package-manager-registry', version: 1, generation: 0, records: [], active: {}, deliveries: []}; }
function disk(root,incoming){const needed=incoming.reduce((n,r)=>n+r.bytes+3*C.LIMITS.metadata+(r.engine?r.archiveBytes||C.LIMITS.character.archive:0),0),stat=P.fs.statfsSync(root),free=Number(stat.bavail)*Number(stat.bsize);C.need(free>=needed+64*1024*1024,'pkg-disk-space',{needed,free});return {needed,free};}
function validate(state) {
  C.need(state?.format === 'pet-package-manager-registry' && state.version === 1 && Number.isSafeInteger(state.generation) && state.generation >= 0 && Array.isArray(state.records) && state.records.length <= 2048 &&
    state.active && typeof state.active === 'object' && !Array.isArray(state.active) && Array.isArray(state.deliveries), 'pkg-registry-damaged');
  const identities = new Set(), owners = new Map();
  for (const r of state.records) {
    const m = r.manifest, identity = C.versionKey(m);
    C.need(C.TYPES.includes(m.packageType) && semver.valid(m.version) && /^[a-z][a-z0-9.-]+$/.test(m.packageId) &&
      typeof m.publisherId === 'string' && HASH.test(r.contentHash) && Array.isArray(r.index) && Array.isArray(r.locks) && !identities.has(identity), 'pkg-registry-damaged');
    identities.add(identity); C.need(!owners.has(C.key(m)) || owners.get(C.key(m)) === m.publisherId, 'pkg-registry-publisher'); owners.set(C.key(m), m.publisherId);
    C.need(['local-unsigned', 'trusted', 'legacy-unverified'].includes(r.trust?.status), 'pkg-registry-damaged');
    if(r.legacyMediaId!==undefined)C.need(UUID.test(r.legacyMediaId)&&m.packageType==='asset-extension'&&m.contentKind==='media'&&m.packageId==='local.media.'+r.legacyMediaId.replaceAll('-',''),'pkg-registry-damaged');
  }
  for (const [key, contentHash] of Object.entries(state.active)) C.need(state.records.some(r => C.key(r.manifest) === key && r.contentHash === contentHash), 'pkg-registry-damaged');
  if(state.pluginData!==undefined){
    C.need(state.pluginData&&typeof state.pluginData==='object'&&!Array.isArray(state.pluginData),'pkg-registry-damaged');const refs=new Set();
    for(const [key,ref] of Object.entries(state.pluginData)){const id=key.startsWith('function-plugin:')?key.slice('function-plugin:'.length):'';C.need(id.length<=100&&ID.test(id)&&typeof ref==='string'&&UUID.test(ref)&&!refs.has(ref),'pkg-registry-damaged');refs.add(ref);}
  }
  if(state.pluginDataOwners!==undefined){
    C.need(state.pluginDataOwners&&typeof state.pluginDataOwners==='object'&&!Array.isArray(state.pluginDataOwners),'pkg-registry-damaged');
    for(const [key,owner] of Object.entries(state.pluginDataOwners))C.need(Object.hasOwn(state.pluginData||{},key)&&typeof owner==='string'&&owner.length<=100&&ID.test(owner)&&state.records.filter(r=>C.key(r.manifest)===key).every(r=>r.manifest.publisherId===owner),'pkg-registry-damaged');
  }
  C.need(state.deliveries.every(d => UUID.test(d.id) && HASH.test(d.archiveHash) && HASH.test(d.contentHash)), 'pkg-registry-damaged');
  return state;
}
function checkPluginDataOwner(state,manifest){
  if(manifest.packageType!=='function-plugin')return;
  const key=C.key(manifest);if(!state.pluginData?.[key])return;
  const owner=state.pluginDataOwners?.[key],installed=state.records.filter(r=>C.key(r.manifest)===key);
  C.need(owner||installed.length,'pkg-plugin-data-owner-unknown');
  C.need((owner||installed[0].manifest.publisherId)===manifest.publisherId,'pkg-publisher-conflict');
}
class PackageRegistry {
  constructor(root, {hostVersion, sdkVersion = ['0.1.0','0.2.0','0.3.0','0.4.0','0.5.0','0.6.0','0.7.0','0.8.0','0.9.0','0.10.0'], trustedKeys = new Map(), revokedKeyIds = new Set(), source, updateTrust, hooks = {}, inUse = () => [], available = () => [], validateContent = async () => {}} = {}) {
    this.root = path.resolve(root, 'package-manager'); this.file = path.join(this.root, 'registry.json');
    this.options = {hostVersion, sdkVersion, trustedKeys, revokedKeyIds, source, updateTrust};
    this.hooks = hooks; this.inUse = inUse; this.available = available; this.validateContent = validateContent; this.previews = new Map(); this.error = null;
    try { P.directory(this.root); this.withLock(() => this.recover()); this.load(); } catch (e) { this.error = e.code || 'pkg-registry-io'; this.state = empty(); }
  }
  withLock(action) {
    const file = path.join(this.root, 'write.lock'); let fd;
    try { fd = P.fs.openSync(file, 'wx'); } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // Do not break a lock based on elapsed time or PID reuse assumptions.
      // A lock belonging to a live/unknown process requires that owner to exit.
      const lock = C.parse(P.read(file)); C.need(Number.isInteger(lock.pid) && lock.pid > 0, 'pkg-lock-damaged');
      let dead = false; try { process.kill(lock.pid, 0); } catch (err) { dead = err.code === 'ESRCH'; }
      C.need(dead, 'pkg-busy'); P.safe(file); P.fs.unlinkSync(file); fd = P.fs.openSync(file, 'wx');
    }
    try { P.fs.writeFileSync(fd, C.bytes({pid: process.pid, id: crypto.randomUUID()})); P.fs.fsyncSync(fd); return action(); }
    finally { P.fs.closeSync(fd); P.safe(file); P.fs.unlinkSync(file); }
  }
  async withAsyncLock(action) {
    // Acquisition remains synchronous so two calls in the same event-loop turn
    // cannot both enter. The descriptor is held across all awaited I/O.
    const file = path.join(this.root, 'write.lock'); P.safe(file, {missing: true});
    let fd; try { fd = P.fs.openSync(file, 'wx'); } catch (e) { if (e.code === 'EEXIST') throw C.fault('pkg-busy'); throw e; }
    try { P.fs.writeFileSync(fd, C.bytes({pid: process.pid, id: crypto.randomUUID()})); P.fs.fsyncSync(fd); return await action(); }
    finally { P.fs.closeSync(fd); P.safe(file); P.fs.unlinkSync(file); }
  }
  pointer() {
    if (!P.fs.existsSync(this.file)) return null;
    const p = C.parse(P.read(this.file)); C.need(p.format === 'pet-package-manager-pointer' && UUID.test(p.id) && HASH.test(p.sha256), 'pkg-registry-damaged'); return p;
  }
  load() {
    const pointer = this.pointer();
    if (!pointer) { this.state = empty(); this.pointerValue = null; return this.state; }
    const raw = P.read(path.join(this.root, 'generations', pointer.id + '.json'));
    C.need(C.digest(raw) === pointer.sha256, 'pkg-registry-damaged');
    this.state = validate(C.parse(raw)); this.pointerValue = pointer; return this.state;
  }
  recover() {
    const txRoot = path.join(this.root, 'transactions'); P.directory(txRoot); this.load();
    for (const row of P.fs.readdirSync(txRoot, {withFileTypes: true})) {
      C.need(row.isDirectory() && UUID.test(row.name), 'pkg-transaction-damaged'); const root = path.join(txRoot, row.name); P.safe(root, {directory: true});
      const intentFile = path.join(root, 'intent.json');
      // Empty directory can be left by a crash before intent creation. It has
      // never owned a generation or committed any state; retain it for diagnosis.
      if (!P.fs.existsSync(intentFile)) continue;
      const intent = C.parse(P.read(intentFile));
      C.need(intent.format === 'pet-package-manager-transaction' && intent.id === row.name && UUID.test(intent.next?.id) && HASH.test(intent.next?.sha256), 'pkg-transaction-damaged');
      const done = path.join(root, 'result.json'); if (P.fs.existsSync(done)) {
        const result = C.parse(P.read(done)); C.need(result.format === 'pet-package-manager-receipt' && result.id === row.name && ['committed', 'aborted'].includes(result.phase), 'pkg-transaction-damaged'); continue;
      }
      const current = this.pointerValue;
      const committed = current?.id === intent.next.id && current.sha256 === intent.next.sha256;
      const unchanged = C.canonical(current) === C.canonical(intent.base);
      C.need(committed || unchanged, 'pkg-transaction-ambiguous');
      P.writeNew(done, C.bytes({format: 'pet-package-manager-receipt', id: row.name, phase: committed ? 'committed' : 'aborted', recovered: true}));
      const stage = path.join(root, 'staging'); if (P.fs.existsSync(stage)) P.removeOwned(root, stage);
    }
  }
  ready() { C.need(!this.error&&!this.readOnly, this.error || 'pkg-registry-read-only'); }
  objectRoot(hash) { C.need(HASH.test(hash), 'pkg-object-id'); return path.join(this.root, 'objects', hash); }
  view() {
    if (!this.error) try { this.load(); } catch (e) {
      if (['update-link','update-path','pkg-filesystem','pkg-source-changed','ENOENT'].includes(e.code)) {
        try { this.load(); } catch (retry) { this.error = retry.code || 'pkg-registry-io'; }
      } else this.error = e.code || 'pkg-registry-io';
    }
    return {generation: this.state.generation, readOnly: !!this.error||!!this.readOnly, error: this.error, records: this.state.records.map(r => ({...structuredClone(r),
      installed: true, activation: this.state.active[C.key(r.manifest)] === r.contentHash ? 'active' : 'inactive', inUse: this.inUse(r)}))};
  }
  async preview(files) {
    this.ready(); C.need(Array.isArray(files) && files.length > 0 && files.length <= 64, 'pkg-input'); this.load();
    const incoming = [];
    for (const file of files) {
      const result = typeof file==='object'&&file?.folder ? await require('./package-legacy.cjs').inspectFolder(file.folder,file) : await A.verify(path.resolve(file), this.options); C.compatible(result.manifest, this.options);
      const existing = this.state.records.filter(r => C.key(r.manifest) === C.key(result.manifest));
      C.need(existing.every(r => r.manifest.publisherId === result.manifest.publisherId), 'pkg-publisher-conflict');
      checkPluginDataOwner(this.state,result.manifest);
      const same = existing.find(r => r.manifest.version === result.manifest.version); C.need(!same || same.contentHash === result.contentHash, 'pkg-version-conflict');
      if (!incoming.some(r => r.contentHash === result.contentHash)) incoming.push({...result, source: result.source || path.resolve(file), sourceKind:result.sourceKind||'archive'});
    }
    const roots = incoming.map(r => ({packageType:r.manifest.packageType,packageId:r.manifest.packageId,range:r.manifest.version,publisherId:r.manifest.publisherId,sha256:r.contentHash,optional:false,allowPrerelease:true}));
    const external=await this.available();
    const migrations=[];
    for(const r of incoming)for(const old of external.filter(old=>C.versionKey(old.manifest)===C.versionKey(r.manifest))){C.need(!old.builtin,'pkg-builtin-read-only');C.need(old.manifest.publisherId===r.manifest.publisherId,'pkg-publisher-conflict');C.need(old.identityIndex&&C.canonical(old.identityIndex)===C.canonical(r.index),'pkg-legacy-version-conflict');migrations.push({old:old.contentHash,next:r.contentHash});}
    const candidates=[...this.state.records,...incoming,...external.filter(r=>!migrations.some(m=>m.old===r.contentHash))];
    const solved = D.solve({roots, candidates, ...this.options});
    const token = crypto.randomUUID(), plan = {generation:this.state.generation, incoming, candidates,migrations,locks:solved.locks, expires:Date.now()+10*60000};
    this.previews.clear(); this.previews.set(token, plan);
    return {token, generation:plan.generation, disk:disk(this.root,incoming.filter(r=>!this.state.records.some(s=>s.contentHash===r.contentHash))),packages:incoming.map(r=>({manifest:r.manifest,trust:r.trust,contentHash:r.contentHash,archiveHash:r.archiveHash,files:r.files,bytes:r.bytes,
      duplicate:this.state.records.some(s=>s.contentHash===r.contentHash),inUse:this.inUse(r)})), locks:solved.locks, omitted:solved.omitted};
  }
  async install(token) {
    this.ready(); const plan = this.previews.get(token); this.previews.delete(token); C.need(plan && plan.expires >= Date.now(), 'pkg-preview-expired');
    return this.withAsyncLock(async()=>{
      this.recover(); this.load(); C.need(this.state.generation === plan.generation, 'pkg-revision-conflict');
      for(const item of plan.incoming)checkPluginDataOwner(this.state,item.manifest);
      disk(this.root,plan.incoming.filter(r=>!this.state.records.some(s=>s.contentHash===r.contentHash)));
      const external=await this.available();for(const lock of plan.locks)if(plan.candidates.some(r=>r.external&&r.contentHash===lock.sha256))C.need(external.some(r=>C.key(r.manifest)===C.key(lock)&&r.contentHash===lock.sha256),'pkg-dependency-changed');
      for(const migration of plan.migrations)C.need(external.some(r=>r.contentHash===migration.old),'pkg-dependency-changed');
      for(const r of plan.incoming) C.need(r.sourceKind==='folder'?C.digest(C.bytes(await P.inventory(r.source,{type:r.manifest.packageType})))===r.sourceHash:await P.hash(r.source)===r.archiveHash,'pkg-source-changed');
      // A repeated import is only successful if the already installed object
      // still matches its immutable index. Check duplicates before committing
      // any new packages from the same batch.
      for(const r of plan.incoming){const existing=this.state.records.find(s=>s.contentHash===r.contentHash);if(existing)await this.verifyObject(existing);}
      const next = structuredClone(this.state), added=[];
      for(const record of next.records)for(const lock of record.locks){const migration=plan.migrations.find(m=>m.old===lock.sha256);if(migration)lock.sha256=migration.next;}
      for (const r of plan.incoming) if (!next.records.some(s=>s.contentHash===r.contentHash)) {
        const record={manifest:r.manifest,index:r.index,contentHash:r.contentHash,archiveHash:r.archiveHash,trust:r.trust,legacy:r.legacy||null,
          installedAt:new Date().toISOString(),locks:plan.locks.filter(l=>C.key(l)!==C.key(r.manifest)),activation:'inactive'};
        if(r.engine){record.engine=r.engine;record.sourceReceipt=this.options.source;}
        next.records.push(record);added.push(r);
      }
      if(plan.delivery){const previous=next.deliveries.find(d=>d.id===plan.delivery.id);C.need(!previous||previous.archiveHash===plan.delivery.archiveHash&&previous.contentHash===plan.delivery.contentHash,'pkg-delivery-id-conflict');if(!previous)next.deliveries.push({...plan.delivery,receivedAt:new Date().toISOString()});}
      if (!added.length && (!plan.delivery||this.state.deliveries.some(d=>d.id===plan.delivery.id))) return {ok:true,duplicate:true,generation:next.generation};
      // Each package owns only its actual transitive dependency closure. Other
      // roots in the same batch are not invented reverse dependencies.
      const selected = new Map(plan.locks.map(l=>[C.key(l),plan.candidates.find(r=>r.contentHash===l.sha256)]));
      for(const r of next.records.filter(r=>added.some(a=>a.contentHash===r.contentHash))){
        const closure=new Map();
        const visit=record=>{for(const dep of record.manifest.dependencies||[]){const locked=selected.get(C.key(dep));if(locked&&!closure.has(C.key(dep))){closure.set(C.key(dep),plan.locks.find(l=>C.key(l)===C.key(dep)));visit(locked);}}};
        visit(r);r.locks=[...closure.values()].sort((a,b)=>C.key(a).localeCompare(C.key(b)));
      }
      return this.commit(next, async tx=>{
        for(const r of added){
          const stage=path.join(tx,'staging',r.contentHash);P.directory(path.dirname(stage));
          if(r.sourceKind==='folder'){
            P.directory(stage);await P.copyIndexed(r.source,path.join(stage,'payload'),r.index);for(const [name,raw] of Object.entries(r.raw))P.writeNew(path.join(stage,name),raw);
          }else{const verified=await A.extract(r.source,stage,this.options);C.need(verified.contentHash===r.contentHash && verified.archiveHash===r.archiveHash,'pkg-source-changed');}
          if(r.manifest.packageType==='engine-update'){
            const archive=path.join(stage,'archive.zip');await P.fs.promises.copyFile(r.source,archive,P.fs.constants.COPYFILE_EXCL);C.need(await P.hash(archive)===r.archiveHash,'pkg-source-changed');
          }
        }
        for(const r of added)await this.validateContent(r,path.join(tx,'staging',r.contentHash),plan);
        for(const r of added){
          const stage=path.join(tx,'staging',r.contentHash),dest=this.objectRoot(r.contentHash);
          if(P.fs.existsSync(dest)){await this.verifyObject(r);P.removeOwned(path.dirname(stage),stage);}else{P.directory(path.dirname(dest));P.fs.renameSync(stage,dest);}
        }
      });
    });
  }
  async verifyObject(record) {
    try{const root=await this.verifyObjectBytes(record);this.health?.delete(record.contentHash);return root;}
    catch(error){this.health??=new Map();this.health.set(record.contentHash,{code:/^(?:pkg|update)-[a-z-]+$/.test(error.code||'')?error.code:'pkg-filesystem'});throw error;}
  }
  async verifyObjectBytes(record) {
    const root=this.objectRoot(record.contentHash),raw={};P.safe(root,{directory:true});
    for(const name of ['manifest.json','files.json','signature.json','engine-update.json'])if(P.fs.existsSync(path.join(root,name)))raw[name]=P.read(path.join(root,name));
    const checked=A.decode(raw,{...this.options,source:record.sourceReceipt||this.options.source});
    C.need(checked.contentHash===record.contentHash&&C.canonical(checked.manifest)===C.canonical(record.manifest)&&C.canonical(checked.index)===C.canonical(record.index)&&C.canonical(checked.trust)===C.canonical(record.trust),'pkg-object-changed',{check:'installed-metadata'});
    if(record.manifest.packageType==='engine-update'){
      await require('./update-verifier.cjs').verifyStaged(path.join(root,'payload'),record.index);
      C.need(await P.hash(path.join(root,'archive.zip'))===record.archiveHash,'pkg-object-changed',{check:'installed-archive'});
      return root;
    }
    const actual=await P.inventory(path.join(root,'payload'),{type:record.manifest.packageType});
    // A directory traversal and a flat path sort can order the same files differently.
    const expected=new Map(record.index.map(row=>[row.path,row]));
    C.need(actual.length===expected.size&&actual.every(row=>{
      const entry=expected.get(row.path);
      return entry?.bytes===row.bytes&&entry.sha256===row.sha256;
    }),'pkg-object-changed',{check:'installed-payload'});
    return root;
  }
  async commit(next, prepare = async()=>{}, beforePublish = ()=>{}) {
    validate(next); next.generation=this.state.generation+1;
    const id=crypto.randomUUID(),root=path.join(this.root,'transactions',id),gen=crypto.randomUUID(),raw=C.bytes(next);
    C.need(raw.length<=C.LIMITS.metadata,'pkg-registry-capacity');
    const pointer={format:'pet-package-manager-pointer',id:gen,sha256:C.digest(raw)};P.directory(root);
    P.writeNew(path.join(root,'intent.json'),C.bytes({format:'pet-package-manager-transaction',id,base:this.pointerValue,next:pointer}));
    await this.hooks.phase?.('intent',id);await prepare(root);await this.hooks.phase?.('prepared',id);
    P.directory(path.join(this.root,'generations'));P.writeNew(path.join(this.root,'generations',gen+'.json'),raw);
    await this.hooks.phase?.('generation',id);const release=beforePublish();try{P.atomic(this.file,C.bytes(pointer));this.state=next;this.pointerValue=pointer;}finally{if(typeof release==='function')release();}
    await this.hooks.phase?.('committed',id);
    P.writeNew(path.join(root,'result.json'),C.bytes({format:'pet-package-manager-receipt',id,phase:'committed'}));
    const stage=path.join(root,'staging');if(P.fs.existsSync(stage))P.removeOwned(root,stage);
    return {ok:true,generation:next.generation,transactionId:id};
  }
  async mutate(expectedGeneration, operation, beforePublish = ()=>{}) {
    this.ready();return this.withAsyncLock(async()=>{this.recover();this.load();C.need(this.state.generation===expectedGeneration,'pkg-revision-conflict');const next=structuredClone(this.state);await operation(next);return this.commit(next,undefined,beforePublish);});
  }
  async garbageCollect(expectedGeneration,{preview=true,expected}={}){
    this.ready();return this.withAsyncLock(async()=>{this.recover();this.load();C.need(this.state.generation===expectedGeneration,'pkg-revision-conflict');
      const root=path.join(this.root,'objects'),referenced=new Set(this.state.records.map(r=>r.contentHash)),items=[];
      if(P.fs.existsSync(root))for(const name of P.fs.readdirSync(root).sort()){C.need(HASH.test(name),'pkg-object-id');if(referenced.has(name))continue;const target=this.objectRoot(name);P.safe(target,{directory:true});let bytes=0,files=0;
        function count(dir){P.safe(dir,{directory:true});for(const item of P.fs.readdirSync(dir)){const file=path.join(dir,item);P.safe(file);const stat=P.fs.lstatSync(file);if(stat.isDirectory())count(file);else{C.need(stat.isFile(),'pkg-file-type');bytes+=stat.size;files++;}}}count(target);items.push({contentHash:name,bytes,files});
      }
      // The writer lock spans reference recheck and removal. No other process
      // can reinstall an object between this proof and its owned-path cleanup.
      if(!preview){C.need(Array.isArray(expected)&&C.canonical(expected)===C.canonical(items),'pkg-gc-plan-changed');for(const item of items){C.need(!this.state.records.some(r=>r.contentHash===item.contentHash),'pkg-object-referenced');P.removeOwned(root,this.objectRoot(item.contentHash));}}
      return {generation:this.state.generation,preview,items,bytes:items.reduce((n,r)=>n+r.bytes,0),dataRetained:true};
    });
  }
}
function snapshot(root,options={}){
 const registry=Object.create(PackageRegistry.prototype);registry.root=path.resolve(root,'package-manager');registry.file=path.join(registry.root,'registry.json');registry.readOnly=true;registry.error=null;
 registry.options={hostVersion:require('../../../package.json').version,sdkVersion:['0.1.0','0.2.0','0.3.0','0.4.0','0.5.0','0.6.0','0.7.0','0.8.0','0.9.0','0.10.0'],trustedKeys:new Map(),revokedKeyIds:new Set(),...options};registry.inUse=()=>[];registry.available=()=>[];
 try{const trustFile=path.join(registry.root,'trust.json');if(P.fs.existsSync(trustFile)){const trust=C.parse(P.read(trustFile));C.need(trust.format==='pet-package-manager-trust'&&Array.isArray(trust.keys)&&Array.isArray(trust.revoked),'pkg-trust-damaged');for(const key of trust.keys)registry.options.trustedKeys.set(key.keyId,key);registry.options.revokedKeyIds=new Set(trust.revoked);}registry.load();}catch(error){registry.error=error.code||'pkg-registry-io';registry.state=empty();}
 return registry;
}
module.exports={PackageRegistry,validate,empty,snapshot};
