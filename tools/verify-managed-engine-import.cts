// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Extends the existing actual stable-update workflow through public package IPC.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({out,packageRoot,stableRoot,invoke,page,check,scenario}){
 const option=name=>process.argv.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3);
 const source=path.resolve(option('package-source')),target=path.resolve(option('package-target')),key=path.resolve(option('package-key'));
 const archive=path.join(packageRoot,'offline-update.zip'),guiRoot=path.join(out,'gui-authored'),expected=JSON.parse(fs.readFileSync(path.join(packageRoot,'report.json')));
 async function call(command,input={}){const result=await page().js(`window.platform.packages(${JSON.stringify(command)},${JSON.stringify(input)})`);assert.ok(!result?.error,JSON.stringify(result));return result;}
 const choose=async file=>invoke(`process.mainModule.require('electron').dialog.showOpenDialog=async()=>({canceled:false,filePaths:[${JSON.stringify(file)}]});true`);
 scenario('packages-engine-GUI-author');await choose(source);const sourceBuild=await call('engine-build');await choose(target);const targetBuild=await call('engine-build');await choose(key);const privateKey=await call('author-key');
 const input={sourceToken:sourceBuild.token,targetToken:targetBuild.token,keyToken:privateKey.token,keyId:'self-use.stable-v1',entrypoint:'ExampleCharacterPet.exe'};
 const checked=await call('engine-check',input);check('desktop engine author identifies the same exact build pair as CLI',checked.sourceBuildId===expected.sourceBuildId&&checked.targetBuildId===expected.targetBuildId);
 await invoke(`process.mainModule.require('electron').dialog.showSaveDialog=async()=>({canceled:false,filePath:${JSON.stringify(guiRoot)}});true`);
 const authored=await call('engine-pack',input);check('actual EXE GUI and CLI engine author produce byte-identical signed archives',authored.archiveSha256===expected.archiveSha256&&await require('../dist/runtime/platform/update-files.cjs').hashFile(path.join(guiRoot,'offline-update.zip'))===expected.archiveSha256);
 check('GUI author replies contain no signing material or full source paths',![source,target,key].some(p=>JSON.stringify({checked,authored,sourceBuild,targetBuild,privateKey}).includes(p)));
 scenario('packages-engine-import-and-cancel');
 await page().js('document.querySelector("[data-page=packages]").click();true');const preview=await call('preview',{paths:[archive]});
 check('common import preview identifies trusted engine update without switching program',preview.packages.length===1&&preview.packages[0].manifest.packageType==='engine-update'&&JSON.parse(fs.readFileSync(path.join(stableRoot,'update-state/selection.json'))).buildId===expected.sourceBuildId);
 await call('install',{token:preview.token});let view=await call('view'),record=view.records.find(r=>r.manifest.packageType==='engine-update');assert.ok(record);
 let staged=await call('stage-engine',{hash:record.contentHash});check('managed profile update archive reaches unchanged independent verifier',staged.target?.buildId===expected.targetBuildId);
 view=await call('view');check('installed engine package displays pending restart',view.records.find(r=>r.contentHash===record.contentHash).activation==='restart-required');
 const token=staged.target.transactionId,cancelled=await page().js(`window.platform.update('cancel',${JSON.stringify({transactionId:token})})`);assert.ok(!cancelled.error,JSON.stringify(cancelled));
 check('explicit staged-update cancellation retains source program and package for retry',!cancelled.target&&JSON.parse(fs.readFileSync(path.join(stableRoot,'update-state/selection.json'))).buildId===expected.sourceBuildId&&(await call('view')).records.some(r=>r.contentHash===record.contentHash));
 staged=await call('stage-engine',{hash:record.contentHash});check('cancelled managed engine update can be independently restaged',staged.target?.transactionId!==token&&staged.target?.buildId===expected.targetBuildId);
 fs.writeFileSync(path.join(out,'managed-engine-import.json'),JSON.stringify({ok:true,sourceBuildId:expected.sourceBuildId,targetBuildId:expected.targetBuildId,archiveSha256:expected.archiveSha256,contentHash:record.contentHash,cancelledTransaction:token,stagedTransaction:staged.target.transactionId,scope:'GUI/CLI signed engine author equivalence, common install, transfer, updater cancellation and retry; activation continues in stable-engine-update'},null,2));return staged;
};
