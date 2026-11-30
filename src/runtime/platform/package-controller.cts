// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),Project=require('./package-project.cjs'),Delivery=require('./package-delivery.cjs');
const loggedCommands=new Set(['select-import-files','select-import-folder','preview','folder','delivery-preview','install','verify']);
const integrityChecks=new Set(['installed-metadata','installed-payload','installed-archive']);
function createPackageController({service,dialog,window:parent,check=()=>{},copyText,translate=(selector,values)=>require('./native-dialog-i18n.cjs').text('zh-CN',selector,values)}){
 const selected=new Map();
 const diagnostics=[];
 const remember=(kind,value)=>{const token=crypto.randomUUID();selected.set(token,{kind,value,expires:Date.now()+600000});return token;};
 function selection(token,kind){const found=selected.get(token);C.need(found?.kind===kind&&found.expires>=Date.now(),'pkg-selection-expired');return found.value;}
 async function pick(title,properties,filters,guard){const result=await dialog.showOpenDialog(parent(),{title:translate(title),properties,...(filters?{filters:filters.map(filter=>({...filter,name:translate(filter.name)}))}:{})});guard();return result.canceled?null:result.filePaths;}
 const archives=[{name:($) => $['native-companion-packages-application-updates'],extensions:['petpkg','zip']}];
 async function execute(command,input,guard){
  const choose=(title,properties,filters)=>pick(title,properties,filters,guard);
  C.need(input&&typeof input==='object'&&!Array.isArray(input),'pkg-input');
  if(command==='diagnostic-log')return {entries:diagnostics.slice()};
  if(command==='copy-diagnostic-log'){
   guard();
   copyText(JSON.stringify(diagnostics,null,2));
   return {ok:true};
  }
  if(command==='view'){await service.syncEngineStatus();return service.view();}
  if(command==='gc-preview')return service.operation(async()=>{const result=await service.registry.garbageCollect(input.generation);return {...result,token:remember('gc',result)};});
  if(command==='gc')return service.operation(()=>{const plan=selection(input.token,'gc');return service.registry.garbageCollect(plan.generation,{preview:false,expected:plan.items});});
  if(command==='snapshot-export'){
   const value=service.snapshot(),output=await dialog.showSaveDialog(parent(),{title:translate(($) => $['native-export-package-configuration-excluding-grants-private-keys']),defaultPath:'packages.pet-package-snapshot'});guard();if(output.canceled)return {cancelled:true};P.writeNew(output.filePath,C.bytes(value));return {ok:true};
  }
  if(command==='snapshot-preview'){
   const files=await choose(($) => $['native-open-package-configuration'],['openFile'],[{name:($) => $['native-package-configuration'],extensions:['pet-package-snapshot','json']}]);return files?service.restorePreview(C.parse(P.read(files[0]))):{cancelled:true};
  }
  if(command==='plugin-data-export'){
   const output=await dialog.showSaveDialog(parent(),{title:translate(($) => $['native-export-plugin-private-data-unencrypted']),defaultPath:'plugin.pet-plugin-data-backup',filters:[{name:translate(($) => $['native-plugin-data-backup']),extensions:['pet-plugin-data-backup']}]});guard();if(output.canceled)return {cancelled:true};
   return service.operation(()=>{C.need(service.plugins,'pkg-plugin-unavailable');return require('./package-plugin-backup.cjs').exportOne({registry:service.registry,host:service.plugins,hash:input.hash,generation:input.generation,file:output.filePath,guard});});
  }
  if(command==='plugin-data-preview'){
   const files=await choose(($) => $['native-choose-plugin-data-backup'],['openFile'],[{name:($) => $['native-plugin-data-backup'],extensions:['pet-plugin-data-backup']}]);if(!files)return {cancelled:true};
   return service.operation(()=>service.registry.withAsyncLock(async()=>{service.registry.recover();service.registry.load();const backup=require('./package-plugin-backup.cjs'),archive=backup.read(files[0]);C.need(archive.items.length===1,'pkg-input');const identities=require('./package-plugin-backup-identities.cjs').fromRepositories({registry:service.registry,builtinRoot:service.library.builtin?.root||null}),result=backup.decision(service.registry,archive,identities),item=archive.items[0];guard();return {packageId:item.packageId,publisherId:item.publisherId,contentHash:item.contentHash,dataVersion:item.data.dataVersion,resetTaskSchedules:Object.hasOwn(item.data,'taskSchedules'),reason:result.reason,token:remember('plugin-data',{file:files[0],archive,generation:service.registry.state.generation})};}));
  }
  if(command==='plugin-data-restore')return service.operation(async()=>{C.need(input.ack===true,'pkg-input');const plan=selection(input.token,'plugin-data');selected.delete(input.token);const backup=require('./package-plugin-backup.cjs'),current=backup.read(plan.file);C.need(C.canonical(current)===C.canonical(plan.archive),'pkg-source-changed');const identities=require('./package-plugin-backup-identities.cjs').fromRepositories({registry:service.registry,builtinRoot:service.library.builtin?.root||null});const sourceCheck=()=>C.need(C.canonical(backup.read(plan.file))===C.canonical(current),'pkg-source-changed');guard();return require('./package-plugin-backup-restore.cjs').restoreOne({registry:service.registry,archive:current,packageId:current.items[0].packageId,generation:plan.generation,identities,guard,sourceCheck});});
  if(command==='plugin-data-pending')return service.operation(()=>{const {items:found,temporaryWrites}=require('./package-plugin-backup-restore.cjs').inspectOverview(service.registry),unmarked=found.filter(item=>item.integrity==='unmarked').length,items=found.filter(item=>item.integrity!=='unmarked');return {unmarked,temporaryWrites,items:items.map(item=>({packageId:item.packageId,publisherId:item.publisherId,integrity:item.integrity,referenced:item.referenced,resetTaskSchedules:item.resetTaskSchedules===true,token:remember('plugin-data-pending',{...item,generation:service.registry.state.generation})}))};});
  if(command==='plugin-data-retry')return service.operation(()=>{C.need(input.ack===true,'pkg-input');const item=selection(input.token,'plugin-data-pending');selected.delete(input.token);C.need(!item.referenced&&item.sha256,'pkg-plugin-data-referenced');const identities=require('./package-plugin-backup-identities.cjs').fromRepositories({registry:service.registry,builtinRoot:service.library.builtin?.root||null});guard();return require('./package-plugin-backup-restore.cjs').retryPending({registry:service.registry,reference:item.reference,generation:item.generation,expectedSha256:item.sha256,identities,guard});});
  if(command==='plugin-owner-preview'){
   const files=await choose(($) => $['native-choose-original-plugin-s-trusted-signed-package'],['openFile'],archives);if(!files)return {cancelled:true};
   return service.operation(async()=>{C.need(service.plugins,'pkg-plugin-unavailable');const plan=await require('./package-plugin-owner-recovery.cjs').preview(service.registry,service.plugins,files[0]);guard();const {name,packageId,publisherId,keyId,keyFingerprint,version,dataVersion,contentHash}=plan;return {name,packageId,publisherId,keyId,keyFingerprint,version,dataVersion,contentHash,token:remember('plugin-owner',plan)};});
  }
  if(command==='plugin-owner-confirm')return service.operation(async()=>{C.need(input.ack===true,'pkg-input');const plan=selection(input.token,'plugin-owner');selected.delete(input.token);C.need(service.plugins,'pkg-plugin-unavailable');guard();return require('./package-plugin-owner-recovery.cjs').confirm(service.registry,service.plugins,plan,guard);});
  if(command==='preview'||command==='select-import-files'){
   const files=(command==='preview'?input.paths:undefined)||await choose(($) => $['native-choose-package-files-dependencies-may-selected-together'],['openFile','multiSelections'],archives);if(!files)return {cancelled:true};
   if(command==='select-import-files')return {paths:files};
   C.need(Array.isArray(files)&&files.every(f=>typeof f==='string'&&f.length<4096),'pkg-input');return service.preview(files);
  }
  if(command==='folder'||command==='select-import-folder'){
   const folder=(command==='folder'?input.folder:undefined)||(await choose(($) => $['native-choose-legacy-character-extension-folder'],['openDirectory']))?.[0];if(!folder)return {cancelled:true};
   C.need(typeof folder==='string'&&folder.length<4096,'pkg-input');
   if(command==='select-import-folder')return {folder};
   return service.preview([{folder}]);
  }
  if(command==='install')return service.install(input.token);
  if(command==='verify')return service.verify(input.hash);
  if(command==='migrate')return service.migrate(input.packageId,input.version);
  if(command==='migrate-media')return service.migrateMedia(input.id);
  if(['activate','deactivate','uninstall'].includes(command))return service[command](input.hash,input.generation);
  if(command==='stage-engine')return service.stageEngine(input.hash);
  if(command==='grant')return service.operation(()=>{C.need(service.plugins,'pkg-plugin-unavailable');const view=service.view();C.need(Array.isArray(input.targets||[])&&(input.targets||[]).every(t=>view.targets.includes(t))&&Array.isArray(input.storageTargets||[])&&(input.storageTargets||[]).every(t=>view.storageScopes.some(s=>s.target===t)),'pkg-target-denied');return service.plugins.grant(input.hash,input);});
  if(command==='revoke')return service.operation(()=>service.plugins.revoke(input.hash));
  if(command==='plugin-command')return service.operation(()=>service.plugins.command(input.hash,input.command,input.args||{}));
  if(command==='plugin-settings-read'){C.need(service.plugins,'pkg-plugin-unavailable');return service.plugins.settingsRead(input.hash,input.id);}
  if(command==='plugin-settings-save')return service.operation(()=>{C.need(service.plugins,'pkg-plugin-unavailable');return service.plugins.settingsSave(input.hash,input.id,input.revision,input.values);});
  if(command==='publisher-preview'){
   const files=await choose(($) => $['native-choose-publisher-public-key'],['openFile'],[{name:($) => $['native-public-key-declaration-json'],extensions:['json']}]);if(!files)return {cancelled:true};
   const key=Project.publicKey(files[0]);return {...key,token:remember('publisher',key)};
  }
  if(command==='publisher-trust')return service.operation(()=>{const key=selection(input.token,'publisher');C.need(service.plugins,'pkg-plugin-unavailable');return service.plugins.addPublisher({keyId:key.keyId,publisherId:key.publisherId,publicKey:key.publicKey});});
  if(command==='publisher-revoke')return service.operation(()=>service.plugins.revokePublisher(input.keyId));
  if(command==='author-project'){
   const files=await choose(($) => $['native-open-package-project'],['openFile'],[{name:($) => $['native-package-project-json'],extensions:['json']}]);if(!files)return {cancelled:true};
   const value=Project.project(files[0]);return {token:remember('author',value),sourceName:path.basename(value.source),manifest:value.manifest};
  }
  if(command==='author-folder'){
   const files=await choose(($) => $['native-package-project-content-folder'],['openDirectory']);if(!files)return {cancelled:true};
   return {token:remember('author',{source:files[0]}),sourceName:path.basename(files[0])};
  }
  if(command==='author-key'){
   const files=await choose(($) => $['native-package-signing-key-file'],['openFile']);return files?{token:remember('key',files[0]),name:path.basename(files[0])}:{cancelled:true};
  }
  if(command==='engine-build'){
   const files=await choose(($) => $['native-update-source-build-folder'],['openDirectory']);return files?{token:remember('engine-build',files[0]),name:path.basename(files[0])}:{cancelled:true};
  }
  if(command==='engine-check'||command==='engine-pack')return service.operation(async()=>{
   const Engine=require('./package-engine-author.cjs'),sourceRoot=selection(input.sourceToken,'engine-build'),targetRoot=selection(input.targetToken,'engine-build');
   if(command==='engine-check'){const source=await Engine.sourceReceipt(sourceRoot),target=await Engine.sourceReceipt(targetRoot);return {sourceBuildId:source.buildId,targetBuildId:target.buildId,version:target.version};}
   const output=await dialog.showSaveDialog(parent(),{title:translate(($) => $['native-update-output-directory']),defaultPath:'offline-update-package'});guard();if(output.canceled)return {cancelled:true};
   const result=await Engine.create({sourceRoot,targetRoot,outputRoot:output.filePath,privateKey:selection(input.keyToken,'key'),keyId:input.keyId,entrypoint:input.entrypoint});return {...result,token:remember('archive',path.join(output.filePath,'offline-update.zip'))};
  });
  if(command==='author-check'||command==='author-pack')return service.operation(async()=>{
   const value={...selection(input.token,'author'),manifest:input.manifest};const planned=await Project.check(value);
   if(command==='author-check')return planned;
   const chosen=await dialog.showSaveDialog(parent(),{title:translate(($) => $['native-create-standard-resource-package']),defaultPath:value.manifest.packageId+'-'+value.manifest.version+'.petpkg',filters:[{name:translate(($) => $['native-companion-package']),extensions:['petpkg']}]});guard();if(chosen.canceled)return {cancelled:true};
   const output=chosen.filePath;P.safe(output,{missing:true});C.need(!P.fs.existsSync(output),'pkg-output-exists');
   const result=await Project.pack(value,{output,keyFile:input.keyToken?selection(input.keyToken,'key'):undefined,keyId:input.keyId});
   return {...result,token:remember('archive',output),fileName:path.basename(output)};
  });
  if(command==='deliver'){
   const archive=input.token?selection(input.token,'archive'):(await choose(($) => $['native-choose-completed-package'],['openFile'],archives))?.[0];if(!archive)return {cancelled:true};
   const dirs=await choose(($) => $['native-choose-local-delivery-folder'],['openDirectory','createDirectory']);if(!dirs)return {cancelled:true};
   return service.operation(async()=>{service.refreshUpdateSource();return Delivery.deliver({archive,directory:dirs[0],...service.registry.options});});
  }
  if(command==='delivery-scan'){
   const dirs=await choose(($) => $['native-choose-local-receiving-folder'],['openDirectory']);if(!dirs)return {cancelled:true};
   return service.operation(async()=>{service.refreshUpdateSource();return {...await Delivery.scan(dirs[0],service.registry.options),token:remember('delivery',dirs[0])};});
  }
  if(command==='delivery-preview')return service.operation(()=>Delivery.preview(service.registry,selection(input.token,'delivery'),input.id));
  throw C.fault('pkg-command');
 }
 return async function(command,input={},guard=check){
  if(!loggedCommands.has(command))return execute(command,input,guard);
  const time=new Date().toISOString(),started=performance.now();
  let result, failure;
  try{
   result=await execute(command,input,guard);
   return result;
  }catch(error){
   failure={
    code:typeof error?.code==='string'&&/^(?:(?:pkg|update)-[a-z-]{1,70}|ENOENT|EACCES|EPERM|ENOSPC|EBUSY|EIO)$/.test(error.code)?error.code:'unexpected-failure',
    ...(integrityChecks.has(error?.details?.check)?{check:error.details.check}:{})
   };
   throw error;
  }finally{
   // Record structured package metadata and codes. Source paths, tokens, and exception text stay out of the log.
   diagnostics.unshift({
    time,command,durationMs:Math.round(performance.now()-started),
    status:failure?'failed':result?.cancelled?'cancelled':'succeeded',
    ...failure,
    ...(result?.packages?.length?{packages:result.packages.map(({manifest,duplicate})=>({
     id:manifest.packageId,version:manifest.version,duplicate
    }))}:{}),
    ...(result?.duplicate===true?{duplicate:true}:{})
   });
   if(diagnostics.length>40)diagnostics.pop();
  }
 };
}
module.exports={createPackageController};
