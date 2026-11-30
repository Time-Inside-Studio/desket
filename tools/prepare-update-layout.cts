// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
const path=require('node:path'),{spawnSync}=require('node:child_process'),crypto=require('node:crypto');
const C=require('../dist/runtime/platform/update-contract.cjs'),F=require('../dist/runtime/platform/update-files.cjs'),fs=F.fs,S=require('../dist/runtime/platform/update-selection.cjs');
async function prepare({sourceRoot,installRoot,profileRoot,buildId}){
  sourceRoot=F.safe(sourceRoot,{directory:true});installRoot=F.safe(installRoot,{missing:true,directory:true});profileRoot=F.safe(profileRoot,{missing:true,directory:true});
  C.need(!fs.existsSync(installRoot)&&!F.overlap(installRoot,sourceRoot)&&!F.overlap(installRoot,profileRoot)&&!F.overlap(sourceRoot,profileRoot),'update-root-overlap');F.volume(installRoot);
  // First protocol installation only: never adopt an old root whose writers
  // might not know this lease protocol. Subsequent starts use the bound root.
  C.need(!fs.existsSync(profileRoot)||fs.readdirSync(profileRoot).length===0,'update-profile-not-empty');
  require('./verify_package.cts').verifyPackage(path.join(sourceRoot,'resources/app.asar'),undefined,{buildId});
  const Producer=require('./create-offline-update.cts'),content=await Producer.inventory(sourceRoot),source=await Producer.sourceReceipt(sourceRoot);
  const executables=fs.readdirSync(sourceRoot).filter(f=>f.endsWith('.exe')&&!f.includes('crashpad'));C.need(executables.length===1,'update-entrypoint');const entrypoint=executables[0];
  F.mkdir(installRoot);F.mkdir(path.join(installRoot,'updater'));F.mkdir(path.join(installRoot,'update-state/builds'));F.mkdir(path.join(installRoot,'versions',content.buildId));
  const binary=path.join(installRoot,'PlatformLauncher.exe'),compiled=await require('./compile-platform-launcher.cts').compile();fs.copyFileSync(compiled.binary,binary,fs.constants.COPYFILE_EXCL);fs.copyFileSync(binary,path.join(installRoot,'updater/PlatformUpdater.exe'),fs.constants.COPYFILE_EXCL);
  const versionRoot=path.join(installRoot,'versions',content.buildId);for(const row of content.index){const relative=row.path.slice(8),file=path.join(versionRoot,relative);F.mkdir(path.dirname(file));fs.copyFileSync(path.join(sourceRoot,relative),file,fs.constants.COPYFILE_EXCL);}
  await require('../dist/runtime/platform/update-verifier.cjs').verifyStaged(versionRoot,content.index);
  const installId=crypto.randomUUID(),marker={format:'pet-platform-update-install',schemaVersion:1,installId,profileRootHash:C.digest(Buffer.from(profileRoot.toLowerCase()))};
  const boot={format:'pet-platform-update-bootstrap',schemaVersion:1,installId,profileRoot,sourceBuildId:source.buildId,launcherSha256:await F.hashFile(binary),updaterSha256:await F.hashFile(path.join(installRoot,'updater/PlatformUpdater.exe'))};
  const write=(name,value)=>F.writeNew(path.join(installRoot,name),Buffer.from(JSON.stringify(value)+'\n'));
  write('update-install.json',marker);write('update-state/bootstrap.json',boot);write('update-state/builds/'+source.buildId+'.json',{format:'pet-platform-update-build',schemaVersion:1,source,entrypoint,indexBase64:content.raw.toString('base64')});write('update-state/selection.json',S.createSelection({installId,buildId:source.buildId}));
  return {installRoot,profileRoot,sourceBuildId:source.buildId,files:content.index.length,launcherSha256:boot.launcherSha256};
}
module.exports={prepare};
if(require.main===module){const opts={};for(const arg of process.argv.slice(2)){const m=/^--(source|install|profile|build-id)=(.+)$/.exec(arg);if(!m||opts[m[1]])throw Error('Expected unique source, install, profile and optional build-id arguments');opts[m[1]]=m[2];}prepare({sourceRoot:opts.source,installRoot:opts.install,profileRoot:opts.profile,buildId:opts['build-id']}).then(v=>console.log(JSON.stringify(v))).catch(e=>{console.error(e.code||'Update layout preparation failed');process.exitCode=1;});}
