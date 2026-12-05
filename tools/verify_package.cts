// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const privacy=require('./package-privacy.cts');
const rendererFiles=require('../src/electron/renderer-pages.json');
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
  for(const file of ['platform-ui.js','platform-ui.css','platform-ui.js.LICENSE.txt','platform-ui-NOTICES.txt','window-ui.css','file-search.js','mini.js','toolbar.js','empty-library.js','long-chat.js','panel.js','pet.js','speech.js'])assert.equal(require('node:crypto').createHash('sha256').update(read(prefix+file)).digest('hex'),manifest.files?.[file],'Changed platform UI bundle: '+file);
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

function verifyPackage(appRoot,source=path.resolve(__dirname,'..'),{engineOnly=false,buildId,version}={}){
  if(buildId!==undefined)assert.match(buildId,/^[a-zA-Z0-9.-]+$/,'Invalid candidate build ID');
  const archive=appRoot.endsWith('.asar')?require('@electron/asar'):null;
  const read=file=>archive?archive.extractFile(appRoot,path.normalize(file)):fs.readFileSync(path.join(appRoot,file));
  const sourceMetadata=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8'));
  const packagedMetadata=JSON.parse(read('package.json'));
  const packagedVersion=packagedMetadata.version;
  assert.ok(typeof packagedVersion==='string'&&require('./build-version.cts').matchesBuildVersion(sourceMetadata.version,packagedVersion),'Unexpected application version');
  if(version!==undefined)assert.equal(packagedVersion,version,'Unexpected build version');
  assert.deepEqual(packagedMetadata,{...sourceMetadata,version:packagedVersion});
  const allowed=new Set(['src','dist','assets','docs','tools','node_modules','package.json','README.md']);
  if(!engineOnly)allowed.add('mvp');
  const entries=archive?archive.listPackage(appRoot).map(file=>file.replace(/^[/\\]+/,'').split(/[/\\]/)[0]):fs.readdirSync(appRoot);
  assert.ok(entries.every(name=>allowed.has(name)),'Package contains files outside the delivery allowlist');
  const allFiles=archive?archive.listPackage(appRoot).map(file=>file.replace(/^[/\\]+/,'')).filter(file=>!archive.statFile(appRoot,file).files).map(file=>file.replaceAll('\\','/')):[];
  if(!archive)privacy.walk(appRoot,file=>allFiles.push(file));
  for(const file of allFiles){
    assert.ok(privacy.included(file,{engineOnly,currentRuntime:true,roleFree:true}),'Package contains non-public file: '+file);
    privacy.assertClean(file,read(file));
  }
  let files=0;
  function compare(relative){
    for(const entry of fs.readdirSync(path.join(source,relative),{withFileTypes:true})){
      const file=path.posix.join(relative,entry.name);
      if(!privacy.included(file,{engineOnly,currentRuntime:true,roleFree:true}))continue;
      if(entry.isDirectory())compare(file);
      else if(entry.isFile()){
        if(file==='assets/release.json'){const expected=JSON.parse(fs.readFileSync(path.join(source,file),'utf8'));expected.version=packagedVersion;if(buildId)expected.build=buildId;assert.deepEqual(JSON.parse(read(file)),expected,'Unexpected candidate release metadata');}
        else assert.ok(read(file).equals(privacy.sanitize(file,fs.readFileSync(path.join(source,file)),source)),'Stale or mismatched packaged file: '+file);
        files++;
      }
    }
  }
  compare('src');compare('dist');compare('assets');compare('docs');compare('tools');
  const inventory = new Set(allFiles);
  for(const file of Object.keys(require('./runtime-sources.json')))if(privacy.included(file,{engineOnly,currentRuntime:true,roleFree:true}))assert.ok(inventory.has(file),'Missing compiled runtime module: '+file);
  if(!engineOnly)for(const file of privacy.SCENARIO_TRAVEL_FILES){
    assert.ok(read(file).equals(fs.readFileSync(path.join(source,file))),'Stale or missing scenario travel module: '+file);
    files++;
  }
  for(const file of ['@tencent-connect/qqbot-nodejs/package.json','@tencent-connect/qqbot-nodejs/LICENSE','@tencent-connect/qqbot-nodejs/dist/index.js','ws/package.json','ws/wrapper.mjs','ws/lib/websocket.js'])assert.ok(inventory.has('node_modules/'+file),'Missing bot runtime dependency: '+file);
  verifyRendererWindows(read, file => inventory.has(file), 'electron-release');
  verifyPlatformUI(read,file=>inventory.has(file));
  verifyRelationshipGraph(read,file=>allFiles.includes(file));
  if(engineOnly){
    const assets=archive?archive.listPackage(appRoot).filter(file=>/^[/\\]assets[/\\]/.test(file)).map(file=>file.slice(8).split(/[/\\]/)[0]):fs.readdirSync(path.join(appRoot,'assets'));
    assert.ok(assets.every(file=>['ui','icon.ico','icon.png','release.json'].includes(file)),'Engine update contains character resources');
  }
  verifyExpressions(read('dist/runtime/expression.js').toString());
  assert.ok(read('README.md').equals(privacy.sanitize('README.md',fs.readFileSync(path.join(source,'README.md')),source)),'Stale packaged README');
  return {ok:true,files,appRoot};
}
module.exports={verifyPackage,verifyExpressions,verifyPlatformUI,verifyRelationshipGraph,verifyRendererWindows};
if(require.main===module){
  try{console.log(JSON.stringify(verifyPackage(path.resolve(process.argv[2]),undefined,{engineOnly:process.argv.includes('--engine-only'),buildId:process.argv.find(a=>a.startsWith('--build-id='))?.slice(11)}),null,2));}
  catch(error){console.error(error.message);process.exitCode=1;}
}
