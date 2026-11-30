// @ts-nocheck — Existing JavaScript contracts need explicit types.
// One immutable native artifact per checked source/compiler pair. Reusing the
// exact bytes keeps first-install and source->target delivery identities equal.
const path=require('node:path'),{spawnSync}=require('node:child_process'),C=require('../dist/runtime/platform/update-contract.cjs'),F=require('../dist/runtime/platform/update-files.cjs'),fs=F.fs;
async function compile(){
  // Windows servicing can hardlink its installed compiler. This is a fixed
  // build-tool identity, never an accepted updater payload/profile path.
  const source=path.join(__dirname,'PlatformLauncher.cs'),compiler=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe'),sourceSha256=await F.hashFile(source),compilerSha256=C.digest(fs.readFileSync(compiler)),root=path.join(__dirname,'../output/native-launcher-cache',sourceSha256,compilerSha256),binary=path.join(root,'PlatformLauncher.exe'),receipt=path.join(root,'receipt.json');
  if(fs.existsSync(root)){const r=require('../dist/runtime/platform/update-layout.cjs').read(receipt);C.exact(r,['format','schemaVersion','sourceSha256','compilerSha256','binarySha256']);C.need(r.format==='pet-platform-update-launcher-build'&&r.schemaVersion===1&&r.sourceSha256===sourceSha256&&r.compilerSha256===compilerSha256&&r.binarySha256===await F.hashFile(binary),'update-launcher-cache');return {binary,...r};}
  F.mkdir(root);const result=spawnSync(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/debug-','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll','/out:'+binary,source],{encoding:'utf8',windowsHide:true});C.need(result.status===0,'update-launcher-compile');
  const r={format:'pet-platform-update-launcher-build',schemaVersion:1,sourceSha256,compilerSha256,binarySha256:await F.hashFile(binary)};F.writeNew(receipt,Buffer.from(JSON.stringify(r)+'\n'));return {binary,...r};
}
module.exports={compile};
