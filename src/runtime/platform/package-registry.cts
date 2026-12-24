// @ts-nocheck — Existing JavaScript contracts need explicit types.
// SQLite publishes the registry generation after the immutable objects are ready.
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
const MAX_RECORDS = 2048;
function empty() { return {format: 'pet-package-manager-registry', version: 1, generation: 0, records: [], active: {}, deliveries: []}; }
function disk(root,incoming){const needed=incoming.reduce((n,r)=>n+r.bytes+3*C.LIMITS.metadata,0),stat=P.fs.statfsSync(root),free=Number(stat.bavail)*Number(stat.bsize);C.need(free>=needed+64*1024*1024,'pkg-disk-space',{needed,free});return {needed,free};}
function solveImport(roots,candidates,options) {
  const groups=Map.groupBy(roots,C.key);
  const shared=[],individual=[];
  for(const group of groups.values()){
    if(group.length>1&&group[0].packageType==='character'){
      C.need(group.every(root=>root.publisherId===group[0].publisherId),'pkg-publisher-conflict');
      individual.push(...group);
    }else shared.push(...group);
  }
  const locks=new Map(),byRoot=new Map(),omitted=new Set();
  const solve=batch=>{
    const result=D.solve({roots:batch,candidates,...options});
    for(const root of batch)byRoot.set(root.sha256,result.locks);
    for(const lock of result.locks)locks.set(lock.sha256,lock);
    for(const key of result.omitted)omitted.add(key);
  };
  if(shared.length)solve(shared);
  for(const root of individual)solve([root]);
  return {locks:[...locks.values()],byRoot,omitted:[...omitted].sort()};
}
function validate(state) {
  C.need(state?.format === 'pet-package-manager-registry' && state.version === 1 && Number.isSafeInteger(state.generation) && state.generation >= 0 && Array.isArray(state.records) && state.records.length <= MAX_RECORDS &&
    state.active && typeof state.active === 'object' && !Array.isArray(state.active) && Array.isArray(state.deliveries), 'pkg-registry-damaged');
  const identities = new Set(), owners = new Map();
  for (const r of state.records) {
    const m = r.manifest, identity = C.versionKey(m);
    C.need(m.packageFormatVersion === 4, 'pkg-format-unsupported');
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
  constructor(root, {database, hostVersion, sdkVersion = ['0.1.0','0.2.0','0.3.0','0.4.0','0.5.0','0.6.0','0.7.0','0.8.0','0.9.0','0.10.0'], trustedKeys = new Map(), revokedKeyIds = new Set(), hooks = {}, inUse = () => [], available = () => [], validateContent = async () => {}, diagnostics} = {}) {
    this.root = path.resolve(root, 'package-manager');
    this.databaseFile = path.resolve(root, 'desket.db');
    this.database = database;
    this.options = {hostVersion, sdkVersion, trustedKeys, revokedKeyIds};
    this.hooks = hooks; this.inUse = inUse; this.available = available; this.validateContent = validateContent; this.previews = new Map(); this.error = null; this.diagnostics=diagnostics;
    try { P.directory(this.root); this.withLock(() => this.recover()); this.load(); } catch (e) { this.record('package.registry.failed',{stage:'open'},e);this.error = e.code || 'pkg-registry-io'; this.state = empty(); }
  }
  record(code,details={},error,manifest){
    this.diagnostics?.event(code,{module:'package',category:error?'error':code.endsWith('.recovered')?'recovery':'business',level:error?'error':'info',status:error?'failed':code.endsWith('.started')?'started':'succeeded',details:{...details,...(error?.details?.check?{check:error.details.check}:{}),...(error?.details?.cause?{systemCode:error.details.cause}:{})},...(manifest?{scope:{packageId:manifest.packageId,packageVersion:manifest.version}}:{}),error});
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
  withDatabase(action, {readonly = true} = {}) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) P.safe(this.databaseFile + suffix, {missing: true});
    const {PackageRegistryRepository} = require('./package-registry-repository.cjs');
    if (this.database) return action(new PackageRegistryRepository(this.database));
    if (readonly && !P.fs.existsSync(this.databaseFile)) return null;
    const {ProfileDatabase} = require('./profile-database.cjs');
    const database = new ProfileDatabase(this.databaseFile, {readonly});
    try { return action(new PackageRegistryRepository(database)); } finally { database.close(); }
  }
  load() {
    let saved;
    try {
      saved = this.withDatabase(repository => repository.read());
    } catch (error) {
      if (error instanceof SyntaxError || error.code === 'SQLITE_NOTADB' || error.code === 'SQLITE_CORRUPT') throw C.fault('pkg-registry-damaged');
      throw error;
    }
    if (saved) C.need(UUID.test(saved.transactionId), 'pkg-registry-damaged');
    this.state = saved ? validate(saved.state) : empty();
    this.transactionId = saved?.transactionId ?? null;
    return this.state;
  }
  recover() {
    const txRoot = path.join(this.root, 'sqlite-transactions'); P.directory(txRoot); this.load();
    for (const row of P.fs.readdirSync(txRoot, {withFileTypes: true})) {
      C.need(row.isDirectory() && UUID.test(row.name), 'pkg-transaction-damaged'); const root = path.join(txRoot, row.name); P.safe(root, {directory: true});
      const intentFile = path.join(root, 'intent.json');
      // Empty directory can be left by a crash before intent creation. It has
      // never owned a generation or committed any state; retain it for diagnosis.
      if (!P.fs.existsSync(intentFile)) continue;
      const intent = C.parse(P.read(intentFile));
      C.need(intent.format === 'pet-package-manager-sqlite-transaction' && intent.id === row.name &&
        Number.isSafeInteger(intent.generation) && intent.generation > 0 &&
        (intent.base === null ? intent.generation === 1 : UUID.test(intent.base)), 'pkg-transaction-damaged');
      const done = path.join(root, 'result.json'); if (P.fs.existsSync(done)) {
        const result = C.parse(P.read(done)); C.need(result.format === 'pet-package-manager-receipt' && result.id === row.name && ['committed', 'aborted'].includes(result.phase), 'pkg-transaction-damaged'); continue;
      }
      const committed = this.transactionId === intent.id && this.state.generation === intent.generation;
      const unchanged = this.transactionId === intent.base && this.state.generation === intent.generation - 1;
      C.need(committed || unchanged, 'pkg-transaction-ambiguous');
      const stage = path.join(root, 'staging'); if (P.fs.existsSync(stage)) P.removeOwned(root, stage);
      P.writeNew(done, C.bytes({format: 'pet-package-manager-receipt', id: row.name, phase: committed ? 'committed' : 'aborted', recovered: true}));
      this.record('package.transaction.recovered',{transactionId:row.name,generation:intent.generation,result:committed?'committed':'aborted',recovered:true});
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
  async preview(files, reviewKeys, trustedSync = false) {
    this.ready(); C.need(Array.isArray(files) && files.length > 0 && files.length <= 64, 'pkg-input'); this.load();
    this.record('package.preview.started',{count:files.length,generation:this.state.generation});
    const incoming = [];
    for (const file of files) {
      let result,detectedManifest;
      try{result = typeof file==='object'&&file?.folder ? await require('./package-legacy.cjs').inspectFolder(file.folder,file) : await A.verify(path.resolve(file), {...this.options,reviewKeys,validated:verified=>{detectedManifest=verified.manifest;this.record('package.metadata.verified',{bytes:verified.bytes},undefined,detectedManifest);},onDiagnostic:(details,error)=>this.record('package.resource.failed',details,error,detectedManifest)});C.compatible(result.manifest, this.options);}
      catch(error){this.record('package.inspect.failed',{stage:'verify'},error,detectedManifest||result?.manifest);throw error;}
      this.record('package.inspect.completed',{bytes:result.bytes,count:result.files},undefined,result.manifest);
      const existing = this.state.records.filter(r => C.key(r.manifest) === C.key(result.manifest));
      const {packageId,version}=result.manifest;
      C.need(existing.every(r => r.manifest.publisherId === result.manifest.publisherId), 'pkg-publisher-conflict',{packageId,version});
      checkPluginDataOwner(this.state,result.manifest);
      const same = existing.find(r => r.manifest.version === version); C.need(!same || same.contentHash === result.contentHash, 'pkg-version-conflict',{packageId,version});
      if (!incoming.some(r => r.contentHash === result.contentHash)) incoming.push({...result, source: result.source || path.resolve(file), sourceKind:result.sourceKind||'archive'});
    }
    const roots = incoming.map(r => ({packageType:r.manifest.packageType,packageId:r.manifest.packageId,range:r.manifest.version,publisherId:r.manifest.publisherId,sha256:r.contentHash,optional:false,allowPrerelease:true}));
    const external=await this.available();
    const installed=new Map();
    for(const {manifest} of [...this.state.records,...external]){
      const key=C.key(manifest),previous=installed.get(key);
      if(!previous||semver.gt(manifest.version,previous))installed.set(key,manifest.version);
    }
    const migrations=[];
    for(const r of incoming)for(const old of external.filter(old=>C.versionKey(old.manifest)===C.versionKey(r.manifest))){C.need(!old.builtin,'pkg-builtin-read-only');C.need(old.manifest.publisherId===r.manifest.publisherId,'pkg-publisher-conflict');C.need(old.identityIndex&&C.canonical(old.identityIndex)===C.canonical(r.index),'pkg-legacy-version-conflict');migrations.push({old:old.contentHash,next:r.contentHash});}
    const candidates=[...this.state.records,...incoming,...external.filter(r=>!migrations.some(m=>m.old===r.contentHash))];
    this.diagnostics?.event('package.dependencies.candidates',{module:'package',level:'debug',category:'business',details:{count:candidates.length,generation:this.state.generation}});
    let solved;try{solved=solveImport(roots,candidates,this.options);}catch(error){this.record('package.dependencies.failed',{stage:'dependencies'},error);throw error;}
    this.record('package.dependencies.resolved',{count:solved.locks.length});
    const token = crypto.randomUUID(), plan = {generation:this.state.generation, incoming, candidates,migrations,locks:solved.locks,byRoot:solved.byRoot, trustedSync, expires:Date.now()+10*60000};
    if (reviewKeys && !trustedSync) {
      plan.reviewKeys = new Map(reviewKeys);
      plan.needsReview = incoming.some(item => item.trust.status !== 'trusted');
    }
    this.previews.clear(); this.previews.set(token, plan);
    const packages=incoming.map(record=>{
      const {manifest,trust,contentHash,archiveHash,files,bytes}=record;
      const installedVersion=installed.get(C.key(manifest));
      const duplicate=this.state.records.some(existing=>existing.contentHash===contentHash);
      const update=!!installedVersion&&!duplicate&&semver.gt(manifest.version,installedVersion);
      return {manifest,trust,contentHash,archiveHash,files,bytes,installedVersion,duplicate,update,inUse:this.inUse(record)};
    });
    return {token, generation:plan.generation, disk:disk(this.root,packages.filter(item=>!item.duplicate)), packages, locks:solved.locks, omitted:solved.omitted};
  }
  requestApproval(token) {
    const plan = this.previews.get(token);
    C.need(plan?.needsReview && plan.expires >= Date.now(), 'pkg-preview-expired');
    C.need(plan.incoming.every(item => item.trust.status !== 'missing-key'), 'pkg-untrusted-publisher');
    plan.approval = crypto.randomUUID();
    return {approval: plan.approval};
  }
  async install(token, approval, acceptPublishers) {
    this.ready(); const plan = this.previews.get(token); this.previews.delete(token); C.need(plan && plan.expires >= Date.now(), 'pkg-preview-expired');
    if (plan.needsReview) C.need(plan.approval && approval === plan.approval, 'pkg-review-required');
    const publishers = new Map();
    if (!plan.trustedSync) {
      for (const item of plan.incoming) {
        if (item.trust.status === 'missing-key') throw C.fault('pkg-untrusted-publisher');
        if (item.trust.status !== 'signed') continue;
        const {keyId, publisherId, fingerprint} = item.trust;
        const key = plan.reviewKeys.get(keyId);
        C.need(key?.publisherId === publisherId && C.publisherKey(key.publicKey).fingerprint === fingerprint, 'pkg-key-conflict');
        publishers.set(keyId, {keyId, ...key});
        item.trust = {status: 'trusted', publisherId, keyId};
      }
    }
    const verification = {...this.options, trustedKeys: new Map([...this.options.trustedKeys, ...publishers])};
    const publishTrust = () => {
      for (const item of plan.incoming) {
        if (item.trust.status === 'trusted') A.decode(item.raw, verification);
      }
      return publishers.size ? acceptPublishers([...publishers.values()]) : undefined;
    };
    this.record('package.install.started',{count:plan.incoming.length,generation:plan.generation});
    return this.withAsyncLock(async()=>{
      this.recover(); this.load(); C.need(this.state.generation === plan.generation, 'pkg-revision-conflict');
      for(const item of plan.incoming)checkPluginDataOwner(this.state,item.manifest);
      const space=disk(this.root,plan.incoming.filter(r=>!this.state.records.some(s=>s.contentHash===r.contentHash)));this.record('package.disk.checked',{neededBytes:space.needed,freeBytes:space.free});
      const external=await this.available();for(const lock of plan.locks)if(plan.candidates.some(r=>r.external&&r.contentHash===lock.sha256))C.need(external.some(r=>C.key(r.manifest)===C.key(lock)&&r.contentHash===lock.sha256),'pkg-dependency-changed');
      for(const migration of plan.migrations)C.need(external.some(r=>r.contentHash===migration.old),'pkg-dependency-changed');
      for(const r of plan.incoming) C.need(r.sourceKind==='folder'?C.digest(C.bytes(await P.inventory(r.source,{type:r.manifest.packageType})))===r.sourceHash:await P.hash(r.source)===r.archiveHash,'pkg-source-changed');
      this.record('package.preflight.completed',{count:plan.incoming.length,generation:plan.generation});
      // A repeated import is only successful if the already installed object
      // still matches its immutable index. Check duplicates before committing
      // any new packages from the same batch.
      for(const r of plan.incoming){const existing=this.state.records.find(s=>s.contentHash===r.contentHash);if(existing)await this.verifyObject(existing);}
      const next = structuredClone(this.state), added=[];
      for(const record of next.records)for(const lock of record.locks){const migration=plan.migrations.find(m=>m.old===lock.sha256);if(migration)lock.sha256=migration.next;}
      for (const r of plan.incoming) if (!next.records.some(s=>s.contentHash===r.contentHash)) {
        const record={manifest:r.manifest,index:r.index,contentHash:r.contentHash,archiveHash:r.archiveHash,trust:r.trust,legacy:r.legacy||null,
          installedAt:new Date().toISOString(),locks:[],activation:'inactive'};
        next.records.push(record);added.push(r);
      }
      if(plan.delivery){const previous=next.deliveries.find(d=>d.id===plan.delivery.id);C.need(!previous||previous.archiveHash===plan.delivery.archiveHash&&previous.contentHash===plan.delivery.contentHash,'pkg-delivery-id-conflict');if(!previous)next.deliveries.push({...plan.delivery,receivedAt:new Date().toISOString()});}
      if (!added.length && (!plan.delivery||this.state.deliveries.some(d=>d.id===plan.delivery.id))) {
        publishTrust();
        return {ok:true,duplicate:true,generation:next.generation};
      }
      // Each package owns only its actual transitive dependency closure. Other
      // roots in the same batch are not invented reverse dependencies.
      const candidatesByHash=new Map(plan.candidates.map(record=>[record.contentHash,record]));
      for(const r of next.records.filter(r=>added.some(a=>a.contentHash===r.contentHash))){
        const selected=new Map(plan.byRoot.get(r.contentHash).map(lock=>[C.key(lock),lock]));
        const closure=new Map();
        const visit=record=>{for(const dep of record.manifest.dependencies||[]){const locked=selected.get(C.key(dep));if(locked&&!closure.has(C.key(dep))){closure.set(C.key(dep),locked);visit(candidatesByHash.get(locked.sha256));}}};
        visit(r);r.locks=[...closure.values()].sort((a,b)=>C.key(a).localeCompare(C.key(b)));
      }
      return this.commit(next, async tx=>{
        for(const r of added){
          const stage=path.join(tx,'staging',r.contentHash);P.directory(path.dirname(stage));
          const onDiagnostic=(details,error)=>this.record('package.resource.failed',details,error,r.manifest);
          try{
          if(r.sourceKind==='folder'){
            P.directory(stage);await P.copyIndexed(r.source,path.join(stage,'payload'),r.index,{onDiagnostic});for(const [name,raw] of Object.entries(r.raw))P.writeNew(path.join(stage,name),raw);
          }else{const verified=await A.extract(r.source,stage,{...verification,onDiagnostic});C.need(verified.contentHash===r.contentHash && verified.archiveHash===r.archiveHash,'pkg-source-changed');}
          this.record('package.staging.completed',{stage:'extract'},undefined,r.manifest);
          }catch(error){this.record('package.staging.failed',{stage:'extract'},error,r.manifest);throw error;}
        }
        for(const r of added)try{await this.validateContent(r,path.join(tx,'staging',r.contentHash),{...plan,locks:plan.byRoot.get(r.contentHash)});this.record('package.content.validated',{stage:'content'},undefined,r.manifest);}catch(error){this.record('package.content.failed',{stage:'content'},error,r.manifest);throw error;}
        for(const r of added){
          const stage=path.join(tx,'staging',r.contentHash),dest=this.objectRoot(r.contentHash);
          if(P.fs.existsSync(dest)){await this.verifyObject(r);P.removeOwned(path.dirname(stage),stage);}else{P.directory(path.dirname(dest));P.fs.renameSync(stage,dest);}
        }
      }, () => {
        const undo = publishTrust();
        return () => { if (this.state !== next) undo?.(); };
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
    const checked=A.decode(raw,this.options);
    C.need(checked.contentHash===record.contentHash&&C.canonical(checked.manifest)===C.canonical(record.manifest)&&C.canonical(checked.index)===C.canonical(record.index)&&C.canonical(checked.trust)===C.canonical(record.trust),'pkg-object-changed',{check:'installed-metadata'});
    const actual=await P.inventory(path.join(root,'payload'),{type:record.manifest.packageType,onDiagnostic:(details,error)=>this.record('package.resource.failed',details,error,record.manifest)});
    // A directory traversal and a flat path sort can order the same files differently.
    const expected=new Map(record.index.map(row=>[row.path,row]));
    const actualByPath=new Map(actual.map(row=>[row.path,row]));
    const mismatch=actual.find(row=>{
      const entry=expected.get(row.path);
      return entry?.bytes!==row.bytes||entry.sha256!==row.sha256;
    })||[...expected.values()].find(entry=>!actualByPath.has(entry.path));
    if(actual.length!==expected.size||mismatch){const failure=C.fault('pkg-object-changed',{check:'installed-payload'});this.record('package.resource.failed',{stage:'installed-payload',resource:mismatch?.path,...(mismatch?{expectedBytes:expected.get(mismatch.path)?.bytes,actualBytes:actualByPath.get(mismatch.path)?.bytes}:{})},failure,record.manifest);throw failure;}
    return root;
  }
  async commit(next, prepare = async()=>{}, beforePublish = ()=>{}) {
    C.need(next.records.length<=MAX_RECORDS,'pkg-registry-capacity');
    validate(next); next.generation=this.state.generation+1;
    const id=crypto.randomUUID(),root=path.join(this.root,'sqlite-transactions',id);
    let phase='intent';
    try{
    P.directory(root);
    P.writeNew(path.join(root,'intent.json'),C.bytes({format:'pet-package-manager-sqlite-transaction',id,base:this.transactionId,generation:next.generation}));
    this.record('package.transaction.started',{transactionId:id,generation:next.generation,stage:phase});
    await this.hooks.phase?.('intent',id);phase='prepare';await prepare(root);await this.hooks.phase?.('prepared',id);
    await this.hooks.phase?.('generation',id);
    phase='publish';
    const release=beforePublish();
    try{
      this.withDatabase(repository=>repository.write(next,id),{readonly:false});
      this.state=next;this.transactionId=id;
      phase='post-commit';this.record('package.transaction.committed',{transactionId:id,generation:next.generation});
    }finally{if(typeof release==='function')release();}
    await this.hooks.phase?.('committed',id);
    phase='cleanup';
    const stage=path.join(root,'staging');if(P.fs.existsSync(stage))P.removeOwned(root,stage);
    P.writeNew(path.join(root,'result.json'),C.bytes({format:'pet-package-manager-receipt',id,phase:'committed'}));
    this.record('package.transaction.completed',{transactionId:id,generation:next.generation});
    return {ok:true,generation:next.generation,transactionId:id};
    }catch(error){this.record('package.transaction.failed',{transactionId:id,generation:next.generation,stage:phase},error);throw error;}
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
 const registry=Object.create(PackageRegistry.prototype);registry.root=path.resolve(root,'package-manager');registry.databaseFile=path.resolve(root,'desket.db');registry.readOnly=true;registry.error=null;
 registry.options={hostVersion:require('../../../package.json').version,sdkVersion:['0.1.0','0.2.0','0.3.0','0.4.0','0.5.0','0.6.0','0.7.0','0.8.0','0.9.0','0.10.0'],...require('./package-publishers.cjs').publisherDirectory(options.publisherSource),...options};registry.inUse=()=>[];registry.available=()=>[];
 try{const trustFile=path.join(registry.root,'trust.json');if(P.fs.existsSync(trustFile)){const trust=C.parse(P.read(trustFile));C.need(trust.format==='pet-package-manager-trust'&&Array.isArray(trust.keys)&&Array.isArray(trust.revoked),'pkg-trust-damaged');for(const key of trust.keys)if(!registry.options.trustedKeys.has(key.keyId))registry.options.trustedKeys.set(key.keyId,key);for(const id of trust.revoked)registry.options.revokedKeyIds.add(id);}registry.load();}catch(error){registry.error=error.code||'pkg-registry-io';registry.state=empty();}
 return registry;
}
module.exports={PackageRegistry,validate,empty,snapshot};
