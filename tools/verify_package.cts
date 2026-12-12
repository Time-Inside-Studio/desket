// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const rendererFiles=require('../src/desktop/renderer-pages.json');
const {registeredFiles}=require('./renderer-windows.cts');
function verifyExpressions(code){
  const vm=require('node:vm'),box={module:{exports:{}}};vm.runInNewContext(code,box);
  for(const name of ['Player','Effects']){assert.equal(typeof box.module.exports[name],'function','Missing expression constructor: '+name);new box.module.exports[name]();}
}
function verifyPlatformUI(read,exists){
  const prefix='dist/renderer/platform/';
  for(const file of [prefix+'platform-ui.js',prefix+'platform-ui.js.LICENSE.txt',prefix+'platform-ui.css',prefix+'platform-ui-NOTICES.txt',prefix+'platform-ui-manifest.json','src/renderer/main/platform/components/shadcn-LICENSE.txt','assets/ui/fonts/Geist-LICENSE.txt','assets/ui/fonts/geist-400.woff2','assets/ui/fonts/geist-500.woff2','assets/ui/fonts/geist-600.woff2','dist/runtime/platform/ui-theme.cjs'])assert.ok(exists(file),'Missing platform UI artifact: '+file);
  const manifest=JSON.parse(read(prefix+'platform-ui-manifest.json'));
  for(const [file,key]of [['platform-ui.js','sha256'],['platform-ui.css','cssSha256']])assert.equal(require('node:crypto').createHash('sha256').update(read(prefix+file)).digest('hex'),manifest[key],'Changed platform UI bundle: '+file);
  for(const file of ['platform-ui.js','platform-ui.css','platform-ui.js.LICENSE.txt','platform-ui-NOTICES.txt','window-ui.css','file-search.js','mini.js','toolbar.js','pet-menu.js','long-chat.js','panel.js','speech.js'])assert.equal(require('node:crypto').createHash('sha256').update(read(prefix+file)).digest('hex'),manifest.files?.[file],'Changed platform UI bundle: '+file);
  assert.ok(manifest.packages.some(p=>p.name==='react')&&manifest.packages.some(p=>p.name==='@radix-ui/react-dialog'),'Missing actual React/shadcn dependencies');
  const html=read('dist/renderer/windows/main/platform.html').toString();assert.ok(html.includes('../../platform/platform-ui.js')&&html.includes('../../platform/platform-ui.css')&&!html.includes('src="platform.js"'),'Invalid platform UI entry');
}
function verifyRelationshipGraph(read,exists){
  const prefix='dist/renderer/relationship-graph/';
  for(const file of ['relationship-graph.js','relationship-graph.js.LICENSE.txt','relationship-graph-NOTICES.txt','relationship-graph-manifest.json'])assert.ok(exists(prefix+file),'Missing relationship graph artifact: '+file);
  const manifest=JSON.parse(read(prefix+'relationship-graph-manifest.json'));
  for(const file of ['relationship-graph.js','relationship-graph.js.LICENSE.txt','relationship-graph-NOTICES.txt'])assert.match(manifest.files?.[file]||'',/^[a-f0-9]{64}$/,'Missing graph distribution hash: '+file);
  for(const [file,hash]of Object.entries(manifest.files)){assert.match(file,/^(?:relationship-graph(?:\.js(?:\.LICENSE\.txt)?|-NOTICES\.txt)|async\/[\w.-]+\.js(?:\.LICENSE\.txt)?)$/);assert.ok(exists(prefix+file),'Missing graph bundle: '+file);assert.equal(require('node:crypto').createHash('sha256').update(read(prefix+file)).digest('hex'),hash,'Changed graph bundle: '+file);}
  assert.equal(manifest.packages.filter(p=>p.name==='three').length,1,'Graph must have one Three.js version');
}

function verifyRendererWindows(read, exists, distribution = 'development') {
  const sceneRoot = 'dist/renderer/scene-ui/';
  assert.ok(exists(sceneRoot + 'manifest.json'), 'Missing scene UI manifest');
  const scene = JSON.parse(read(sceneRoot + 'manifest.json'));
  assert.equal(scene.formatVersion, 1);
  for (const file of ['bath.js','scene.js','scenario-stage.js','workshop-ui.css','NOTICES.txt']) {
    assert.ok(exists(sceneRoot + file), 'Missing scene UI artifact: ' + file);
    assert.equal(require('node:crypto').createHash('sha256').update(read(sceneRoot + file)).digest('hex'), scene.files[file], 'Changed scene UI artifact: ' + file);
  }
  for (const group of Object.keys(rendererFiles)) {
    const files = registeredFiles(group,distribution);
    const root = 'dist/renderer/windows/' + group + '/';
    for (const omitted of rendererFiles[group].filter(file => !files.includes(file))) {
      assert.ok(!exists(root + omitted), 'Unexpected renderer asset: ' + root + omitted);
    }
    assert.ok(exists(root + 'manifest.json'), 'Missing renderer manifest: ' + group);
    const manifest = JSON.parse(read(root + 'manifest.json'));
    assert.equal(manifest.formatVersion, 1);
    assert.deepEqual(manifest.pages, files.filter(file => file.endsWith('.html')));
    assert.deepEqual(Object.keys(manifest.files).sort(), [...files].sort());
    for (const file of files) {
      assert.ok(exists(root + file), 'Missing renderer asset: ' + root + file);
      const digest = require('node:crypto').createHash('sha256').update(read(root + file)).digest('hex');
      assert.equal(digest, manifest.files[file], 'Changed renderer asset: ' + root + file);
    }
  }
}

module.exports={verifyExpressions,verifyPlatformUI,verifyRelationshipGraph,verifyRendererWindows};
