// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),Project=require('./package-project.cjs'),Delivery=require('./package-delivery.cjs');
const loggedCommands=new Set(['select-import-files','preview','install','verify']);
const integrityChecks=new Set(['installed-metadata','installed-payload','installed-archive']);
function createPackageController({service,dialog,window:parent,check=()=>{},copyText,translate=(selector,values)=>require('./native-dialog-i18n.cjs').text('zh-CN',selector,values),onClose}){
 const selected=new Map();
 let editor, editorBusy=false, debug, debugBridge, debugBusy=false;
 async function stopDebug(){debugBridge?.close();debugBridge=undefined;const previous=debug;debug=undefined;await previous?.close();}
 onClose?.(()=>{editor?.close();void stopDebug();});
 const diagnostics=[];
 const remember=(kind,value)=>{const token=crypto.randomUUID();selected.set(token,{kind,value,expires:Date.now()+600000});return token;};
 function selection(token,kind){const found=selected.get(token);C.need(found?.kind===kind&&found.expires>=Date.now(),'pkg-selection-expired');return found.value;}
 async function pick(title,properties,filters,guard){const result=await dialog.showOpenDialog(parent(),{title:translate(title),properties,...(filters?{filters:filters.map(filter=>({...filter,name:translate(filter.name)}))}:{})});guard();return result.canceled?null:result.filePaths;}
 const archives=[{name:($) => $['native-companion-package'],extensions:['petpkg']}];
 const packageFile=file=>typeof file==='string'&&file.length<4096&&path.extname(file).toLowerCase()==='.petpkg';
 async function editCharacter(command,input,guard) {
  if(command==='view')return editor?.view() ?? null;
  if(command==='roles')return service.registry.state.records.filter(row=>row.manifest.packageType==='character')
    .map(({contentHash,manifest:{name,version}})=>({contentHash,name,version}));
  editor ??= require('./character-editor.cjs').makeCharacterEditor();
  if(command==='palette')return editor.palette(input);
  if(command==='image')return editor.image(input);
  C.need(!editorBusy,'pkg-input');
  if(command==='move')return editor.move(input);
  if(command==='wardrobe' && input.operation!=='add')return editor.wardrobe(input);
  const choosePNG=()=>pick(($)=>$['native-add-png-layers-title'],['openFile'],
   [{name:($)=>$['native-png-images'],extensions:['png']}],guard);
  editorBusy=true;
  try {
   if(command==='replace'||command==='sitting'||command==='new'||command==='wardrobe'){
    let file, sourceName;
    if(input.upload!==undefined){
     C.need((command==='replace'||command==='new'||command==='wardrobe')&&typeof input.upload==='string','pkg-input');
     file=parent()?.webContents.takeUpload(input.upload);
     C.need(Buffer.isBuffer(file)&&file.length<=16*1024*1024,'pkg-input');
     sourceName=typeof input.fileName==='string'&&input.fileName.length<=255?path.basename(input.fileName):'PNG';
     sourceName ||= 'PNG';
    }else file=(await choosePNG())?.[0];
    if(!file)return {cancelled:true};
    if(command==='wardrobe')return editor.wardrobe(input,file);
    if(command==='replace')return editor.replace(input,file);
    if(command==='sitting')return editor.addSitting(input,file);
    return await editor.open('new',{file,sourceName,name:input.name,characterId:input.characterId},{guard});
   }
   if(command==='archive'||command==='project'){
    const files=command==='archive'
      ? await pick(($)=>$['native-choose-completed-package'],['openFile'],archives,guard)
      : await pick(($)=>$['native-open-package-project'],['openFile'],[{name:($)=>$['native-package-project-json'],extensions:['json']}],guard);
    if(!files)return {cancelled:true};
    if(command==='archive')C.need(packageFile(files[0]),'pkg-input');
    return await editor.open(command,{file:files[0]},
      {guard,archiveOptions:service.registry.options});
   }
   if(command==='installed')return await service.operation(async()=>{
    service.library.refresh();
    const record=service.registry.state.records.find(row=>row.manifest.packageType==='character'&&row.contentHash===input.hash);
    C.need(record,'pkg-not-installed');
    service.library.check(record);
    return editor.open('installed',{source:path.join(service.registry.objectRoot(record.contentHash),'payload'),
      index:record.index,manifest:record.manifest,sourceName:record.manifest.name},{guard});
   });
   if(command==='anchor')return editor.anchor(input);
   if(command==='details')return editor.saveDetails(input);
   if(command==='key'){
    const files=await pick(($)=>$['native-package-signing-key-file'],['openFile'],undefined,guard);
    return files?{token:remember('key',files[0]),name:path.basename(files[0])}:{cancelled:true};
   }
   if(command==='save'||command==='export'){
    const draft=editor.saveDetails(input);
    const saving=command==='save', ext=saving?'json':'petpkg';
    const chosen=await dialog.showSaveDialog(parent(),{
     title:translate(saving?($)=>$['native-save-self-contained-character-asset-project']:($)=>$['native-create-standard-resource-package']),
     defaultPath:draft.characterId+'-'+draft.version+'.'+ext,
     filters:[{name:translate(saving?($)=>$['native-package-project-json']:($)=>$['native-companion-package']),extensions:[ext]}],
    });
    guard();
    if(chosen.canceled)return {cancelled:true};
    const target=path.resolve(chosen.filePath);
    C.need(path.extname(target).toLowerCase()==='.'+ext&&!P.contained(service.root,target),'pkg-output');
    return saving ? await editor.saveProject(input.token,target,guard)
      : await editor.exportPack(input.token,target,{preset:input.preset,keyFile:input.keyToken?selection(input.keyToken,'key'):undefined,keyId:input.keyId,guard});
   }
   throw C.fault('pkg-command');
  } finally {editorBusy=false;}
 }
 async function execute(command,input,guard){
  const choose=(title,properties,filters)=>pick(title,properties,filters,guard);
  C.need(input&&typeof input==='object'&&!Array.isArray(input),'pkg-input');
  if(command.startsWith('character-editor:'))return editCharacter(command.slice('character-editor:'.length),input,guard);
  if(command==='debug-open'){
   C.need(!debugBusy,'pkg-busy');debugBusy=true;
   let candidate,bridge;
   try{
    const files=await choose(($)=>$['native-open-package-project'],['openFile'],[{name:($)=>$['native-package-project-json'],extensions:['json']}]);
    if(!files)return {cancelled:true};
    const collection=input.collection?(await choose(($)=>$['native-open-package-project'],['openFile'],[{name:($)=>$['native-package-project-json'],extensions:['json']}]))?.[0]:undefined;
    if(input.collection&&!collection)return {cancelled:true};
    const peerFiles=input.peers?await choose(($)=>$['native-open-package-project'],['openFile','multiSelections'],[{name:($)=>$['native-package-project-json'],extensions:['json']}]):[];
    if(!peerFiles)return {cancelled:true};C.need(peerFiles.length<=3,'pkg-input');
    const {PackageDebugSession,modelConfig}=require('./package-debug.cjs');
    candidate=new PackageDebugSession(modelConfig(input.model));
    const status=await candidate.call('open_project',{character:files[0],collection,peers:peerFiles.map(character=>({character,collection}))});guard();
    bridge=await require('./package-debug-mcp.cjs').startBridge(candidate.call.bind(candidate));guard();
    await stopDebug();guard();debug=candidate;debugBridge=bridge;candidate=undefined;bridge=undefined;return status;
   }finally{bridge?.close();await candidate?.close();debugBusy=false;}
  }
  if(command==='debug-status')return debug?debug.call('get_status'):{opened:false};
  if(command==='debug-close'){await stopDebug();return {opened:false};}
  if(command==='debug-copy-connection'){
   C.need(debugBridge,'pkg-input');guard();const {cli}=require('./package-cli.cjs').authorGuide(translate);
   copyText(JSON.stringify({command:cli[0],args:[...cli.slice(1),'debug-mcp','--endpoint='+debugBridge.endpoint],env:{DESKET_DEBUG_TOKEN:debugBridge.token}},null,2));return {ok:true};
  }
  if(command==='debug-call'){
   C.need(debug&&['reload_project','get_preview','inspect_context','send_message','trigger_interaction','reset_session','set_context','get_trace','sample_appearance','list_voices','verify_shared_core','get_voice','group_test'].includes(input.name),'pkg-input');
   return debug.call(input.name,input.args||{});
  }
  if(command==='debug-replay-file'){
   C.need(debug,'pkg-input');const files=await choose(($)=>$['native-open-package-project'],['openFile'],[{name:($)=>$['native-package-project-json'],extensions:['json']}]);
   if(!files)return {cancelled:true};return debug.call('replay',{suite:C.parse(P.read(files[0],1024*1024))});
  }
  if(command==='diagnostic-log')return {entries:diagnostics.slice()};
  if(command==='copy-diagnostic-log'){
   guard();
   copyText(JSON.stringify(diagnostics,null,2));
   return {ok:true};
  }
  if(command==='view'){
   const view=service.view();
   return {...view,records:view.records.map(({index:_index,...summary})=>summary)};
  }
  if(command==='package-details'||command==='copy-package-details'){
   const record=service.view().records.find(item=>item.contentHash===input.hash);
   C.need(record,'pkg-not-installed');
   const {manifest,contentHash,locks,diagnostic,availability,activation,trust}=record;
   const text=JSON.stringify({contentHash,activation,availability,diagnostic:diagnostic??null,locks,trust,manifest},null,2);
   if(command==='package-details')return {hash:contentHash,text};
   C.need(text===input.text,'pkg-revision-conflict');guard();copyText(text);return {ok:true};
  }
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
  if(command==='pending-imports')return {paths:service.pendingImports()};
  if(command==='discard-pending')return service.operation(()=>{
   for(const file of service.pendingImports()) P.fs.rmSync(file, {force:true});
   return {ok:true};
  });
  if(command==='preview'||command==='select-import-files'){
   if(command==='preview'&&input.paths!==undefined)C.need(require('./package-preview-contract.cjs').isPackagePreviewRequest(input),'pkg-input');
   const files=(command==='preview'?input.paths:undefined)||await choose(($) => $['native-choose-package-files-dependencies-may-selected-together'],['openFile','multiSelections'],archives);if(!files)return {cancelled:true};
   C.need(Array.isArray(files)&&files.length&&files.every(packageFile),'pkg-input');
   if(command==='select-import-files')return {paths:files};
   const keys = new Map();
   for (const token of input.keyTokens || []) {
    const key = selection(token, 'publisher');
    keys.set(key.keyId, key);
   }
   return service.preview(files, keys);
  }
  if(command==='review-install')return service.registry.requestApproval(input.token);
  if(command==='install')return service.install(input.token, input.approval);
  if(command==='verify')return service.verify(input.hash);
  if(['activate','deactivate','uninstall'].includes(command))return service[command](input.hash,input.generation);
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
  if(command==='copy-author-guide'){
   const {prompt}=require('./package-cli.cjs').authorGuide(translate);
   guard();
   copyText(prompt);
   return {ok:true};
  }
  if(command==='author-project'){
   const files=await choose(($) => $['native-open-package-project'],['openFile'],[{name:($) => $['native-package-project-json'],extensions:['json']}]);if(!files)return {cancelled:true};
   const value=Project.project(files[0]);return {token:remember('author',value),sourceName:path.basename(value.source),manifest:value.manifest};
  }
  if(command==='author-key'){
   const files=await choose(($) => $['native-package-signing-key-file'],['openFile']);return files?{token:remember('key',files[0]),name:path.basename(files[0])}:{cancelled:true};
  }

  if(command==='author-check'||command==='author-pack')return service.operation(async()=>{
   const value={...selection(input.token,'author'),manifest:input.manifest};const planned=await Project.check(value);
   if(command==='author-check')return planned;
   const chosen=await dialog.showSaveDialog(parent(),{title:translate(($) => $['native-create-standard-resource-package']),defaultPath:value.manifest.packageId+'-'+value.manifest.version+'.petpkg',filters:[{name:translate(($) => $['native-companion-package']),extensions:['petpkg']}]});guard();if(chosen.canceled)return {cancelled:true};
   const output=chosen.filePath;P.safe(output,{missing:true});C.need(!P.fs.existsSync(output),'pkg-output-exists');
   const result=await Project.pack(value,{output,preset:input.preset,keyFile:input.keyToken?selection(input.keyToken,'key'):undefined,keyId:input.keyId});
   return {...result,token:remember('archive',output),fileName:path.basename(output)};
  });
  if(command==='deliver'){
   const archive=input.token?selection(input.token,'archive'):(await choose(($) => $['native-choose-completed-package'],['openFile'],archives))?.[0];if(!archive)return {cancelled:true};
   const dirs=await choose(($) => $['native-choose-local-delivery-folder'],['openDirectory','createDirectory']);if(!dirs)return {cancelled:true};
   return service.operation(async()=>Delivery.deliver({archive,directory:dirs[0],...service.registry.options}));
  }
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
