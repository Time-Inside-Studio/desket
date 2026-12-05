// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {packager}=require('@electron/packager');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const privacy=require('./package-privacy.cts');
const candidate=process.argv.includes('--candidate');
require('./verify-release.cts')[candidate?'verifyCandidate':'verify']();
const buildId=process.argv.find(a=>a.startsWith('--build-id='))?.slice(11);
if(buildId!==undefined&&(!candidate||!/^[a-zA-Z0-9.-]+$/.test(buildId)))throw Error('A candidate build ID must contain only letters, digits, dots and hyphens');
const output=process.argv.find(a=>a.startsWith('--out='))?.slice(6)||'dist/electron-release';
const electronZipDir=process.argv.find(a=>a.startsWith('--electron-zip-dir='))?.slice(19);
const editableSources=process.argv.includes('--editable-sources');
const engineOnly=process.argv.includes('--engine-only');
for(const tool of ['build-electron.cts','build-frontend.cts']){
  const flags=tool==='build-frontend.cts'?['--distribution=electron-release']:[];
  const result=spawnSync('bun',[path.join(__dirname,tool),...flags],{cwd:root,stdio:'inherit',windowsHide:true});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error(tool+' failed');
}
const Product=require('../dist/runtime/product.cjs');
const version=require('./build-version.cts').buildVersion(root,Product.VERSION);
const icon=require('node:path').join(__dirname,'..','assets','icon.ico');
packager({dir:require('node:path').join(__dirname,'..'),name:Product.DISPLAY_NAME,appVersion:version,platform:'win32',arch:'x64',out:output,overwrite:!candidate,
  ...(electronZipDir?{electronZipDir}:{}),
  ...(editableSources?{asar:false}:{asar:{unpack:'{**/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm}'}}),
  executableName:Product.DISPLAY_NAME,...(require('node:fs').existsSync(icon)?{icon}:{}),prune:true,
  ignore:file=>file!==''&&file!=='/'&&!privacy.included(file,{engineOnly,currentRuntime:true,roleFree:true}),
  afterPrune:[async({buildPath})=>{
    const fs=require('node:fs');
    const packageFile=path.join(buildPath,'package.json');
    const metadata=JSON.parse(fs.readFileSync(packageFile,'utf8'));
    fs.writeFileSync(packageFile,JSON.stringify({...metadata,version},null,2)+'\n','utf8');
    const releaseFile=path.join(buildPath,'assets/release.json');
    const release=JSON.parse(fs.readFileSync(releaseFile,'utf8'));
    if(buildId)release.build=buildId;
    fs.writeFileSync(releaseFile,JSON.stringify({...release,version},null,2)+'\n','utf8');
    const report=privacy.sanitizeStage(buildPath,require('node:path').join(__dirname,'..'),{engineOnly,currentRuntime:true,roleFree:true});
    console.log(`Privacy: checked ${report.files} files, sanitized ${report.changed} documents`);
  }],
  win32metadata:{CompanyName:'Desket',FileDescription:Product.DISPLAY_NAME,ProductName:Product.DISPLAY_NAME,OriginalFilename:Product.DISPLAY_NAME+'.exe'}
}).then(paths=>{
  for(const root of paths){
    const appRoot=require('node:path').join(root,'resources','app');
    const report=require('./verify_package.cts').verifyPackage(require('node:fs').existsSync(appRoot+'.asar')?appRoot+'.asar':appRoot,undefined,{engineOnly,buildId,version});
    console.log('Verified '+report.files+' source and asset files: '+root);
  }
  for(const root of paths)require('./build-retention.cts').afterVerified(root);
  console.log('Portable app: '+paths.join(', '));
}).catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});
