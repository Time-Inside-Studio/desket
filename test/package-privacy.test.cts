// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');
test('scenario travel delivery admits only listed runtime files',()=>{
 const assert=require('node:assert/strict'),privacy=require('../tools/package-privacy.cts');
 for(const file of privacy.SCENARIO_TRAVEL_FILES){
  assert.equal(privacy.included(file),true,file);
  assert.equal(privacy.included(file,{engineOnly:true}),false,file);
 }
 for(const file of ['mvp/scenario-travel-20261126/README.md','mvp/scenario-travel-20261126/session.test.cjs','mvp/scenario-library-20261124/extraction.json','mvp/scenario-travel-20261126/private/companion.json','qa/scenario-adaptation-20261125/catalog.json'])assert.equal(privacy.included(file),false,file);
});
test('restore and story staging variants remain private even when incomplete',()=>{const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs'),assert=require('node:assert/strict');for(const file of ['restore-pending.json.tmp-owned','nested/restore-pending.json.tmp-owned','state.json.restore-tmp-owned','journal/legacy.jsonl.restore-tmp-owned','story-dlc.json.tmp-owned']){assert.equal(privacy.isPrivate(file),true);assert.equal(backup.group(file),null);}});
test('offline profile migration manifests remain private even after renaming',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const name of ['daily.pet-profile-copy','daily.pet-profile-copy.json','daily.pet-profile-copy.json.bak']){require('node:assert/strict').equal(privacy.isPrivate(name),true);require('node:assert/strict').equal(backup.group(name),null);}
 require('node:assert/strict').ok(privacy.findings('renamed.json',Buffer.from(JSON.stringify({format:'pet-profile-copy',sourceFiles:[],businessFiles:[],sourceUnchanged:true,backupVerified:true}))).includes('private-profile-copy'));
});
test('isolated shared chats, encrypted connections, recovery copies and renamed backups stay private',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const file of ['multi-chat-workspace.json','multi-chat-workspace.json.lock','multi-chat-workspace.json.uuid.tmp','multi-chat-before-restore-a.json','multi-chat-backup.json','nested/multi-chat-mvp/roles/friend/companion.json','shared.pet-multi-chat-backup.tmp']){assert.equal(privacy.isPrivate(file),true,file);assert.equal(privacy.included(file),false,file);assert.equal(backup.group(file),null,file);}
 for(const format of ['pet-multi-chat-workspace','pet-multi-chat-backup','pet-multi-chat-recovery'])for(const raw of [JSON.stringify({format,version:1}),JSON.stringify({format,version:1}).replace('multi-chat','multi\\u002dchat')])assert.ok(privacy.findings('assets/renamed.json',Buffer.from(raw)).includes('private-multi-chat'));
 assert.equal(privacy.included('prototypes/multi-chat-mvp-20261114/main.cjs'),false);
 const settings={intervalMinutes:5,sidebarFontSize:18,sidebarCollapsed:false};
 for(const payload of [{format:'pet-multi-chat-workspace',version:1,settings},{format:'pet-multi-chat-backup',version:1,payload:{workspace:{settings}}},{settings},settings])assert.ok(privacy.findings('assets/renamed-preferences.json',Buffer.from(JSON.stringify(payload))).includes('private-multi-chat'));
 for(const file of ['multi-chat-workspace.json.bak','multi-chat-workspace.json.restore-123.tmp']){assert.equal(privacy.included(file),false);assert.equal(backup.group(file),null);}
});
test('dynamic shared chat archives and renamed backups remain platform-private',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const file of ['multi-chat/workspace.json','multi-chat/workspace.json.uuid.tmp','multi-chat/workspace.json.bak','multi-chat/before-restore-123.json','multi-chat/ready.json','nested/multi-chat/seeded.json','shared.pet-multi-chat-backup']){assert.equal(privacy.included(file),false,file);assert.equal(backup.group(file),null,file);}
 for(const format of ['pet-multi-chat-live','pet-multi-chat-live-backup'])assert.ok(privacy.findings('assets/renamed-live.json',Buffer.from(JSON.stringify({format,version:1}))).includes('private-multi-chat'));
 const extracted={surface:'window',topic:'fixture',participants:Array.from({length:5},(_,index)=>({characterId:`test.role-${index}`,profileId:`profile-${index}`})),lines:[]};
 assert.ok(privacy.findings('assets/extracted-session.json',Buffer.from(JSON.stringify(extracted))).includes('private-multi-chat'));
 const travel={scenarioTravel:true,surface:'window',participants:[],lines:[]};
 assert.ok(privacy.findings('assets/extracted-travel-session.json',Buffer.from(JSON.stringify(travel))).includes('private-multi-chat'));
 assert.equal(privacy.included('prototypes/multi-chat-live-mvp-20261115/main.cjs'),false);
});
test('production shared chat implementation ships while chat data and private backups stay excluded',()=>{
 const privacy=require('../tools/package-privacy.cts'),policy=require('../dist/runtime/platform/data-policy.cjs');
 for(const file of ['host.cjs','service.cjs','directory.cjs','context.cjs','desktop.cjs','memory.cjs','store.cjs','expression-plan.cjs'])assert.equal(privacy.included('src/shared-chat/'+file),true,file);
 for(const file of ['multi-chat/workspace.json','multi-chat/workspace.json.uuid.tmp','multi-chat/workspace.json.bak','nested/multi-chat/before-restore-id.json','chat.pet-multi-chat-backup.bak'])assert.equal(privacy.included(file),false,file);
 assert.equal(policy.inventory.find(i=>i.owner==='platform-shared-chat').category,'persistent');
 assert.equal(privacy.PUBLIC_DOCS.has('shared-chat.md'),true);
 assert.equal(privacy.included('docs/shared-chat.md'),true);
 assert.deepEqual(privacy.findings('docs/shared-chat.md',fs.readFileSync(path.join(__dirname,'../docs/shared-chat.md'))),[]);
});
test('creative studio projects, caches, layouts and renamed author documents stay private',()=>{
 const policy=require('../tools/package-privacy.cts');
 for(const file of ['creative-studio/assets/a.png','creative-studio/build-1/payload/body.png','creative-studio/workspace.json','creative-studio.backup/assets/a.png','draft.pet-art-project','draft.pet-art-project.tmp-123'])assert.equal(policy.isPrivate(file),true,file);
 for(const format of ['pet-art-project','pet-creative-workspace','pet-creative-backup','pet-creative-preview'])assert.ok(policy.findings('renamed.json',Buffer.from(JSON.stringify({format,version:1}))).includes('private-creative-studio'));
 assert.ok(policy.findings('renamed.json',Buffer.from(JSON.stringify({format:'pet-art-project',version:2,states:[{trigger:'walk',frames:['frame-1','frame-2']}]}))).includes('private-creative-studio'));
 for(const file of ['creative-studio/build-extension/payload/appearance.json','creative-studio/build-extension/payload/frames/frame.png']){assert.equal(policy.isPrivate(file),true,file);assert.equal(require('../dist/runtime/data-backup.cjs').group(file),null,file);}
 for(const file of ['draft.pet-art-project.tmp-123','draft.pet-creative-backup','draft.pet-creative-backup.tmp-123','creative-studio/snapshots/id/source/appearance.json']){assert.equal(policy.isPrivate(file),true,file);assert.equal(require('../dist/runtime/data-backup.cjs').group(file),null,file);}
 assert.ok(policy.findings('renamed.json',Buffer.from(JSON.stringify({backupFormat:'pet-creative-backup'}))).includes('private-creative-studio'));
 assert.equal(require('../dist/runtime/data-backup.cjs').group('creative-studio/assets/a.png'),null);
});
test('creative workbench runtime and private authoring files stay outside the main package',()=>{
 const policy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const name of ['host.cjs','legacy-service.cjs','compiler.cjs','create-static-pack.cjs'])assert.equal(policy.included('src/creative-workbench/'+name),false,name);
 assert.equal(policy.included('dist/runtime/workshop.cjs'),false);
 for(const name of ['distribution.json','ui.js','ui.js.LICENSE.txt','async/6.js','async/6.js.LICENSE.txt','THIRD-PARTY-NOTICES.txt'])assert.equal(policy.included('dist/renderer/creative/'+name),false,name);
 for(const name of ['workspace.json','async/credentials.json','private.txt'])assert.equal(policy.included('dist/renderer/creative/'+name),false,name);
 for(const file of ['creative-studio/desktop-preview/id/engine/resources/app.asar','creative-studio/snapshots/id/source/body.png','nested/creative-studio/workspace.json','author.pet-creative-backup.tmp-id']){assert.equal(policy.isPrivate(file),true,file);assert.equal(backup.group(file),null,file);}
 assert.equal(require('../dist/runtime/platform/data-policy.cjs').inventory.find(r=>r.owner==='platform-creative-workbench').category,'authorAssets');
 assert.equal(policy.PUBLIC_DOCS.has('创作工坊.md'),false);
});
test('generated runtime delivery admits only the documented Electron and renderer outputs',()=>{
 const policy=require('../tools/package-privacy.cts');
 for(const file of ['dist/renderer/windows/main/pet.html','dist/renderer/windows/main/graph-layout-worker.js','dist/renderer/windows/workshop/scene.html','dist/renderer/platform/window-ui.css','dist/renderer/platform/file-search.js','dist/electron/main.cjs','dist/electron/pet-preload.cjs','dist/electron/profile-writer.cjs','dist/electron/appearance','dist/electron/appearance/actor.cjs','dist/electron/appearance/meaning.cjs','dist/electron/appearance/outcome.cjs','dist/electron/appearance/recovery.cjs','dist/electron/appearance/requests.cjs','dist/electron/appearance/capabilities.cjs','dist/electron/appearance/state-input.cjs','dist/electron/appearance/transition.cjs','dist/electron/roles','dist/electron/roles/context.cjs','dist/renderer/platform/platform-ui.js','dist/renderer/relationship-graph/async/6.js.LICENSE.txt'])assert.equal(policy.included(file),true,file);
 for(const file of ['dist/renderer/windows/main/scene.html','dist/renderer/scene-ui/settings.json','dist/renderer/windows/main/preferences.json','dist/renderer/windows/workshop/unregistered.js','dist/electron/settings.json','dist/electron/unreviewed.cjs','dist/electron/appearance-actor.cjs','dist/electron/role-context.cjs','dist/electron/appearance/unreviewed.cjs','dist/electron/roles/settings.json','dist/renderer/platform/user-data.json','dist/renderer/relationship-graph/async/credentials.json','dist/other/example.js'])assert.equal(policy.included(file),false,file);
});
test('standalone workbench profiles and staged copies stay out of builds and pet backups',()=>{
 const policy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const folder of ['creative-studio.standalone-trial','nested/Creative-Studio.Standalone-Trial.backup','creative-studio_standalone-stage']){
  for(const name of ['creative-studio/workspace.json','Preferences','platform-packages/registry.json']){
   const file=`${folder}/${name}`;
   assert.equal(policy.isPrivate(file),true,file);
   assert.equal(policy.included(file),false,file);
   assert.equal(backup.group(file),null,file);
  }
 }
});
test('public package guides and SDK examples are admitted individually without author projects or keys',()=>{
 const privacy=require('../tools/package-privacy.cts');for(const name of ['package-management.md','package-plugin-sdk.md','package-examples/counter/manifest.json','package-examples/counter/payload/main.js','package-examples/summary/manifest.json','package-examples/summary/payload/main.js','package-examples/LICENSE'])assert.equal(privacy.included('docs/'+name),true,name);
 for(const name of ['docs/package-examples/counter/project.json','docs/package-examples/counter/signing.pem','docs/package-examples/summary/payload/private.json','docs/new-session-handoff-unified-packages-20261113.md'])assert.equal(privacy.included(name),false,name);
});
test('scoped storage example is individually public without widening its folder',()=>{
 const privacy=require('../tools/package-privacy.cts');for(const name of ['manifest.json','payload/main.js']){const file='docs/package-examples/scoped-storage/'+name;assert.equal(privacy.included(file),true);assert.deepEqual(privacy.findings(file,fs.readFileSync(file)),[]);}
 assert.equal(privacy.included('docs/package-examples/scoped-storage/project.json'),false);assert.equal(privacy.included('docs/package-examples/scoped-storage/payload/private.json'),false);
});
test('synthetic character media animation theme samples and v3 schemas are individually admitted and privacy checked',()=>{
 const privacy=require('../tools/package-privacy.cts'),files=['package-schemas-v3.json','package-examples/README.md','package-examples/character/manifest.json',...['character-pack.json','body.png','appearance.json','profile.json','persona.json','appearance-rules.json','interaction-rules.json','behavior.json'].map(f=>'package-examples/character/payload/'+f),
  'package-examples/media/manifest.json','package-examples/media/payload/scene.png','package-examples/media/payload/silence.wav','package-examples/animation/manifest.json',...['character-pack.json','appearance.json','rules.json','blink.gif'].map(f=>'package-examples/animation/payload/'+f),'package-examples/theme/manifest.json','package-examples/theme/payload/theme.json'];
 for(const file of files){assert.equal(privacy.PUBLIC_DOCS.has(file),true,file);assert.equal(privacy.included('docs/'+file),true,file);assert.deepEqual(privacy.findings('docs/'+file,fs.readFileSync(path.join(__dirname,'../docs',file))),[],file);}
 for(const file of ['docs/package-examples/character/project.json','docs/package-examples/animation/payload/unknown.gif','docs/package-examples/theme/payload/profile-settings.json','docs/package-examples/private.pem'])assert.equal(privacy.included(file),false,file);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/package-schemas-v3.json'))).schemas,require('../dist/runtime/platform/package-contract.cjs').schemas);
});
test('package state, archives, trust, transactions and renamed snapshots remain private',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const name of ['package-manager/registry.json','package-manager.bak/trust.json','nested/package-manager/transactions/id/intent.json','package-manager.tmp-a/plugin-data/x/settings.json','package-manager/imports/id/content.pet-story','package-manager-transfer-test/archive.zip','package-manager-transfer-test.bak/archive.zip','assets/packages.pet-package-snapshot','assets/packages.pet-package-snapshot.bak','assets/example.petpkg','assets/example.petpkg.sha256','assets/example.petpkg.ready.json.bak']){assert.equal(privacy.isPrivate(name),true,name);assert.equal(backup.group(name),null,name);}
 for(const format of ['registry','transaction','trust','grant','delivery','snapshot','receipt'])for(const raw of [JSON.stringify({format:'pet-package-manager-'+format,version:1}),JSON.stringify({format:'pet-package-manager-'+format,version:1}).replace('package','pack\\u0061ge')])assert.ok(privacy.findings('assets/renamed.txt',Buffer.from(raw)).includes('private-package-manager'));
 for(const file of ['src/platform/package-contract.cjs','src/platform/package-files.cjs'])assert.equal(privacy.included(file),true);
});
test('interrupted package atomic writes remain private even with incomplete JSON',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const name of ['package-manager/grants.json.tmp-123','assets/package-manager/trust.json.tmp-123','nested/package-manager.bak/plugin-data/id/store.json.tmp-123','package-manager.tmp-123/registry.json.tmp-456']){
  assert.equal(privacy.isPrivate(name),true,name);assert.equal(privacy.included(name),false,name);assert.equal(backup.group(name),null,name);
 }
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-package-privacy-partial-'));try{
  const dir=path.join(root,'package-manager');fs.mkdirSync(dir);const file=path.join(dir,'grants.json.tmp-123');fs.writeFileSync(file,'{"format":"pet-package-manager-grant","entries":[');
  assert.equal(privacy.isPrivate(path.relative(root,file)),true);assert.equal(backup.group(path.relative(root,file)),null);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('scoped plugin data and explicit scope grants stay private in stores and renamed exports',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const file of ['package-manager/plugin-data/id/store.json','package-manager/plugin-data/id/restore.pet-plugin-data-backup','nested/package-manager.bak/plugin-data/id/store.json.tmp-a','package-manager/grants.json.bak']){assert.equal(privacy.isPrivate(file),true,file);assert.equal(backup.group(file),null,file);}
 for(const format of ['pet-package-manager-plugin-data','pet-package-manager-grant'])assert.ok(privacy.findings('assets/renamed.json',Buffer.from(JSON.stringify({format,version:1,scopedEntries:[],storageTargets:[]}))).includes('private-package-manager'));
 const registry={format:'pet-package-manager-registry',version:1,pluginData:{'function-plugin:test.plugin':'11111111-1111-4111-8111-111111111111'},pluginDataOwners:{'function-plugin:test.plugin':'test.author'}};
 for(const file of ['package-manager/generations/owner.json','nested/package-manager.bak/generations/owner.json.tmp-a']){assert.equal(privacy.isPrivate(file),true);assert.equal(backup.group(file),null);}assert.ok(privacy.findings('assets/renamed.json',Buffer.from(JSON.stringify(registry))).includes('private-package-manager'));
});
test('explicit plugin data backup and its renamed contents remain private',()=>{
 const backup=require('../dist/runtime/data-backup.cjs');for(const file of ['assets/export.pet-plugin-data-backup','assets/export.pet-plugin-data-backup.tmp-123','nested/export.pet-plugin-data-backup.bak']){assert.equal(privacy.isPrivate(file),true,file);assert.equal(backup.group(file),null,file);}
 for(const version of [1,2])for(const file of ['assets/renamed.json','assets/renamed.txt'])assert.ok(privacy.findings(file,Buffer.from(JSON.stringify({format:'pet-plugin-data-backup',version,items:[],sha256:'a'.repeat(64)}))).includes('private-package-manager'));
});
test('package dependencies ship their runtime graph and licenses without authoring files',()=>{
 assert.equal(privacy.included('node_modules/yazl/node_modules'),true);assert.equal(privacy.included('node_modules/yazl/node_modules/buffer-crc32/dist/index.cjs'),true);assert.equal(privacy.included('node_modules/yazl/node_modules/buffer-crc32/README.md'),false);
 for(const name of ['semver/index.js','semver/functions/valid.js','semver/internal/re.js','semver/classes/range.js','semver/ranges/subset.js','yazl/index.js','quickjs-emscripten-core/dist/index.js','@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.cjs','@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm','@jitl/quickjs-ffi-types/dist/index.js','quickjs-emscripten-core/LICENSE'])assert.equal(privacy.included('node_modules/'+name),true,name);
 for(const name of ['semver/README.md','semver/bin/semver.js','quickjs-emscripten-core/README.md','quickjs-emscripten-core/dist/index.d.ts','@jitl/quickjs-wasmfile-release-sync/dist/index.js.map'])assert.equal(privacy.included('node_modules/'+name),false,name);
});
test('platform navigation and appearance preferences stay in browser storage and out of deliveries',()=>{
 const assert=require('node:assert/strict'),privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const file of ['Local Storage/leveldb/000003.ldb','nested/Local Storage.backup/leveldb/MANIFEST-000001']){
  assert.equal(privacy.isPrivate(file),true);
  assert.equal(privacy.included(file),false);
  assert.equal(backup.group(file),null);
 }
 for(const value of [{format:'desket-platform-navigation',layout:'side',width:212},{'desket.platform.navigation':'stored layout'}]){
  assert.ok(privacy.findings('assets/renamed.json',Buffer.from(JSON.stringify(value))).includes('private-platform-navigation'));
 }
 for(const mode of ['light','dark']){
  const value={'desket.platform.appearance':mode};
  assert.ok(privacy.findings('assets/renamed-preferences.txt',Buffer.from(JSON.stringify(value))).includes('private-platform-appearance'));
 }
});
test('graph view preferences are detected under renamed export paths',()=>{
 const privacy=require('../tools/package-privacy.cts');
 for(const value of [{format:'pet-graph-views',version:1,entries:[]},{graphViews:{format:'pet-graph-views',version:1,entries:[]}}])assert.ok(privacy.findings('assets/renamed-preferences.txt',Buffer.from(JSON.stringify(value))).includes('private-graph-views'));
 assert.deepEqual(privacy.findings('assets/layout-description.json',Buffer.from(JSON.stringify({title:'关系网视角使用说明'}))),[]);
 const backup=require('../dist/runtime/data-backup.cjs');for(const file of ['graph-views.json','graph-views.json.bak','graph-views.json.tmp-qa','graph-views.json.lock','nested/graph-views.json']){assert.equal(privacy.isPrivate(file),true);assert.equal(backup.group(file),null);}
 assert.equal(privacy.included('src/platform/graph-views.cjs'),true);assert.equal(privacy.included('src/graph-layout-worker.js'),true);
});
test('extended memory data, vectors, routing and shared exports never ship or enter a role backup',()=>{
  const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
  for(const file of ['model-routing-v1.json','model-routing-v1.json.bak','memory-catalog-v1.json.tmp-a','assets/memory-index-v1/abc/vector.bin','memory-index-v1.bak/cache','exports/shared.pet-memory-backup','shared.pet-memory-backup.tmp']){assert.equal(privacy.included(file),false,file);assert.equal(backup.group(file),null,file);}
  for(const value of [{format:'pet-memory-catalog',version:1,records:[]},{format:'pet-shared-memory-backup',version:1,records:[]},{version:1,chat:{fallbackConnectionId:'example'}}])assert.ok(privacy.findings('assets/renamed-export.txt',Buffer.from(JSON.stringify(value))).includes('private-extended-memory'));
  for(const file of ['src/memory-engine.cjs','src/model-routing.cjs','src/platform/model-extensions.cjs'])assert.equal(privacy.included(file),true,file);
});
test('story projects, libraries, progress and disguised exports stay private',()=>{
  const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
  for(const file of ['story-studio/library/a.json','story-studio/progress/a.json.tmp-1234','story-studio/draft.pet-project','story-studio/draft.pet-project.tmp-1234','assets/story-studio.bak/progress/a.json','DesketStoryStudio/Cache/a','nested/DesketStoryStudio.bak/random.txt','assets/draft.pet-project','assets/episode.pet-story','assets/episode.pet-story.bak','assets/story.pet-story-backup.tmp']){assert.equal(privacy.included(file),false,file);assert.equal(backup.group(file),null,file);}
  for(const format of ['pet-story-project','pet-story-dlc','pet-story-progress','pet-story-library-backup'])for(const value of [JSON.stringify({format,version:1}),JSON.stringify({format,version:1}).replace('pet-story','pet\\u002dstory')])assert.ok(privacy.findings('assets/renamed-art.txt',Buffer.from(value)).includes('private-story-studio'));
  for(const format of ['pet-story-project','pet-story-dlc','pet-story-progress','pet-story-library-backup'])assert.ok(privacy.findings('assets/renamed-v2.json',Buffer.from(JSON.stringify({format,version:2,schemaVersion:2}))).includes('private-story-studio'));
  assert.ok(privacy.findings('assets/renamed-mixed.txt',Buffer.from(JSON.stringify({format:'pet-story-library-backup',version:2,items:[{bundle:{schemaVersion:1},progress:null},{bundle:{schemaVersion:2},progress:null}]}))).includes('private-story-studio'));
  assert.ok(privacy.findings('assets/renamed-progress.json',Buffer.from(JSON.stringify({storyHash:'x',nodeId:'first',before:{}}))).includes('private-story-studio'));
  for(const file of ['src/story-studio/model.cjs','src/story-studio/studio.css','dist/renderer/story/story-studio.js','dist/renderer/story/story-studio-manifest.json'])assert.equal(privacy.included(file),false,file);
});
test('launch history stays private in settings exports and every backup or temporary variant',()=>{
  const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
  for(const file of ['platform-launch-history.json','platform-launch-history.json.bak','platform-launch-history.tmp/index.dat']){assert.equal(privacy.isPrivate(file),true);assert.equal(backup.group(file),null);}
  assert.ok(privacy.findings('assets/renamed-export.txt',Buffer.from(JSON.stringify({launchHistory:[{characterId:'test.role',version:'1',startedAt:1}]}))).includes('private-launch-history'));
});
test('every shipped title image has a per-file original-art digest and tampering is rejected',()=>{
  const privacy=require('../tools/package-privacy.cts'),base=path.resolve(__dirname,'../assets/ui/collections/example-work');
  for(const name of fs.readdirSync(base).filter(n=>n.endsWith('.png'))){const relative='assets/ui/collections/example-work/'+name,bytes=fs.readFileSync(path.join(base,name));assert.ok(privacy.TITLE_ART.has(relative));assert.ok(!privacy.findings(relative,bytes).includes('original-art-integrity'));assert.ok(privacy.findings(relative,Buffer.from('tampered')).includes('original-art-integrity'));}
  assert.ok(privacy.findings('assets/ui/collections/example-work/unlisted.png',Buffer.from('unlisted')).includes('original-art-integrity'));
});
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const privacy=require('../tools/package-privacy.cts');
test('graph profile edits, empty records and disguised extracts never ship or enter role backups',()=>{
 const backup=require('../dist/runtime/data-backup.cjs');for(const entries of [[],[{nodeId:'entity:qa:qa.friend',fields:{name:'私人笔记'}}]])for(const value of [{format:'pet-graph-profile-overrides',version:1,entries},{graphProfiles:{version:1,entries}}])assert.ok(privacy.findings('assets/renamed-notes.txt',Buffer.from(JSON.stringify(value))).includes('private-graph-profiles'));
 for(const file of ['platform-settings.json','platform-settings.json.bak','platform-settings.json.tmp-graph','platform-settings.json.lock']){assert.equal(privacy.isPrivate(file),true);assert.equal(backup.group(file),null);}
 assert.equal(privacy.included('src/platform/graph-profile-overrides.cjs'),true);
});
test('installed declarative themes and imported fonts remain inside excluded role storage',()=>{
 for(const file of ['character-library/packages/test.role/1.0.0/ui/theme.json','character-library/packages/test.role/1.0.0/ui/display.woff2','assets/character-library/packages/test.role/1.0.0/ui/theme.json'])assert.equal(privacy.included(file),false,file);
 for(const file of ['src/platform/ui-theme.cjs','dist/renderer/platform/platform-ui.js','dist/renderer/platform/platform-ui.css','assets/ui/fonts/geist-400.woff2'])assert.equal(privacy.included(file,{engineOnly:true}),true,file);
});
const {verifyZip}=require('../tools/verify-private-zip.cts');
test('M3 roster and explicit series bindings stay private after renaming and out of individual backups',()=>{
  const roster={version:1,maxInstances:4,autoRestore:false,roster:[{characterId:'test.alpha',version:'1.0.0'}]};
  for(const data of [roster,{multiRole:roster},{seriesBindings:[]}])assert.ok(privacy.findings('assets/renamed-roster.txt',Buffer.from(JSON.stringify(data))).includes('private-multi-role-state'));
  for(const file of ['platform-settings.json','platform-settings.json.bak','platform-settings.json.tmp-m3']){assert.equal(privacy.isPrivate(file),true);assert.equal(require('../dist/runtime/data-backup.cjs').group(file),null);}
});
test('series identity bindings remain private after the final manual binding is removed',()=>{
  const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
  const binding={characterId:'test.one',version:'1.0.0',relationId:'friend',targetCharacterId:'test.two',targetVersion:'1.0.0',sourceHash:'a'.repeat(64),targetHash:'b'.repeat(64)};
  for(const bindings of [[binding],[]])for(const value of [{version:1,bindings},{seriesBindings:{version:1,bindings}}])assert.ok(privacy.findings('assets/renamed-identities.txt',Buffer.from(JSON.stringify(value))).includes('private-multi-role-state'));
  for(const file of ['platform-settings.json','platform-settings.json.bak','platform-settings.json.tmp-series']){assert.equal(privacy.isPrivate(file),true);assert.equal(backup.group(file),null);}
  for(const file of ['src/platform/series-identities.cjs','src/platform/series-index.cjs'])assert.equal(privacy.included(file),true);
});
test('final ZIP verifies native ASAR unpacked bytes and rejects missing changed or unindexed companions',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'asar-unpacked-privacy-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));const source=path.join(base,'source'),delivery=path.join(base,'delivery'),resources=path.join(delivery,'App/resources');fs.mkdirSync(path.join(source,'src'),{recursive:true});fs.mkdirSync(resources,{recursive:true});fs.writeFileSync(path.join(source,'src/native.node'),'synthetic native module');fs.writeFileSync(path.join(source,'package.json'),'{}');await require('@electron/asar').createPackageWithOptions(source,path.join(resources,'app.asar'),{unpack:'**/*.node'});
  let n=0;async function archive(){const file=path.join(base,'test-'+n+++'.zip'),r=spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),delivery,file],{windowsHide:true});assert.equal(r.status,0);return file;}
  assert.equal((await verifyZip(await archive())).ok,true);const native=path.join(resources,'app.asar.unpacked/src/native.node');fs.writeFileSync(native,'changed native module');await assert.rejects(verifyZip(await archive()),/Missing or changed ASAR unpacked/);fs.unlinkSync(native);await assert.rejects(verifyZip(await archive()),/Missing or changed ASAR unpacked/);fs.writeFileSync(native,'synthetic native module');fs.writeFileSync(path.join(resources,'app.asar.unpacked/src/extra.node'),'extra');await assert.rejects(verifyZip(await archive()),/Unindexed ASAR unpacked/);
});
test('offline update recovery and private signing material cannot travel as renamed assets or character backups',()=>{
  const Backup=require('../dist/runtime/data-backup.cjs'),crypto=require('node:crypto');
  for(const file of ['Local State','assets/Local State.bak','update-state/runtime/id/health-id/session/Local State']){assert.equal(privacy.included(file),false);assert.equal(Backup.group(file),null);}
  for(const file of ['update-install.json','assets/update-staging/task/payload/app.exe','assets/update-transactions.bak/task/FAILED.json','update-staging.lock.tmp','update-selection.json.bak','update-health.json','update-source.json']){
    assert.equal(privacy.included(file),false,file);assert.equal(Backup.group(file),null);
  }
  for(const format of ['install','transaction','staged','source','health','selection','tool-result','request','package-build','program-switch','bootstrap','activation','aborted','prepared','launcher-build']){
    const value=JSON.stringify({format:'pet-platform-update-'+format,schemaVersion:1});
    for(const text of [value,value.replace('format','for\\u006dat')])assert.ok(privacy.findings('assets/renamed.txt',Buffer.from(text)).includes('private-update-state'));
  }
  const pair=crypto.generateKeyPairSync('ed25519'),der=pair.privateKey.export({format:'der',type:'pkcs8'});
  for(const file of ['assets/renamed.png','assets/renamed.der','assets/renamed.txt'])assert.ok(privacy.findings(file,der).includes('private-key'));
  for(const file of ['assets/self-use-ed25519.pk8','assets/SIGNING.PK8'])assert.equal(privacy.included(file),false);
  assert.ok(!privacy.findings('assets/public.der',pair.publicKey.export({format:'der',type:'spki'})).includes('private-key'));
});
test('failed resource imports stay private even when their recovery directory is moved',()=>{
  const Backup=require('../dist/runtime/data-backup.cjs');
  for(const file of ['character-library/.failed-import-owned/character-pack.json','assets/.failed-import-owned/frame.png','assets/.failed-import-owned.tmp/character-pack.json']){
    assert.equal(privacy.included(file),false,file);assert.ok(privacy.findings(file,Buffer.from('{}')).includes('private-file'));assert.equal(Backup.group(file),null);
  }
});

test('shortcuts carrying private profile arguments never enter application or final delivery',()=>{
  for(const file of ['assets/start.lnk','assets/start.LNK','src/start.lnk.backup','delivery/start.lnk.tmp-copy']){
    assert.equal(privacy.included(file),false,file);
    assert.ok(privacy.findings(file,Buffer.from([76,0,0,0])).includes('private-file'),file);
  }
  assert.equal(require('../dist/runtime/data-backup.cjs').group('start.lnk'),null);
});

test('care resume boundary remains private in settings, renamed files and backup variants',()=>{
  for(const file of ['platform-settings.json','platform-settings.json.bak','platform-settings.json.tmp-care'])assert.equal(privacy.included('assets/'+file),false);
  assert.ok(privacy.findings('assets/renamed-care.json',Buffer.from(JSON.stringify({careResumedAt:123456789}))).includes('private-care-state'));
  assert.equal(require('../dist/runtime/data-backup.cjs').group('platform-settings.json'),null);
});

test('platform settings, role overrides and encrypted connection variants never enter distribution',()=>{
  for(const file of ['platform-settings.json','platform-settings.json.bak','platform-settings.json.tmp-123','profile-settings.json','profile-settings.json.lock','profile-settings.json.bak','platform-credentials/abcd.bin','platform-credentials.backup/abcd.bin','platform-assets/abcd/scene.png','platform-assets.backup/music.ogg'])assert.equal(privacy.isPrivate(file),true,file);
  for(const file of ['src/platform-settings.js','src/material-library.js','src/platform.js'])assert.equal(privacy.included(file),true,file);
  for(const file of ['src/platform-settings.js','src/material-library.js','src/platform.js'])assert.equal(privacy.included(file,{currentRuntime:true}),false,file);
  assert.equal(privacy.included('dist/runtime/platform-settings.js',{currentRuntime:true}),true);
  for(const format of ['pet-platform-settings','pet-profile-settings','pet-platform-language'])assert.ok(privacy.findings('assets/renamed-config.txt',Buffer.from(JSON.stringify({format,version:1}))).includes('private-platform-settings'));
  const Backup=require('../dist/runtime/data-backup.cjs');assert.equal(Backup.group('platform-settings.json'),null);assert.equal(Backup.group('platform-credentials/abcd.bin'),null);assert.equal(Backup.group('profile-settings.json'),'state');
});

test('global API v2 and detached migration records remain private without their format marker',()=>{
  const models=require('../dist/runtime/platform/global-api-settings.cjs').defaults();
  for(const version of [1,2])assert.ok(privacy.findings('assets/renamed.json',Buffer.from(JSON.stringify({format:'pet-platform-settings',version,api:{models}}))).includes('private-platform-settings'));
  assert.ok(privacy.findings('assets/routes.json',Buffer.from(JSON.stringify({models}))).includes('private-global-api-config'));
  assert.ok(privacy.findings('assets/history.json',Buffer.from(JSON.stringify({selected:'old',sources:[],confirmedAt:'2026-11-11'}))).includes('private-api-migration'));
  for(const file of ['platform-settings.json','platform-settings.json.bak','platform-settings.json.tmp-api','platform-settings.json.bak.tmp-api','platform-settings.language.json','platform-settings.language.json.bak','platform-settings.language.json.lock','platform-settings.language.json.tmp-random','platform-settings.language.json.bak.tmp-random','profile-settings.json.bak.tmp-api','platform-credentials/one.bin']){assert.equal(privacy.isPrivate(file),true);assert.equal(require('../dist/runtime/data-backup.cjs').group(file),null);}
});

test('profile identity metadata and all temporary, lock and backup variants stay private and out of character backups',()=>{
  const Backup=require('../dist/runtime/data-backup.cjs'),value={format:'pet-platform-profiles',schemaVersion:1,profiles:[]};
  for(const name of ['platform-profiles.json','platform-profiles.json.lock','platform-profiles.json.tmp-123','platform-profiles.json.bak','PLATFORM-PROFILES.backup/index.dat']){
    assert.equal(privacy.included('assets/'+name),false);assert.ok(privacy.findings('assets/'+name,Buffer.from('{}')).includes('private-file'));
    assert.equal(Backup.group(name),null);
  }
  const plain=JSON.stringify(value),escaped=plain.replace('pet-platform','pet\\u002dplatform');
  for(const bytes of [Buffer.from(plain),Buffer.from(escaped),Buffer.from(escaped+'\n'+escaped),Buffer.from('\ufeff'+plain),Buffer.from('\ufeff'+plain,'utf16le')]){
    assert.ok(privacy.findings('assets/renamed-profile-export.txt',bytes).includes('private-platform-profiles'));
  }
  assert.deepEqual(privacy.findings('assets/ui/profile-icon.json',Buffer.from('{"width":32,"height":32}')),[]);
});

test('final ZIP refuses renamed profile identity metadata',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'a06-profile-private-zip-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const delivery=path.join(base,'delivery'),file=path.join(delivery,'resources/app/assets/export.txt');fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({format:'pet-platform-profiles',schemaVersion:1,profiles:[]}));
  const archive=path.join(base,'private.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),delivery,archive],{windowsHide:true}).status,0);
  await assert.rejects(verifyZip(archive),/private-platform-profiles/);
});

test('platform diagnostics and temp/backup variants are excluded, including renamed JSONL exports',()=>{
  const Backup=require('../dist/runtime/data-backup.cjs');
  const row={format:'pet-platform-diagnostics',schemaVersion:1,events:[]};
  for(const scope of ['platform-diagnostics','platform-diagnostics.tmp','platform-diagnostics.bak.1','platform-diagnostics-backup'])for(const name of ['opaque.dat','index.json','events.jsonl','events.jsonl.tmp','events.jsonl.bak']){
    const relative=scope+'/run/'+name;assert.equal(privacy.included('assets/'+relative),false);assert.ok(privacy.findings('assets/'+relative,Buffer.from('{}')).includes('private-file'));assert.equal(Backup.group(relative),null);
  }
  for(const [name,bytes] of [['renamed.json',Buffer.from(JSON.stringify(row))],['renamed.txt',Buffer.from(JSON.stringify(row)+'\n'+JSON.stringify(row)+'\n')],['renamed.dat',Buffer.from(JSON.stringify(row))]])assert.ok(privacy.findings('assets/'+name,bytes).includes('private-platform-diagnostics'));
  const escaped=JSON.stringify(row).replace('pet-platform','pet\\u002dplatform');
  assert.ok(privacy.findings('assets/escaped.txt',Buffer.from(escaped+'\n'+escaped)).includes('private-platform-diagnostics'));
  assert.equal(privacy.PUBLIC_DOCS.has('platform-a02-r01-contracts-20261108.md'),false);
  assert.equal(privacy.PUBLIC_DOCS.has('platform-m0-completion-20261108.md'),false);
});

test('final ZIP rejects renamed platform diagnostic exports',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'m0-private-zip-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const folder=path.join(base,'delivery'),file=path.join(folder,'resources/app/assets/export.txt');fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({format:'pet-platform-diagnostics',schemaVersion:1,events:[]}));
  const archive=path.join(base,'private.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),folder,archive],{windowsHide:true}).status,0);
  await assert.rejects(verifyZip(archive),/private-platform-diagnostics/);
});

test('isolated development and explicit candidate profiles, credentials and backup variants never enter packages or character backups',()=>{
  const Backup=require('../dist/runtime/data-backup.cjs');
  for(const scope of ['platform-dev-data','platform-dev-data.tmp','platform-dev-data.backup','ExampleCharacterPetPlatformV1Dev','ExampleCharacterPetPlatformV1Dev.bak','local-profile','local-profile.tmp','local-profile.backup','Desket-资料','Desket-资料.bak','Desket-资料.tmp']){
    for(const file of ['companion.json','companion-image.bin','companion-image.bin.tmp','state.json.bak','session/opaque.dat','temp/cache.json','appdata/ExampleCharacterPetPlatformV1Dev/opaque.dat','crashes/report.dmp']){
      const relative=scope+'/'+file;
      assert.equal(privacy.included('assets/'+relative),false);
      assert.ok(privacy.findings('assets/'+relative,Buffer.from('{}')).includes('private-file'));
      assert.equal(Backup.group(relative),null);
    }
  }
});

test('renamed application paths retain built-in asset integrity checks',()=>{
  const [asset]=privacy.BUILTIN_ROLE_ASSETS.keys();
  for(const app of ['Desket-win32-x64','ExampleCharacterPet-win32-x64']){
    const findings=privacy.findings(`delivery/${app}/resources/app/${asset}`,Buffer.from('changed asset'));
    assert.ok(findings.includes('builtin-asset-integrity'));
    assert.ok(!findings.includes('private-file'));
  }
});

test('final ZIP refuses development runtime directories even if placed inside application assets',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'platform-private-zip-'));t.after(()=>{const target=fs.realpathSync(base);assert.equal(path.dirname(target),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(target).startsWith('platform-private-zip-'));fs.rmSync(target,{recursive:true,force:true,maxRetries:5,retryDelay:80});});
  const folder=path.join(base,'delivery'),file=path.join(folder,'resources/app/assets/platform-dev-data/session/opaque.dat');
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'fixture');
  const archive=path.join(base,'private.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),folder,archive],{windowsHide:true}).status,0);
  await assert.rejects(verifyZip(archive),/Non-public application file/);
});

test('portable and source deliveries exclude the local original artwork', async (t) => {
  const sourcePolicy = require('../tools/source-package-policy.cts');
  for (const file of ['示例角色图包/fixture.png', 'assets/示例角色图包/fixture.png', 'tools/public-original-art.json']) {
    assert.equal(privacy.included(file), false, file);
    assert.equal(sourcePolicy.included(file), false, file);
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-artwork-zip-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const delivery = path.join(root, 'delivery');
  const { createHash } = require('node:crypto');
  const payload = ['Desket-win32-x64/Desket.exe', '安装 Desket.exe'];
  for (const file of payload) {
    const absolute = path.join(delivery, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, file);
  }
  const manifest = path.join(delivery, '安装文件校验.sha256');
  const writeManifest = (files) => fs.writeFileSync(manifest, files.map((file) => {
    const digest = createHash('sha256').update(fs.readFileSync(path.join(delivery, file))).digest('hex');
    return digest + '  ' + file + '\n';
  }).join(''));
  const verifyDelivery = (filename) => {
    const archive = path.join(root, filename);
    assert.equal(spawnSync('python', [path.resolve(__dirname, '../tools/package-zip.py'), delivery, archive],
      { windowsHide: true }).status, 0);
    return verifyZip(archive);
  };
  writeManifest(payload);
  assert.equal((await verifyDelivery('engine.zip')).ok, true);
  fs.writeFileSync(manifest, '0'.repeat(64) + '  missing.exe\n');
  await assert.rejects(verifyDelivery('bad-manifest.zip'), /Installer manifest mismatch/);
  const original = '资源包/示例角色图包/fixture.png';
  const artwork = path.join(delivery, original);
  fs.mkdirSync(path.dirname(artwork), { recursive: true });
  fs.writeFileSync(artwork, 'synthetic artwork');
  writeManifest([...payload, original]);
  await assert.rejects(verifyDelivery('with-artwork.zip'), /private-file/);
});

test('cursor preferences stay in excluded saves and renamed settings exports are blocked',()=>{
  const bytes=Buffer.from(JSON.stringify({version:1,settings:{cursorScale:150}}));
  for(const file of ['assets/state.json','assets/state.json.tmp','assets/state.json.bak','assets/shared-settings.json','assets/shared-settings.json.tmp','assets/shared-settings.json.bak','assets/characters/example/state.json']){
    assert.equal(privacy.included(file),false,file);assert.ok(privacy.findings(file,bytes).includes('private-file'),file);
  }
  for(const file of ['assets/renamed-settings.json','assets/renamed-settings.txt'])assert.ok(privacy.findings(file,bytes).includes('private-desktop-settings'),file);
  assert.deepEqual(privacy.findings('assets/ui/cursor-metadata.json',Buffer.from('{"width":64,"height":64}')),[]);
});

test('edge peek preference exports and backup variants never enter distributions',()=>{
  const bytes=Buffer.from(JSON.stringify({settings:{edgePeekMode:'upward'}}));
  for(const file of ['assets/state.json','assets/state.json.tmp','assets/state.json.bak','assets/shared-settings.json','assets/characters/example/state.json'])assert.equal(privacy.included(file),false);
  for(const file of ['assets/renamed-settings.json','assets/renamed-settings.txt']){const findings=privacy.findings(file,bytes);assert.ok(findings.includes('private-desktop-settings'));assert.ok(findings.includes('private-edge-peek-preference'));}
  assert.ok(privacy.findings('assets/renamed-settings.json',Buffer.from('{"edgePeekMode":"horizontal"}')).includes('private-edge-peek-preference'));
});

test('foundation dependencies admit runtime files and licenses, excluding authoring docs and tests',()=>{
  for(const name of ['gifuct-js','js-binary-schema-parser']){
    for(const file of ['package.json','LICENSE','lib/index.js'])assert.equal(privacy.included('node_modules/'+name+'/'+file),true);
    for(const file of ['demo/index.html','src/index.js','test/private.json','lib/index.js.map'])assert.equal(privacy.included('node_modules/'+name+'/'+file),false);
  }
  for(const file of ['node_modules/fast-uri/index.js','node_modules/fast-uri/lib/schemes.js','node_modules/fast-deep-equal/es6/index.js','node_modules/undici/index-fetch.js','node_modules/undici/lib/core/util.js','node_modules/@workflow/serde/dist/index.js'])assert.equal(privacy.included(file),true,file);
  for(const file of ['node_modules/fast-uri/test/equal.test.js','node_modules/fast-uri/benchmark/uri.js','node_modules/json-schema-traverse/spec/index.spec.js','node_modules/undici/docs/example.md','node_modules/undici/types/index.d.ts'])assert.equal(privacy.included(file),false,file);
  for(const file of ['node_modules/ai','node_modules/ai/dist','node_modules/ai/dist/index.js','node_modules/ai/dist/internal/index.js','node_modules/ai/LICENSE','node_modules/ajv/dist/refs/json-schema-draft-07.json','node_modules/minisearch/dist/cjs/index.cjs','node_modules/zod/index.cjs','node_modules/zod/v4/core/index.js','node_modules/zod/v4/package.json','node_modules/@ai-sdk/openai-compatible/package.json','node_modules/@ai-sdk/gateway/dist/index.js','node_modules/@vercel/oidc/dist/token-util.js'])assert.equal(privacy.included(file),true,file);
  for(const file of ['node_modules/ai/docs','node_modules/ai/docs/example.mdx','node_modules/ai/src/index.ts','node_modules/ai/dist/index.js.map','node_modules/ai/dist/index.d.ts','node_modules/zod/src','node_modules/zod/src/v4/tests/example.test.ts','node_modules/zod/v4/core/tests/private.js','node_modules/@vercel/oidc/dist/token-util.test.js','node_modules/@ai-sdk/gateway/docs/example.mdx','node_modules/@ai-sdk/openai-compatible/src/provider.ts'])assert.equal(privacy.included(file),false,file);
});
test('computed credential references are recognized without exempting dependency code or hardcoded values',()=>{
  const safe=['authorization: `Bearer ${apiKey}`;','authorization: `Bearer ${auth.token}`;','const token = `${header}.${body}.`;'];
  for(const code of safe)assert.deepEqual(privacy.findings('node_modules/@ai-sdk/gateway/dist/index.js',Buffer.from(code)),[]);
  for(const code of ['authorization: `Bearer actual-static-value`;','const token = `${header}.static-value`;','const secret = `static-value-${key}`;','const apiKey = "arbitrary-static-value";']){
    assert.ok(privacy.findings('node_modules/@ai-sdk/gateway/dist/index.js',Buffer.from(code)).includes('credential-literal'));
    assert.throws(()=>privacy.assertClean('node_modules/@ai-sdk/gateway/dist/index.js',Buffer.from(code)),error=>!error.message.includes('static-value'));
  }
});

test('final ZIP enforces dependency runtime policy and still scans admitted code',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-dependency-zip-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const delivery=path.join(base,'delivery'),runtime=path.join(delivery,'resources/app/node_modules/@ai-sdk/openai-compatible/dist/index.js');fs.mkdirSync(path.dirname(runtime),{recursive:true});
  let index=0;async function archive(){const file=path.join(base,'runtime-'+index+++'.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),delivery,file]).status,0);return file;}
  const safe='const authorization = `Bearer ${apiKey}`;';fs.writeFileSync(runtime,safe);assert.equal((await verifyZip(await archive())).ok,true);
  fs.writeFileSync(runtime,'const apiKey = "arbitrary-private-value";');await assert.rejects(verifyZip(await archive()),/credential-literal/);
  fs.writeFileSync(runtime,safe);const doc=path.join(delivery,'resources/app/node_modules/ai/docs/example.mdx');fs.mkdirSync(path.dirname(doc),{recursive:true});fs.writeFileSync(doc,'Unreviewed upstream example');await assert.rejects(verifyZip(await archive()),/Non-public application file/);
});

test('MDX guide admits reviewed files and traversal directories, never an entire docs subtree',()=>{
  const root=path.resolve(__dirname,'..');
  const nav=require('../docs/guide/navigation.json');
  assert.equal(nav.pages.length,15);
  for(const page of nav.pages){
    assert.equal(privacy.PUBLIC_DOCS.has('guide/'+page.file),true,page.file);
    privacy.assertClean('docs/guide/'+page.file,fs.readFileSync(path.join(root,'docs/guide',page.file)));
  }
  for(const directory of ['docs/guide','docs/guide/images'])assert.equal(privacy.included(directory),true);
  for(const file of ['docs/guide/private.mdx','docs/guide/images/personal.png','docs/guide/images/private.log','docs/guide/history/note.mdx'])assert.equal(privacy.included(file),false,file);
  const metadata=require('../docs/guide/images.json');
  assert.equal(metadata.images.length,privacy.PUBLIC_DOC_ASSETS.size);
  for(const item of metadata.images){
    const file='guide/'+item.file,bytes=fs.readFileSync(path.join(root,'docs',file));
    assert.equal(privacy.PUBLIC_DOCS.has(file),true,file);
    assert.equal(privacy.PUBLIC_DOC_ASSETS.get(file),item.sha256);
    assert.deepEqual(privacy.findings('docs/'+file,bytes),[]);
    assert.ok(privacy.findings('docs/'+file,Buffer.from('replaced screenshot')).includes('public-doc-asset-integrity'));
  }
});

test('MDX and offline HTML are sanitized only in staging, and executable HTML is never rewritten',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-guide-privacy-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const source=path.join(base,'source'),stage=path.join(base,'stage');fs.mkdirSync(path.join(source,'docs/guide'),{recursive:true});
  const text='C:\\Users\\private-person\\Downloads\\guide\n'+source;
  for(const file of ['index.mdx','index.html'])fs.writeFileSync(path.join(source,'docs/guide',file),text);
  fs.writeFileSync(path.join(source,'docs/guide/private.mdx'),'internal note');fs.cpSync(source,stage,{recursive:true});
  assert.equal(privacy.sanitizeStage(stage,source).changed,2);
  assert.equal(fs.existsSync(path.join(stage,'docs/guide/private.mdx')),false);
  for(const file of ['index.mdx','index.html']){
    assert.equal(fs.readFileSync(path.join(source,'docs/guide',file),'utf8'),text);
    assert.match(fs.readFileSync(path.join(stage,'docs/guide',file),'utf8'),/%USERPROFILE%.*\n<PROJECT_DIR>/);
  }
  const code=Buffer.from(text);assert.ok(privacy.sanitize('src/panel.html',code,source).equals(code));
  assert.equal(privacy.sanitizeStage(stage,source).changed,0);
});

test('final ZIP checks MDX whitelist and screenshot integrity outside and inside the application',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-guide-zip-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const folder=path.join(base,'delivery'),docs=path.join(folder,'使用文档/guide');fs.mkdirSync(docs,{recursive:true});
  fs.writeFileSync(path.join(docs,'index.mdx'),'# Public MDX guide');
  let index=0;
  async function archive(){const zip=path.join(base,`guide-${index++}.zip`);assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),folder,zip]).status,0);return zip;}
  assert.equal((await verifyZip(await archive())).ok,true);
  fs.writeFileSync(path.join(docs,'unreviewed.mdx'),'# Do not ship');await assert.rejects(verifyZip(await archive()),/Non-public document/);fs.unlinkSync(path.join(docs,'unreviewed.mdx'));
  const [file]=privacy.PUBLIC_DOC_ASSETS.keys();const target=path.join(folder,'使用文档',file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'changed screenshot');
  await assert.rejects(verifyZip(await archive()),/public-doc-asset-integrity/);fs.unlinkSync(target);
  const app=path.join(base,'app');fs.mkdirSync(path.dirname(path.join(app,'docs',file)),{recursive:true});fs.writeFileSync(path.join(app,'docs',file),'changed screenshot');
  await require('@electron/asar').createPackage(app,path.join(folder,'app.asar'));
  await assert.rejects(verifyZip(await archive()),/public-doc-asset-integrity/);
});

test('delivery policy excludes persisted user data, backups and internal documents at any depth',()=>{
  for(const file of [
    'src/state.json','assets/credential.bin','assets/companion-qq.bin','assets/companion.json',
    'assets/shared-settings.json','assets/model-logs.json','assets/touch-library.json',
    'assets/pack.json','assets/expression-labels.json','assets/workshop/appearance-edits.json',
    'assets/workshop/images/user-abcdef.png','assets/journal/2026-11-02.jsonl',
    'assets/workshop/projects/00000000-0000-0000-0000-000000000000.json',
    'assets/packs/abcdef/frame-1.png','assets/character-library/registry.json','assets/characters/example/state.json','src/napcat-admin.json',
    'assets/restore-pending.json','assets/restore-backups/file.json','assets/.env.local',
    'assets/napcat-runtime/v4.18.41/node.exe','assets/napcat-runtime/v4.18.41/napcat/config/webui.json',
    'assets/napcat-runtime/.install-4.18.41-abc/napcat/config/onebot.json',
    'assets/napcat-runtime.bak/login.json','assets/napcat-runtime.tmp/node.exe',
    'src/state.json.bak','assets/state.json.damaged-123','assets/backup.zip',
    'docs/history/handoff.md','docs/imported-bunji-full-20261102.md','docs/new-internal-notes.md',
  ]) assert.equal(privacy.included(file),false,file);
  for(const file of ['assets/2026-11-10.jsonl.cleaning','src/2026-11-10.jsonl.damaged-123','assets/legacy.jsonl.bak','assets/journal/2026-11-10.jsonl'])assert.equal(privacy.included(file),false,file);
  for(const file of ['assets/restore-backups.bak/run/original.txt','src/restore-pending.json.lock','assets/completed-restore.json','assets/completed-restore.json.bak','assets/label.json.restore-tmp','assets/label.json.restore-tmp.bak'])assert.equal(privacy.included(file),false,file);
  for(const file of ['src/journal.cjs','src/model-log.cjs','assets/character-pack.json','assets/archive/docs/canon.md','docs/首次使用与分发.md'])assert.equal(privacy.included(file),true,file);
  assert.equal(privacy.included('assets/character-pack.json',{engineOnly:true}),false);
  assert.equal(privacy.included('assets/ui/app.png',{engineOnly:true}),true);
});

test('worldbook saves, temporary copies, exports and restored variants never enter deliveries',()=>{
  for(const file of ['assets/worldbook.json','src/worldbook.json.tmp','src/worldbook.json.tmp-example','src/worldbook.json.lock','assets/worldbook.json.restore-tmp','assets/worldbook.json.damaged-123','assets/worldbook-export.json','assets/worldbook.backup.json','assets/characters/example/worldbook.json','assets/restore-backups/example/worldbook.json','assets/role.bunji-backup','assets/role.bunji-backup.part']){
    assert.equal(privacy.included(file),false,file);assert.ok(privacy.findings(file,Buffer.from('{}')).includes('private-file'),file);
  }
  for(const file of ['src/worldbook.cjs','src/worldbook-panel.js','src/worldbook-controller.cjs','src/worldbook.css'])assert.equal(privacy.included(file),true,file);
  const data=require('../dist/runtime/worldbook.cjs').empty('private.character');
  assert.ok(privacy.findings('assets/renamed-export.json',Buffer.from(JSON.stringify(data))).includes('private-worldbook'));
  assert.ok(privacy.findings('assets/renamed-export.txt',Buffer.from(JSON.stringify(data))).includes('private-worldbook'));
  assert.throws(()=>privacy.assertClean('assets/renamed-export.json',Buffer.from(JSON.stringify(data))),error=>error.message.includes('private-worldbook')&&!error.message.includes('private.character'));
});

test('collection worldbook MVP storage, exports and nested renamed archives remain private',()=>{
  for(const file of ['assets/series-worldbook-workspace.json','assets/series-worldbook-workspace.json.lock','assets/series-worldbook-workspace.json.unique.tmp','assets/series-worldbook-export.json.backup','assets/series-worldbook-export.copy.txt','output/series-worldbook-mvp-20261114/workspace/series-worldbook-workspace.json'])assert.equal(privacy.included(file),false,file);
  for(const format of ['pet-series-worldbook-workspace','pet-series-worldbook-export'])for(const name of ['assets/renamed.json','assets/renamed.txt']){
    const bytes=Buffer.from(JSON.stringify({archive:{format,version:1}}));assert.ok(privacy.findings(name,bytes).includes('private-series-worldbook'));
  }
  assert.equal(privacy.included('prototypes/series-worldbook-mvp-20261114/main.cjs'),false);
  const backup=require('../dist/runtime/data-backup.cjs');
  for(const file of ['series-worldbook-workspace.json','series-worldbook-export.json','worldbook-shared/series-worldbook-workspace.json'])assert.equal(backup.group(file),null,'a character backup must not absorb collection data');
});

test('final ZIP and ASAR scans reject worldbook exports even after renaming',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-worldbook-zip-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const delivery=path.join(base,'delivery'),app=path.join(base,'app'),bytes=Buffer.from(JSON.stringify(require('../dist/runtime/worldbook.cjs').empty('private.character')));
  fs.mkdirSync(delivery,{recursive:true});let index=0;
  async function archive(){const file=path.join(base,'worldbook-'+index+++'.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),delivery,file]).status,0);return file;}
  const outer=path.join(delivery,'renamed.txt');fs.writeFileSync(outer,bytes);await assert.rejects(verifyZip(await archive()),/private-worldbook/);fs.unlinkSync(outer);
  const loose=path.join(delivery,'resources/app/assets/renamed.txt');fs.mkdirSync(path.dirname(loose),{recursive:true});fs.writeFileSync(loose,bytes);await assert.rejects(verifyZip(await archive()),/private-worldbook/);fs.unlinkSync(loose);
  fs.mkdirSync(path.join(app,'assets'),{recursive:true});fs.writeFileSync(path.join(app,'assets/renamed.txt'),bytes);await require('@electron/asar').createPackage(app,path.join(delivery,'app.asar'));await assert.rejects(verifyZip(await archive()),/private-worldbook/);
});

test('only the exact pristine NapCat archive is public, never runtime or repacked ZIP variants',async t=>{
  const bundle=require('../dist/runtime/napcat-bundle.cjs'),bytes=fs.readFileSync(path.resolve(__dirname,'..',bundle.ARCHIVE));
  assert.equal(privacy.included(bundle.ARCHIVE),true);assert.equal(privacy.included(bundle.ARCHIVE,{engineOnly:true}),false);
  assert.deepEqual(privacy.findings(bundle.ARCHIVE,bytes),[]);
  assert.deepEqual(privacy.findings('delivery/ExampleCharacterPet-win32-x64/resources/app/'+bundle.ARCHIVE,bytes),[]);
  for(const file of [bundle.ARCHIVE+'.tmp',bundle.ARCHIVE+'.bak',bundle.ARCHIVE+'.part',bundle.ARCHIVE+'.curlpartial',bundle.ARCHIVE.replace('installers/','workshop/'),'assets/installers/another.zip','assets/installers/extra.json','assets/napcat-runtime/'+path.basename(bundle.ARCHIVE)])assert.equal(privacy.included(file),false,file);
  const changed=Buffer.from(bytes);changed[changed.length-1]^=1;assert.ok(privacy.findings(bundle.ARCHIVE,changed).includes('napcat-bundle-integrity'));
  assert.equal((await bundle.auditBundle(bytes)).entries,833);
  assert.doesNotThrow(()=>bundle.assertLicense(fs.readFileSync(path.resolve(__dirname,'..',bundle.LICENSE))));
  assert.ok(privacy.findings(bundle.LICENSE,Buffer.from('changed license')).includes('napcat-license-integrity'));
  assert.throws(()=>bundle.assertLicensePresent(new Set([bundle.ARCHIVE])),/license is missing/);
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-bundle-privacy-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const folder=path.join(root,'delivery'),target=path.join(folder,'ExampleCharacterPet-win32-x64/resources/app',bundle.ARCHIVE);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'repacked used installation');
  const zip=path.join(root,'bad.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),folder,zip]).status,0);
  await assert.rejects(verifyZip(zip),/napcat-bundle-integrity/);
  const app=path.join(root,'app'),asset=path.join(app,bundle.ARCHIVE);fs.mkdirSync(path.dirname(asset),{recursive:true});fs.writeFileSync(asset,'repacked installation');
  fs.unlinkSync(target);await require('@electron/asar').createPackage(app,path.join(folder,'app.asar'));
  const asarZip=path.join(root,'bad-asar.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),folder,asarZip]).status,0);
  await assert.rejects(verifyZip(asarZip),/napcat-bundle-integrity/);
});

test('documentation staging is idempotent and leaves source data intact',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-privacy-test-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const source=path.join(base,'source'),stage=path.join(base,'stage');
  fs.mkdirSync(path.join(source,'docs'),{recursive:true});
  const file='docs/QQ陪伴与NapCat使用说明.md';
  const original=Buffer.from('C:\\Users\\private-person\\Downloads\\NapCat\n'+source);
  fs.writeFileSync(path.join(source,file),original);fs.cpSync(source,stage,{recursive:true});
  fs.writeFileSync(path.join(stage,'docs','internal.md'),'private notes');
  const first=privacy.sanitizeStage(stage,source);
  assert.equal(first.changed,1);assert.equal(fs.existsSync(path.join(stage,'docs','internal.md')),false);
  assert.ok(fs.readFileSync(path.join(source,file)).equals(original));
  assert.match(fs.readFileSync(path.join(stage,file),'utf8'),/%USERPROFILE%.*\n<PROJECT_DIR>/);
  assert.equal(privacy.sanitizeStage(stage,source).changed,0);
  assert.throws(()=>privacy.sanitizeStage(source,source),/Refusing/);
});

test('only reviewed builtin artwork survives staging and ZIP scanning unchanged',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-builtin-assets-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const source=path.resolve(__dirname,'..'),stage=path.join(base,'ExampleCharacterPet-win32-x64','resources','app');fs.mkdirSync(stage,{recursive:true});
  for(const [file] of privacy.BUILTIN_ROLE_ASSETS){
    const bytes=fs.readFileSync(path.join(source,file));
    assert.equal(privacy.included(file),true);assert.equal(privacy.included(file,{engineOnly:true}),false);
    assert.deepEqual(privacy.findings('delivery/ExampleCharacterPet-win32-x64/resources/app/'+file,bytes),[]);
    assert.ok(privacy.findings(file,Buffer.from('changed artwork')).includes('builtin-asset-integrity'));
    for(const variant of ['workshop/images/'+path.basename(file),'assets/workshop/images/'+path.basename(file),'assets/characters/example/'+file,'assets/workshop/projects/'+path.basename(file),file+'.bak',file+'.tmp'])assert.equal(privacy.included(variant),false,variant);
    fs.mkdirSync(path.dirname(path.join(stage,file)),{recursive:true});fs.writeFileSync(path.join(stage,file),bytes);
  }
  const privateFile='assets/workshop/user-abcdef.png';fs.writeFileSync(path.join(stage,privateFile),'private');
  privacy.sanitizeStage(stage,source);assert.equal(fs.existsSync(path.join(stage,privateFile)),false);
  for(const [file] of privacy.BUILTIN_ROLE_ASSETS)assert.ok(fs.readFileSync(path.join(stage,file)).equals(fs.readFileSync(path.join(source,file))));
  const zip=path.join(base,'test.zip');const result=spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),path.join(base,'ExampleCharacterPet-win32-x64'),zip],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);assert.equal((await verifyZip(zip)).files,2);
});

test('final ZIP rejects a character manifest whose declared resources are missing',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-missing-resource-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const folder=path.join(base,'delivery'),assets=path.join(folder,'ExampleCharacterPet-win32-x64/resources/app/assets');fs.mkdirSync(assets,{recursive:true});
  fs.copyFileSync(path.resolve(__dirname,'../assets/character-pack.json'),path.join(assets,'character-pack.json'));
  const zip=path.join(base,'missing.zip'),result=spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),folder,zip],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);await assert.rejects(verifyZip(zip),/Missing packaged character resource/);
});

test('scanner blocks credential formats, arbitrary literal secrets, QQ identities and personal paths without echoing values',()=>{
  for(const [file,value,rule] of [
    ['src/config.cjs',"const apiKey='private-arbitrary-value';",'credential-literal'],
    ['assets/config.json','{"apiKey":"private-arbitrary-value"}','credential-field'],
    ['assets/config.json','{"qq":{"player":"12345678"}}','qq-binding'],
    ['src/config.cjs',"const p='C:\\\\Users\\\\private-person';",'personal-path'],
    ['docs/test.md','https://api.example/v1?token=private-arbitrary-value','url-credential'],
    ['docs/test.md','-----BEGIN PRIVATE KEY-----','private-key'],
    ['docs/test.md','sk-'+ 'x'.repeat(30),'credential-format'],
  ]){
    assert.ok(privacy.findings(file,Buffer.from(value)).includes(rule),rule);
    assert.throws(()=>privacy.assertClean(file,Buffer.from(value)),error=>!error.message.includes('private-arbitrary-value'));
  }
  assert.deepEqual(privacy.findings('src/code.cjs',Buffer.from("const token=getToken(); const authorization='Bearer '+token;")),[]);
});

test('activation selections and journals remain private, while exact source modules ship',()=>{
  const S=require('../dist/runtime/platform/update-selection.cjs'),value=S.createSelection({installId:'11111111-1111-4111-8111-111111111111',buildId:'a'.repeat(64)});
  for(const file of ['src/platform/update-selection.cjs','delivery/resources/app/src/platform/update-selection.cjs'])assert.equal(privacy.isPrivate(file),false,file);
  for(const file of ['update-state/bootstrap.json','update-state/selection.json.tmp-a','update-state/builds/a.json','update-transactions/123/009-WRITE_GRANTED.json','update-selection.json.bak','update-state/private/resources/app/src/platform/update-selection.cjs'])assert.equal(privacy.isPrivate(file),true,file);
  for(const file of ['assets/renamed.txt','assets/renamed.json'])assert.ok(privacy.findings(file,Buffer.from(JSON.stringify(value))).includes('private-update-state'));
  assert.equal(require('../dist/runtime/data-backup.cjs').group('update-state/selection.json'),null);
});

test('final ZIP scanner catches outer docs, runtime data and ASAR secrets',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-zip-test-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const folder=path.join(base,'delivery');fs.mkdirSync(folder);
  let index=0;
  async function zip(){
    const target=path.join(base,`test-${index++}.zip`);
    const result=spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),folder,target],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);return target;
  }
  fs.writeFileSync(path.join(folder,'使用说明.md'),'public documentation');
  const cleanZip=await zip();
  assert.equal((await verifyZip(cleanZip)).files,1);
  const published=path.join(base,'发布','完整便携版.zip');
  const publish=spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),'--publish',cleanZip,published],{encoding:'utf8'});
  assert.equal(publish.status,0,publish.stderr);
  const expectedHash=require('node:crypto').createHash('sha256').update(fs.readFileSync(published)).digest('hex');
  assert.equal(fs.readFileSync(published+'.sha256','utf8').trimEnd(),expectedHash+'  完整便携版.zip');
  fs.writeFileSync(path.join(folder,'使用说明.md'),'C:\\Users\\private-person\\Downloads');
  await assert.rejects(verifyZip(await zip()),/personal-path/);
  fs.writeFileSync(path.join(folder,'使用说明.md'),'public documentation');
  fs.writeFileSync(path.join(folder,'state.json'),'{}');
  await assert.rejects(verifyZip(await zip()),/private-file/);fs.unlinkSync(path.join(folder,'state.json'));
  fs.mkdirSync(path.join(folder,'使用文档'));
  fs.writeFileSync(path.join(folder,'使用文档','internal-notes.md'),'internal notes with no personal path');
  await assert.rejects(verifyZip(await zip()),/Non-public document/);
  fs.rmSync(path.join(folder,'使用文档'),{recursive:true});
  const app=path.join(base,'app');fs.mkdirSync(path.join(app,'assets'),{recursive:true});fs.writeFileSync(path.join(app,'assets','secret.json'),'{"apiKey":"private-arbitrary-value"}');
  await require('@electron/asar').createPackage(app,path.join(folder,'app.asar'));
  await assert.rejects(verifyZip(await zip()),/credential-field/);
});

test('DLC scripts, progress, variants and renamed content never enter deliveries',()=>{
  for(const file of ['assets/story-dlc.json','src/story-dlc.json.tmp','assets/story-dlc.json.bak','assets/story-dlc.backup.json','assets/story-dlc.json.restore-tmp','assets/story-dlc.json.damaged-123'])assert.equal(privacy.included(file),false,file);
  for(const value of [{format:'bunji-story-dlc',version:1},{format:'bunji-story-library',version:1}])for(const file of ['assets/renamed.json','assets/renamed.txt'])assert.ok(privacy.findings(file,Buffer.from(JSON.stringify(value))).includes('private-story-dlc'));
  for(const file of ['src/story-dlc.cjs','src/story-runtime.cjs','src/story-panel.js'])assert.equal(privacy.included(file),false);
  assert.equal(privacy.PUBLIC_DOCS.has('DLC剧情制作说明.md'),false);
});
test('final ZIP and ASAR detect renamed DLC scripts and progress libraries',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-story-zip-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));const delivery=path.join(base,'delivery'),app=path.join(base,'app');fs.mkdirSync(delivery);let index=0;
  async function archive(){const file=path.join(base,'story-'+index+++'.zip');assert.equal(spawnSync('python',[path.resolve(__dirname,'../tools/package-zip.py'),delivery,file]).status,0);return file;}
  const outer=path.join(delivery,'renamed.txt');fs.writeFileSync(outer,JSON.stringify({format:'bunji-story-dlc',version:1}));await assert.rejects(verifyZip(await archive()),/private-story-dlc/);fs.unlinkSync(outer);
  fs.mkdirSync(path.join(app,'assets'),{recursive:true});fs.writeFileSync(path.join(app,'assets/renamed.txt'),JSON.stringify({format:'bunji-story-library',version:1}));await require('@electron/asar').createPackage(app,path.join(delivery,'app.asar'));await assert.rejects(verifyZip(await archive()),/private-story-dlc/);
});

test('proactive preferences and task exports stay private including renamed and backup variants',()=>{
  const Config=require('../dist/runtime/proactive-config.cjs');
  for(const value of [Config.defaults(),{proactiveConfig:Config.defaults()},{proactive:{unanswered:1,lastDelivery:123,task:{id:'synthetic',status:'queued',text:'synthetic private message'}}}]){
    const found=privacy.findings('assets/renamed-task.txt',Buffer.from(JSON.stringify(value)));assert.ok(found.some(x=>x.startsWith('private-proactive-')));
  }
  for(const name of ['companion.json.lock','companion.json.tmp-123','companion.json.bak','profile-settings.json.tmp-123'])assert.equal(privacy.included('assets/'+name),false);
  assert.equal(privacy.included('src/proactive-config.cjs'),true);assert.equal(privacy.included('src/plugins/proactive-runtime.cjs'),true);
});

 test('appearance progress and receipts never belong in a delivery or a character backup',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const name of ['appearance-runtime.json','appearance-results.json.bak','assets/appearance-runtime.tmp/state.json','appearance-results.backup/index.json']){assert.equal(privacy.isPrivate(name),true);assert.equal(backup.group(name),null);}
 assert.equal(privacy.isPrivate('src/appearance-transition.cjs'),false);
 });

 test('detached series identity binding exports remain private after renaming',()=>{const value={version:1,bindings:[{relationId:'peer',targetCharacterId:'qa.peer'}]};assert.ok(privacy.findings('assets/renamed.txt',Buffer.from(JSON.stringify(value))).includes('private-multi-role-state'));});
test('relation annotations are private under renamed exports and stay outside role backups',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs');
 for(const value of [{format:'pet-graph-relation-overrides',version:1,entries:[]},{graphRelations:{version:1,entries:[]}}])assert.ok(privacy.findings('assets/renamed-relationships.txt',Buffer.from(JSON.stringify(value))).includes('private-graph-relations'));
 for(const file of ['platform-settings.json','platform-settings.json.bak','platform-settings.json.tmp-qa']){assert.equal(privacy.isPrivate(file),true);assert.equal(backup.group(file),null);}
 assert.equal(privacy.included('src/platform/graph-relation-overrides.cjs'),true);
});

test('curated public network is distinct from private user relations after identity normalization',()=>{
 const network=require('../assets/series-canon-network-review.json');assert.ok(!privacy.findings('assets/series-canon-network-review.json',Buffer.from(JSON.stringify(network))).includes('private-graph-relations'));
 const R=require('../dist/runtime/platform/graph-relation-overrides.cjs'),I=require('../dist/runtime/platform/series-identities.cjs'),ids=['entity:example-work:example-work.bunji','entity:example-work:example-work.speaker-31e267066ca9'].sort(),entry={groupId:'example-work',a:ids[0],b:ids[1],anchors:ids.map(n=>I.hash(['entity','example-work',n.slice('entity:example-work:'.length)])),label:'私人笔记',attitudes:['私有方向',''],notes:'私有关系内容',spoiler:true,updatedAt:1};
 const stored=R.validate({format:R.FORMAT,version:1,entries:[entry]});assert.ok([stored.entries[0].a,stored.entries[0].b].includes('entity:example-work:example-work.mother'));assert.ok(privacy.findings('assets/renamed-private-network.json',Buffer.from(JSON.stringify(stored))).includes('private-graph-relations'));
});
test('toolbar layout files and renamed JSON stay private; only reviewed badge bytes are admitted',()=>{
 const privacy=require('../tools/package-privacy.cts'),backup=require('../dist/runtime/data-backup.cjs'),fs=require('node:fs'),path=require('node:path');
 for(const file of ['toolbar-layout.json','toolbar-layout.json.tmp-123','toolbar-layout.json.bak','characters/example/toolbar-layout.json','toolbar-layout.lock'])assert.equal(privacy.isPrivate(file),true,file);
 assert.equal(privacy.isPrivate('src/toolbar-layout.cjs'),false);assert.equal(privacy.included('src/toolbar-layout.cjs'),true);
 assert.equal(backup.group('toolbar-layout.json'),'state');assert.equal(backup.group('toolbar-layout.json.tmp-123'),null);
 const value={format:'pet-toolbar-layouts',version:1,characterId:'example-work.bunji',layouts:{inside:{side:'left',offsetX:-120,offsetY:2}}};assert.ok(privacy.findings('assets/renamed-layout.json',Buffer.from(JSON.stringify(value))).includes('private-toolbar-layout'));
 delete value.format;assert.ok(privacy.findings('assets/renamed-layout.json',Buffer.from(JSON.stringify(value))).includes('private-toolbar-layout'));
 for(const name of ['bunji','tojiro','kumade']){const file='assets/ui/badges/'+name+'.png',bytes=fs.readFileSync(path.join(__dirname,'..',file));assert.equal(privacy.included(file),true);assert.deepEqual(privacy.findings(file,bytes),[]);assert.ok(privacy.findings(file,Buffer.from('changed')).includes('toolbar-badge-integrity'));}
 assert.ok(privacy.findings('assets/ui/badges/unreviewed.png',Buffer.from('new')).includes('toolbar-badge-integrity'));
});

test('production collection worldbook files and renamed nested exports never enter packages or role backups',()=>{
 for(const file of ['assets/collection-worldbook.json','assets/collection-worldbook.json.lock','assets/collection-worldbook.json.uuid.tmp','assets/collection-worldbook.json.before-save.hash.bak','assets/collection-worldbook-export.copy.txt'])assert.equal(privacy.included(file),false,file);
 for(const file of ['src/collection-worldbook.cjs','src/collection-worldbook-model.cjs','src/collection-worldbook-panel.js','assets/series-canon/example-work/reviewed-shared-lore.json'])assert.equal(privacy.included(file),true,file);
 for(const format of ['pet-collection-worldbook','pet-collection-worldbook-backup'])for(const ext of ['json','txt'])assert.ok(privacy.findings('assets/renamed.'+ext,Buffer.from(JSON.stringify({nested:{format}}))).includes('private-series-worldbook'));
 const backup=require('../dist/runtime/data-backup.cjs');for(const file of ['collection-worldbook.json','collection-worldbook.json.before-save.hash.bak','worldbook-shared/collection-worldbook.json'])assert.equal(backup.group(file),null);
});
