// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const C=require('../dist/runtime/collection-worldbook.cjs'),M=C.Model,W=require('../dist/runtime/worldbook.cjs');
function dir(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'collection-book-'));t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));assert.match(path.basename(root),/^collection-book-/);fs.rmSync(root,{recursive:true,force:true});});return root;}
const sampleIndex=C.BASE.entries.findIndex(entry=>!entry.spoiler);
const sampleId=C.BASE.entries[sampleIndex].id;
function edit(s,id=sampleId,content='本地改写'){const current=s.read(),e=C.BASE.entries.find(e=>e.id===id);return s.mutate('edit',{entry:{...e,content,tier:'core'}},current.revision,C.BASE.version);}
const local=(id,content,rest={})=>({id:'local-'+id,title:id,content,scope:'仅本地集合',tier:'core',keywords:[],priority:0,spoiler:false,...rest});
test('approved artifact reproduces from frozen review; sources carry positions and unresolved conditions, no original prose',()=>{const a=require('../assets/series-canon/example-work/reviewed-shared-lore.json'),b=require('../tools/build-collection-worldbook.cts').build(path.resolve(__dirname,'../qa/series-canon-worldbook-p0-20261114-01/pilot-data.json'));assert.deepEqual(a,b);assert.equal(a.entries.length,8);assert.ok(a.entries.every(e=>e.eligibility==='reviewed'));assert.ok(Object.values(a.sources).every(s=>s.csvRows.length&&s.conditionStatus==='pending'&&!s.text&&!s.ja));});
test('store CAS, restart, original backup, lock, damaged restore and checksummed collection identity',t=>{const root=dir(t),s=new C.Store(root);assert.equal(s.revision(),'new');const a=edit(s);assert.equal(new C.Store(root).read().revision,a.revision);const archive=JSON.stringify(s.backup());const b=edit(s,undefined,'第二版');assert.throws(()=>s.save(a.workspace,a.revision,C.BASE.version),/其他位置/);assert.ok(fs.existsSync(s.file+'.before-save.'+a.revision+'.bak'));fs.writeFileSync(s.file+'.lock','');assert.throws(()=>edit(s),/遗留锁/);fs.unlinkSync(s.file+'.lock');fs.writeFileSync(s.file,'{damaged');assert.ok(s.view().recovery);assert.equal(C.select(s.snapshot(M.GROUP),W.empty('alpha'),'工地').text,'');const rev=s.revision();s.restore(archive,rev,C.BASE.version);assert.match(M.effective(C.BASE,s.read().workspace)[sampleIndex].content,/本地/);assert.ok(fs.existsSync(s.file+'.before-save.'+rev+'.bak'));const bad=JSON.parse(archive);bad.workspace.displayName='篡改';assert.throws(()=>s.restore(JSON.stringify(bad),s.revision(),C.BASE.version),/校验/);assert.throws(()=>s.save(b.workspace,s.revision(),'bad'),/基础版本/);});
test('snapshot revision and content belong to the same read during concurrent replacement',t=>{
 const s=new C.Store(dir(t)),first=edit(s),next=M.mutate(C.BASE,first.workspace,'settings',{displayName:'更新后的集合',enabled:true,spoilers:false}),nextRaw=JSON.stringify(next,null,2)+'\n';
 const read=fs.readFileSync;let replaced=false;
 try{fs.readFileSync=function(file,...args){const result=read.call(fs,file,...args);if(file===s.file&&!replaced){replaced=true;fs.writeFileSync(s.file,nextRaw);}return result;};
  const snapshot=s.snapshot(M.GROUP);assert.equal(replaced,true);assert.equal(snapshot.revision,first.revision);assert.equal(snapshot.workspace.displayName,first.workspace.displayName);
 }finally{fs.readFileSync=read;}
 const after=s.read();assert.equal(after.revision,M.hash(nextRaw));assert.equal(after.workspace.displayName,'更新后的集合');
});
test('backup write failure and damaged prior backup cannot silently replace the original',t=>{
 const s=new C.Store(dir(t));edit(s);const original=fs.readFileSync(s.file),revision=s.revision(),backup=s.file+'.before-save.'+revision+'.bak',open=fs.openSync,write=fs.writeFileSync;let backupFd;
 try{fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(file===backup)backupFd=fd;return fd;};fs.writeFileSync=function(file,data,...args){if(file===backupFd){write.call(fs,file,Buffer.from('partial'));throw Error('synthetic backup failure');}return write.call(fs,file,data,...args);};assert.throws(()=>edit(s,undefined,'下一版'),/synthetic backup failure/);}
 finally{fs.openSync=open;fs.writeFileSync=write;}
 assert.deepEqual(fs.readFileSync(s.file),original);assert.equal(fs.existsSync(backup),false);assert.equal(fs.existsSync(s.file+'.lock'),false);
 fs.writeFileSync(backup,'earlier partial backup');assert.throws(()=>edit(s,undefined,'下一版'),/备份损坏或不匹配/);assert.equal(fs.readFileSync(backup,'utf8'),'earlier partial backup');assert.deepEqual(fs.readFileSync(s.file),original);assert.equal(fs.existsSync(s.file+'.lock'),false);
 fs.writeFileSync(backup,original);edit(s,undefined,'下一版');assert.deepEqual(fs.readFileSync(backup),original);assert.match(M.effective(C.BASE,s.read().workspace)[sampleIndex].content,/下一版/);
});
test('external changes during backup or temporary write are retained and can be retried',t=>{
 for(const phase of ['backup','temporary','deleted','new']){
  const s=new C.Store(dir(t));if(phase!=='new')edit(s);const current=s.read(),next=M.mutate(C.BASE,current.workspace,'settings',{displayName:'待保存',enabled:true,spoilers:false}),foreign=JSON.stringify(M.mutate(C.BASE,current.workspace,'settings',{displayName:'外部修改',enabled:true,spoilers:false}),null,2)+'\n';
  const read=fs.readFileSync,sync=fs.fsyncSync,open=fs.openSync;let fired=false,tempFd;
  try{
   fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.startsWith(s.file+'.')&&file.endsWith('.tmp'))tempFd=fd;return fd;};
   let reads=0;fs.readFileSync=function(file,...args){if(phase==='backup'&&file===s.file&&++reads===3){fired=true;fs.writeFileSync(s.file,foreign);}return read.call(fs,file,...args);};
   fs.fsyncSync=function(fd){const result=sync.call(fs,fd);if(fd===tempFd&&!fired&&phase!=='backup'){fired=true;if(phase==='deleted')fs.unlinkSync(s.file);else fs.writeFileSync(s.file,foreign);}return result;};
   assert.throws(()=>s.save(next,current.revision,C.BASE.version),/其他位置/);
  }finally{fs.readFileSync=read;fs.fsyncSync=sync;fs.openSync=open;}
  assert.equal(fired,true,phase);if(phase==='deleted')assert.equal(fs.existsSync(s.file),false);else assert.equal(fs.readFileSync(s.file,'utf8'),foreign);
  assert.equal(fs.existsSync(s.file+'.lock'),false);assert.deepEqual(fs.readdirSync(s.root).filter(name=>name.endsWith('.tmp')),[]);
  if(phase==='backup')assert.equal(fs.existsSync(s.file+'.before-save.'+current.revision+'.bak'),false);
  assert.doesNotThrow(()=>s.save(next,s.revision(),C.BASE.version));
 }
});
test('replaced worldbook save lock is retained and prevents publication',t=>{
 const s=new C.Store(dir(t));edit(s);const current=s.read(),original=fs.readFileSync(s.file),next=M.mutate(C.BASE,current.workspace,'settings',{displayName:'待保存',enabled:true,spoilers:false}),lock=s.file+'.lock',old=lock+'.old',open=fs.openSync,sync=fs.fsyncSync;let tempFd,replaced=false;
 try{
  fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.startsWith(s.file+'.')&&file.endsWith('.tmp'))tempFd=fd;return fd;};
  fs.fsyncSync=function(fd){const result=sync.call(fs,fd);if(fd===tempFd&&!replaced){fs.renameSync(lock,old);fs.writeFileSync(lock,'other writer');replaced=true;}return result;};
  assert.throws(()=>s.save(next,current.revision,C.BASE.version),/锁已变化/);
 }finally{fs.openSync=open;fs.fsyncSync=sync;}
 assert.equal(replaced,true);assert.deepEqual(fs.readFileSync(s.file),original);assert.equal(fs.readFileSync(lock,'utf8'),'other writer');assert.ok(fs.existsSync(old));assert.deepEqual(fs.readdirSync(s.root).filter(name=>name.endsWith('.tmp')),[]);
 fs.unlinkSync(lock);fs.unlinkSync(old);assert.doesNotThrow(()=>s.save(next,current.revision,C.BASE.version));
});
test('shared membership and name do not depend on role spelling; personal book stays isolated',t=>{const s=new C.Store(dir(t));edit(s);s.mutate('settings',{displayName:'新集合名称',enabled:true,spoilers:false},s.revision(),C.BASE.version);const a={...W.empty('arbitrary.alpha'),entries:[{id:'mine',title:'私人',content:'只有甲知道',always:true,enabled:true,keywords:[],priority:0}]};const x=C.select(s.snapshot(M.GROUP),a,''),y=C.select(s.snapshot(M.GROUP),W.empty('arbitrary.beta'),'');assert.match(x.text,/本地改写/);assert.match(y.text,/本地改写/);assert.match(x.text,/只有甲/);assert.doesNotMatch(y.text,/只有甲/);assert.equal(y.groupName,'新集合名称');const moved=C.select(s.snapshot('ungrouped'),a,'');assert.doesNotMatch(moved.text,/本地改写/);assert.match(moved.text,/只有甲/);assert.equal(moved.groupId,null);});
test('old collection data retains changed and removed overrides for review',t=>{
 const legacy=require('../tools/build-collection-worldbook.cts').historicalBase();
 const changedId='world-project',removedId='world-worksite-context',matchingId='world-companies';
 let workspace=M.empty(legacy);
 for(const id of [changedId,removedId,matchingId]){
  const original=legacy.entries.find(row=>row.id===id);
  workspace=M.mutate(legacy,workspace,'edit',{entry:{...original,content:'旧版编辑 '+id}});
 }
 workspace=M.mutate(legacy,workspace,'edit',{entry:local('migration','个人增补仍有效')});
 const store=new C.Store(dir(t));
 const bytes=JSON.stringify(workspace);
 fs.writeFileSync(store.file,bytes);
 const view=store.view();
 assert.equal(view.baseChanged,true);
 assert.equal(view.rows.find(row=>row.id===changedId).conflict,true);
 assert.equal(view.rows.find(row=>row.id===removedId).removed,true);
 const context=C.select(store.snapshot(M.GROUP),W.empty('a'),'公司 工地');
 assert.doesNotMatch(context.text,/旧版编辑 world-(project|worksite-context)/);
 assert.match(context.text,/旧版编辑 world-companies/);
 assert.match(context.text,/个人增补仍有效/);
 assert.equal(fs.readFileSync(store.file,'utf8'),bytes);
 assert.deepEqual(store.backup().workspace.overrides,workspace.overrides);
});
test('background data uses keyword selection, retains spoiler gates, and excludes rejected material',t=>{
 const store=new C.Store(dir(t)), personal=W.empty('a'), snapshot=store.snapshot(M.GROUP);
 assert.equal(store.view().rows.length,65);
 assert.equal(store.view({spoilers:true}).rows.length,82);
 assert.equal(C.select(snapshot,personal,'').text,'');
 assert.match(C.select(snapshot,personal,'社宅的大浴缸').text,/大浴缸/);
 assert.throws(()=>store.sources('world-festival-offering'),/没有此/);
 const query='因果之流 兽神祭供品';
 assert.doesNotMatch(C.select(snapshot,personal,query).text,/人类供品/);
 const enabled=C.select(snapshot,personal,query,true);
 assert.match(enabled.text,/人类供品/);
 assert.ok(!enabled.entries.some(row=>['world-causality','world-causality-conversation','world-worksite-context'].includes(row.id)));
});
test('core then personal then keyword share one budget, dedup, whole skip and current text only',()=>{const base={...C.BASE,entries:[]};let w=M.empty(base);for(const e of [local('core','基础'),local('keyword','细节',{tier:'keyword',keywords:['KEY']})])w=M.mutate(base,w,'edit',{entry:e});const personal={...W.empty('a'),entries:[{id:'p',title:'个人',content:'个人',always:true,enabled:true,keywords:[],priority:100}]};let r=M.preview(base,w,{characterId:'a',personalBook:personal,text:'ｋｅｙ',budget:2400});assert.deepEqual([...r.text.matchAll(/"title":"([^"]+)"/g)].map(m=>m[1]),['core','个人','keyword']);assert.ok(Object.isFrozen(r.rows[0]));assert.equal(M.preview(base,w,{characterId:'a',text:'别的输入'}).rows.find(e=>e.id==='local-keyword').included,false);w=M.mutate(base,w,'edit',{entry:local('duplicate','基础')});assert.equal(M.preview(base,w,{characterId:'a'}).rows.find(e=>e.id==='local-duplicate').reason,'duplicate');w=M.mutate(base,w,'edit',{entry:local('large','长'.repeat(1000))});r=M.preview(base,w,{characterId:'a',budget:200});assert.ok(r.used<=200);assert.ok(r.warnings.length);assert.doesNotMatch(r.text,/长/);});
test('spoilers filter before title, search, sources, context and trace rows; local additions never become canon',t=>{const s=new C.Store(dir(t));const e=local('secret','秘密正文',{title:'秘密标题',spoiler:true});s.mutate('edit',{entry:e},s.revision(),C.BASE.version);assert.equal(s.view({query:'秘密'}).rows.length,0);assert.throws(()=>s.sources(e.id),/没有此/);const off=C.select(s.snapshot(M.GROUP),W.empty('a'),'秘密');assert.doesNotMatch(JSON.stringify(off),/秘密标题|秘密正文|local-secret/);const on=C.select(s.snapshot(M.GROUP),W.empty('a'),'秘密',true);assert.match(on.text,/个人扩展/);assert.match(on.text,/秘密正文/);assert.equal(s.view({spoilers:true}).rows.find(r=>r.id===e.id).origin,'user-edited');});
test('request capture precedes awaits, changes apply only to next capture; disabled plugin suppresses both layers',t=>{const s=new C.Store(dir(t)),{aiConfig}=require('../dist/runtime/plugins/dialogue-transaction.cjs');const c={worldbook:{snapshot:()=>W.empty('a')},get collectionWorldbook(){return s.snapshot(M.GROUP);},state:{ai:{},character:{}},activeAppearance:()=>null};const first=aiConfig(c);edit(s);assert.doesNotMatch(C.select(first.collectionWorldbook,first.worldbook,'').text,/本地改写/);assert.match(C.select(aiConfig(c).collectionWorldbook,W.empty('a'),'').text,/本地改写/);c.platformPlugins={context:()=>undefined};assert.equal(aiConfig(c).worldbook,undefined);assert.equal(aiConfig(c).collectionWorldbook,undefined);});
test('loopback sees single combined context with canonical restrictions; older request uses captured revision',async t=>{const s=new C.Store(dir(t)),requests=[],server=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;requests.push(JSON.parse(raw));res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({segments:[{text:'了解了。',emotion:'neutral'}]})},finish_reason:'stop'}]}));});await require('../tools/loopback-port.cts').listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});const config={baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'collection-fixture',worldbook:W.empty('example-work.bunji'),collectionWorldbook:s.snapshot(M.GROUP)};edit(s);await require('../dist/runtime/ai.cjs').replyTurn({config,text:'新人入场',stats:require('../dist/runtime/state.cjs').defaults()});const msgs=requests[0].messages.filter(r=>r.role==='system');assert.equal(msgs.filter(m=>m.content.startsWith('世界书补充资料')).length,1);const text=msgs.map(m=>m.content).join('\n');assert.match(text,/新进场人员教育实施表/);assert.doesNotMatch(text,/本地改写/);assert.match(text,/不覆盖角色身份、已确认关系/);assert.match(text,/已确认剧情/);});
