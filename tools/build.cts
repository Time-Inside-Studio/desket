// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {packager}=require('@electron/packager');
const {spawnSync}=require('node:child_process');
require('./build-electron.cts').build();
const privacy=require('./package-privacy.cts');
const Product=require('../dist/runtime/product.cjs');
const frontend=spawnSync('bun',[require('node:path').join(__dirname,'build-frontend.cts')],{cwd:require('node:path').join(__dirname,'..'),stdio:'inherit',windowsHide:true});
if(frontend.status!==0)throw Error('Frontend build failed');
const candidate=process.argv.includes('--candidate');
require('./verify-release.cts')[candidate?'verifyCandidate':'verify']();
const buildId=process.argv.find(a=>a.startsWith('--build-id='))?.slice(11);
if(buildId!==undefined&&(!candidate||!/^[a-zA-Z0-9.-]+$/.test(buildId)))throw Error('A candidate build ID must contain only letters, digits, dots and hyphens');
const output=process.argv.find(a=>a.startsWith('--out='))?.slice(6)||'dist';
const electronZipDir=process.argv.find(a=>a.startsWith('--electron-zip-dir='))?.slice(19);
const editableSources=process.argv.includes('--editable-sources');
const engineOnly=process.argv.includes('--engine-only');
packager({dir:require('node:path').join(__dirname,'..'),name:Product.DISPLAY_NAME,platform:'win32',arch:'x64',out:output,overwrite:!candidate,
  ...(electronZipDir?{electronZipDir}:{}),
  ...(editableSources?{asar:false}:{asar:{unpack:'{**/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm}'}}),
  executableName:Product.DISPLAY_NAME,icon:'assets/icon.ico',prune:true,
  ignore:file=>file!==''&&file!=='/'&&!privacy.included(file,{engineOnly,currentRuntime:true,roleFree:true}),
  afterPrune:[async({buildPath})=>{
    {const fs=require('node:fs'),file=require('node:path').join(buildPath,'assets/release.json'),release=JSON.parse(fs.readFileSync(file,'utf8'));release.version=Product.VERSION;if(buildId)release.build=buildId;fs.writeFileSync(file,JSON.stringify(release,null,2)+'\n');}
    const report=privacy.sanitizeStage(buildPath,require('node:path').join(__dirname,'..'),{engineOnly,currentRuntime:true,roleFree:true});
    if(!engineOnly){
      const bundle=require('../dist/runtime/napcat-bundle.cjs');
      const audit=await bundle.auditBundle(require('node:fs').readFileSync(require('node:path').join(buildPath,bundle.ARCHIVE)));
      console.log(`NapCat offline bundle: verified ${audit.entries} upstream entries`);
    }
    console.log(`Privacy: checked ${report.files} files, sanitized ${report.changed} documents`);
  }],
  win32metadata:{CompanyName:'Desket',FileDescription:Product.DISPLAY_NAME,ProductName:Product.DISPLAY_NAME,OriginalFilename:Product.DISPLAY_NAME+'.exe'}
}).then(paths=>{
  for(const root of paths){
    const appRoot=require('node:path').join(root,'resources','app');
    const report=require('./verify_package.cts').verifyPackage(require('node:fs').existsSync(appRoot+'.asar')?appRoot+'.asar':appRoot,undefined,{engineOnly,buildId});
    console.log('Verified '+report.files+' source and asset files: '+root);
  }
  for(const root of paths)require('./build-retention.cts').afterVerified(root);
  console.log('Portable app: '+paths.join(', '));
}).catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});
