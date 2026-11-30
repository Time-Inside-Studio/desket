// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
// Pure public layout, never run before packaging. No profile paths or install ID.
const path=require('node:path'),{spawnSync}=require('node:child_process');
const C=require('../dist/runtime/platform/update-contract.cjs'),F=require('../dist/runtime/platform/update-files.cjs'),fs=F.fs;
async function prepareDistribution({sourceRoot,outputRoot,buildId,engineOnly=false}){
  sourceRoot=F.safe(sourceRoot,{directory:true});outputRoot=F.safe(outputRoot,{missing:true,directory:true});C.need(!fs.existsSync(outputRoot)&&!F.overlap(sourceRoot,outputRoot),'update-root-overlap');
  require('./verify_package.cts').verifyPackage(path.join(sourceRoot,'resources/app.asar'),undefined,{buildId,engineOnly});
  const producer=require('./create-offline-update.cts'),content=await producer.inventory(sourceRoot),{format,schemaVersion,...source}=await producer.sourceReceipt(sourceRoot);
  const executables=fs.readdirSync(sourceRoot).filter(f=>f.endsWith('.exe')&&!f.includes('crashpad'));C.need(executables.length===1,'update-entrypoint');
  F.mkdir(outputRoot);F.mkdir(path.join(outputRoot,'updater'));const launcher=path.join(outputRoot,'PlatformLauncher.exe'),compiled=await require('./compile-platform-launcher.cts').compile();fs.copyFileSync(compiled.binary,launcher,fs.constants.COPYFILE_EXCL);
  const updater=path.join(outputRoot,'updater/PlatformUpdater.exe');fs.copyFileSync(launcher,updater,fs.constants.COPYFILE_EXCL);
  const versionRoot=path.join(outputRoot,'versions',content.buildId);F.mkdir(versionRoot);for(const row of content.index){const relative=row.path.slice(8),target=path.join(versionRoot,relative);F.mkdir(path.dirname(target));fs.copyFileSync(path.join(sourceRoot,relative),target,fs.constants.COPYFILE_EXCL);}
  await require('../dist/runtime/platform/update-verifier.cjs').verifyStaged(versionRoot,content.index);
  const recipe={format:'pet-platform-engine-distribution',schemaVersion:1,platform:'win32-x64',build:{source,entrypoint:executables[0],indexBase64:content.raw.toString('base64')},launcherSha256:await F.hashFile(launcher),updaterSha256:await F.hashFile(updater)};
  require('../dist/runtime/platform/engine-distribution.cjs').validate(recipe);
  F.writeNew(path.join(outputRoot,'engine-distribution.json'),Buffer.from(JSON.stringify(recipe)+'\n'));return {sourceBuildId:content.buildId,files:content.index.length};
}
module.exports={prepareDistribution};
