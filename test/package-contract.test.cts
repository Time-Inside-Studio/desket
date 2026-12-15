// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {verifyExpressions}=require('../tools/verify_package.cts');
const path=require('node:path');
test('platform packaging requires compiled shadcn UI, licensed fonts and matching digests',()=>{
 const {verifyPlatformUI}=require('../tools/verify_package.cts'),root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file)),exists=file=>fs.existsSync(path.join(root,file));assert.doesNotThrow(()=>verifyPlatformUI(read,exists));
 for(const file of ['dist/renderer/platform/platform-ui.js','dist/renderer/platform/platform-ui-NOTICES.txt','assets/ui/fonts/geist-400.woff2'])assert.throws(()=>verifyPlatformUI(read,f=>f!==file&&exists(f)),/Missing platform UI artifact/);
 assert.throws(()=>verifyPlatformUI(f=>f==='dist/renderer/platform/platform-ui.js'?Buffer.from('changed'):read(f),exists),/Changed platform UI bundle/);
});
test('application delivery separates role and collection assets from host resources',()=>{
 const privacy=require('../tools/package-privacy.cts'),source=require('../tools/source-package-policy.cts'),options={currentRuntime:true,roleFree:true};
 for(const file of ['assets/character-pack.json','assets/ui/badges/role.png','assets/ui/collections/set/background.png','src/scenario-art/scene.jpg','dist/runtime/collection-scene-data.js']){
  assert.equal(privacy.included(file,options),false,file);
  assert.equal(source.included(file),false,file);
 }
 for(const file of ['assets/ui/fonts/geist-400.woff2','assets/release.json','dist/renderer/windows/main/platform.html'])assert.equal(privacy.included(file,options),true,file);
 assert.equal(privacy.included('assets/Desket/opaque.dat',options),false);
 assert.equal(privacy.included('assets/ExampleCharacterPetPlatformV1Dev/opaque.dat',options),false);
 assert.equal(privacy.included('assets/role-migration-work/opaque.dat',options),false);
 assert.equal(source.included('tools/migrate-dev-role-data.cts'),false);
});
const {verifyCharacterResources}=require('../tools/verify-character-resources.cts');
test('localized renderer bundles pass credential assignment scanning',()=>{
 const privacy=require('../tools/package-privacy.cts'),root=path.resolve(__dirname,'..');
 for(const file of ['dist/renderer/platform/platform-ui.js','dist/renderer/platform/panel.js','dist/renderer/relationship-graph/relationship-graph.js','dist/renderer/scene-ui/scene.js','dist/renderer/scene-ui/scenario-stage.js']){
  const findings=privacy.findings(file,fs.readFileSync(path.join(root,file)));
  assert.ok(!findings.includes('credential-literal'),file);
 }
});
test('native translations and i18next are included in the runtime distribution',()=>{
 const privacy=require('../tools/package-privacy.cts'),manifest=require('../tools/runtime-sources.json');
 assert.ok(require('../package.json').dependencies.i18next);
 assert.equal(privacy.included('node_modules/i18next/dist/cjs/i18next.js',{currentRuntime:true,roleFree:true}),true);
 for(const language of ['zh-CN','zh-HK','zh-TW','en']){
  const file=`dist/runtime/platform/locales/native-${language}.cjs`;
  assert.ok(manifest[file]);assert.equal(privacy.included(file,{currentRuntime:true,roleFree:true}),true);
 }
});
test('early offline verification and staging implementation modules must survive privacy packaging',()=>{
 const privacy=require('../tools/package-privacy.cts');
 for(const module of ['update-contract','update-trust','update-files','update-verifier','update-staging','update-tool'])assert.equal(privacy.included('src/platform/'+module+'.cjs'),true,module);
 const code=fs.readFileSync(path.resolve(__dirname,'../dist/runtime/platform/update-staging.cjs'));
 for(const directory of ['src','dist/runtime']){
  assert.equal(privacy.included(directory+'/platform/update-staging.cjs'),true);
  assert.ok(!privacy.findings('Application-win32-x64/resources/app/'+directory+'/platform/update-staging.cjs',code).includes('private-file'));
  assert.ok(privacy.findings('update-staging/task/resources/app/'+directory+'/platform/update-staging.cjs',Buffer.from('{}')).includes('private-file'));
 }
 assert.equal(privacy.included('assets/update-staging.cjs'),false);
});
test('packaged expression module must export constructible Player and Effects',()=>{
 assert.doesNotThrow(()=>verifyExpressions(fs.readFileSync(require.resolve('../dist/runtime/expression.js'),'utf8')));
 assert.throws(()=>verifyExpressions('module.exports={Player:class {}}'),/Effects/);
 assert.throws(()=>verifyExpressions('module.exports={Player:class {},Effects:()=>{}}'),/constructor/);
});

test('packaged character media references must survive privacy filtering',()=>{
 const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file));
 const exists=file=>fs.existsSync(path.join(root,file));
 assert.doesNotThrow(()=>verifyCharacterResources(read,exists));
 for(const [file] of require('../tools/package-privacy.cts').BUILTIN_ROLE_ASSETS){
  assert.throws(()=>verifyCharacterResources(read,candidate=>candidate!==file&&exists(candidate)),/Missing packaged character resource: assets\/workshop\/user-/);
 }
});

test('missing builtin resources open the neutral platform instead of exiting with a ExampleCharacter error',()=>{
 const vm=require('node:vm');let opened;
 const box={module:{exports:{}},require:name=>name==='desket-host'?{}:name==='./platform-shell.cjs'?options=>{opened=options;return 'platform';}:name==='./renderer-page.cjs'?require('../dist/runtime/renderer-page.cjs'):require(name)};
 vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../dist/runtime/empty-library.cjs'),'utf8'),box);
 const library={builtin:null};assert.equal(box.module.exports({app:{},characterLibrary:library,smoke:false}),'platform');
 assert.equal(opened.characterLibrary,library);assert.equal(opened.smoke,false);
});

test('both renderer groups ship their registered windows and verify their bytes',()=>{
 const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file)),exists=file=>fs.existsSync(path.join(root,file));
 const {verifyRendererWindows}=require('../tools/verify_package.cts'),{rendererPage}=require('../dist/runtime/renderer-page.cjs');
 const manifests=require('../src/desktop/renderer-pages.json'); const {registeredFiles}=require('../tools/renderer-windows.cts');
 const distribution=exists('dist/renderer/windows/main/empty-library.html')?'development':'desktop host-release';
 const verify=(load,has)=>verifyRendererWindows(load,has,distribution);

 const pages=require('../tools/renderer-window-pages.cts');
 for(const page of ['toolbar.html','pet-menu.html']){
  assert.equal(registeredFiles('main',distribution).includes(page),false,page);
  assert.equal(exists('dist/renderer/windows/main/'+page),false,page);
 }
 for(const group of Object.keys(manifests))for(const file of registeredFiles(group,distribution).filter(file=>file.endsWith('.html'))){

  const windowFile=path.join(root,'dist/renderer/windows',group,file);
  assert.equal(rendererPage(file),windowFile);
  const generated=fs.readFileSync(windowFile,'utf8');
  const policy=generated.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
  assert.equal(policy,pages[group][file].policy,file);
  assert.ok(generated.includes(`<div id="${pages[group][file].mount ?? 'window-view'}">${pages[group][file].initialMarkup ?? ''}</div>`),file);
  if(group==='main'&&file==='platform.html')assert.ok(generated.includes('class="console-static"'),file);

  const usesSharedTheme = group === 'main' || ['bath.html','scene.html','scenario-stage/index.html'].includes(file);
  assert.equal(/\/platform\/(?:window|platform)-ui\.css"/.test(generated),usesSharedTheme,file);
  assert.equal(/\/.*game-ui\.css"/.test(generated),false,file);
  for(const [,url] of generated.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)){
   assert.ok(fs.existsSync(path.resolve(path.dirname(windowFile),url)),`${file}: ${url}`);
  }
 }
 assert.throws(()=>rendererPage('../pet.html'),/Unknown renderer page/);
 assert.throws(()=>rendererPage('relationship-graph.html'),/Unknown renderer page/);
 assert.equal(require('../tools/package-privacy.cts').included('dist/host/relationship-graph-preload.cjs'),false);
 assert.equal(require('../tools/package-privacy.cts').included('dist/renderer/platform/relationship-graph.js'),false);
 assert.doesNotThrow(()=>verify(read,exists));

 const worker='dist/renderer/windows/main/graph-layout-worker.js';
 assert.throws(()=>verify(read,file=>file!==worker&&exists(file)),/Missing renderer asset/);

 const player='dist/renderer/windows/workshop/scene.html';
 assert.throws(()=>verify(file=>file===player?Buffer.from('changed'):read(file),exists),/Changed renderer asset/);

 assert.equal(require('../tools/package-privacy.cts').included('dist/renderer/scene-ui/timeline-player.js'),false);
 const workshopStyle='dist/renderer/scene-ui/workshop-ui.css';
 assert.ok(require('../tools/package-privacy.cts').included(workshopStyle));
 assert.throws(()=>verify(file=>file===workshopStyle?Buffer.from('changed'):read(file),exists),/Changed scene UI artifact/);
});
