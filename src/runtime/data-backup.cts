// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const MAX=128*1024*1024, BACKUP_VERSION=4;

function group(file){
  // Shared chat archives belong to the platform, never to one pet's backup.
  if(require('./platform/data-policy.cjs').multiChatPath(file))return null;
  // Independent authoring archives/cache belong to the workshop, never a pet save.
  if(/(?:^|\/)creative-studio(?:[._-][^/]*)?(?:\/|$)|\.(?:pet-art-project|pet-creative-backup)(?:[.-].*)?$/i.test(file))return null;
  // Plugin scoped stores, registry ownership, restore candidates, explicit backups and grants are platform-private; character backups do not restore them.
  if(require('./platform/data-policy.cjs').packageDataPath(file))return null;
  if(require('./platform/data-policy.cjs').graphViewPath(file))return null;
  if(require('./platform/data-policy.cjs').extendedMemoryPath(file))return null;
  // Multi-actor studio data uses its own explicit backup, not a character restore.
  if(require('./platform/data-policy.cjs').storyDataPath(file))return null;
  // Clothing intermediates and commit receipts are transient; never restore them.
  if(/(?:^|\/)appearance-(?:runtime|results)(?:[.\/-]|$)/.test(file))return null;
  // Installation-wide settings, language preferences, API routes and credentials stay outside character backups.
  if(/^(?:platform-settings(?:[./-]|$)|platform-credentials(?:[./-]|$)|platform-launch-history(?:[./-]|$))/.test(file))return null;
  if(require('./platform/data-policy.cjs').updateRecoveryPath(file))return null;
  // The installation-wide profile identity map must not be transplanted into
  // a different installation by an ordinary character-content restore.
  if(require('./platform/data-policy.cjs').profileMetadataPath(file))return null;
  // Diagnostics have their own redacted export; never mix them into character saves.
  if(require('./platform/data-policy.cjs').diagnosticPath(file))return null;
  if(require('./platform/data-policy.cjs').collectionWorldbookPath(file))return null;
  if(file==='state.json')return 'state';
  if(file==='toolbar-layout.json')return 'state';
  if(file==='profile-settings.json')return 'state';
  if(file==='companion.json')return 'companion';
  if(file==='touch-library.json')return 'library';
  if(file==='worldbook.json')return 'worldbook';
  if(/^(?:workshop\/(?:projects\/[a-f0-9-]+\.json|images\/user-[a-f0-9]+\.png|appearance-edits\.json)|packs\/[a-f0-9]+\/frame-\d+\.png|pack\.json|expression-labels\.json)$/.test(file))return 'art';
  if(/^journal\/(?:\d{4}-\d{2}-\d{2}|legacy)\.jsonl$/.test(file)||file==='journal/migration-v1.json')return 'journal';
  return null;
}
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function inventory(root){
  const files=[];let bytes=0;
  function walk(folder,relative=''){
    for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
      if(entry.isSymbolicLink())continue;
      const name=relative?relative+'/'+entry.name:entry.name;
      if(entry.isDirectory()){if(['workshop','packs','journal'].includes(name.split('/')[0]))walk(path.join(folder,entry.name),name);}
      else if(entry.isFile()&&group(name)){const size=fs.statSync(path.join(root,name)).size;bytes+=size;files.push({path:name,group:group(name),bytes:size});}
    }
  }
  if(fs.existsSync(root))walk(root);return {files,bytes};
}
function create(root,selected,{characterId}={}){
  const files=inventory(root).files.filter(x=>selected.includes(x.group));
  if(!files.length)throw Error('所选资料为空');
  if(files.reduce((n,x)=>n+x.bytes,0)>MAX/2)throw Error('所选资料超过64 MB，请分组备份');
  return zlib.gzipSync(Buffer.from(JSON.stringify({version:BACKUP_VERSION,...(characterId?{characterId}:{}),created:new Date().toISOString(),files:files.map(x=>{const bytes=fs.readFileSync(path.join(root,x.path));return {...x,sha256:digest(bytes),data:bytes.toString('base64')};})})),{level:6});

}
function inspect(bytes){
  if(bytes.length>MAX)throw Error('备份文件过大');
  const raw=JSON.parse(zlib.gunzipSync(bytes,{maxOutputLength:MAX}).toString('utf8'));
  if(raw.version!==BACKUP_VERSION||!Array.isArray(raw.files)||!raw.files.length||raw.files.length>10000)throw Error('备份格式无效，当前需要 v4 角色备份');

  const seen=new Set();let total=0;
  for(const row of raw.files){
    if(typeof row.path!=='string'||!group(row.path)||row.path.includes('..')||row.path.includes('\\')||seen.has(row.path)||typeof row.data!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(row.data))throw Error('备份包含无效、重复或不允许恢复的路径');
    seen.add(row.path);const data=Buffer.from(row.data,'base64');total+=data.length;if(total>MAX/2||digest(data)!==row.sha256)throw Error('备份内容损坏或超出容量');
    if(row.path==='profile-settings.json'){
      const value=JSON.parse(data),schema=require('./platform/settings-schema.cjs');
      if(value.format!=='pet-profile-settings'||value.version!==1||value.characterId!==(raw.characterId||'example-work.bunji')||!value.character||!value.persona||!value.appearance||!value.story||typeof value.automaticMemory!=='boolean')throw Error('角色设置备份无效');
      if(value.proactive!==undefined)require('./proactive-config.cjs').config(value.proactive);schema.validate(value.overrides,schema.common);schema.validate(value.behavior,schema.behavior);
    }
    if(row.path==='toolbar-layout.json')require('./toolbar-layout.cjs').validate(JSON.parse(data),raw.characterId||'example-work.bunji');
    if(row.path.endsWith('.json')){const value=JSON.parse(data.toString('utf8'));if(row.path==='companion.json')require('./companion-store.cjs').validate(value);if(row.path==='worldbook.json')require('./worldbook.cjs').validate(value,raw.characterId||'example-work.bunji');if(row.path==='state.json'&&value.settings?.edgePeekMode!==undefined&&!['horizontal','upward'].includes(value.settings.edgePeekMode))throw Error('侧边探头设置无效');if(row.path==='state.json'&&(!value.settings||!Number.isFinite(value.hunger)))throw Error('主存档格式无效');}
    if(row.path.endsWith('.jsonl'))for(const line of data.toString('utf8').split('\n').filter(x=>x.trim()))JSON.parse(line);
    row.group=group(row.path);row.bytes=data.length;
  }
  return raw;
}
function assertCharacter(archive,characterId){if((archive.characterId||'example-work.bunji')!==characterId)throw Error('该备份属于其他角色，请切换到对应桌宠后恢复。');}
function preview(root,archive){return {created:archive.created,files:archive.files.map(x=>({path:x.path,group:x.group,bytes:x.bytes,overwrite:fs.existsSync(path.join(root,x.path))})),bytes:archive.files.reduce((n,x)=>n+x.bytes,0)};}
function safeTarget(root,file){
  const target=path.resolve(root,file),base=path.resolve(root)+path.sep;
  if(!target.startsWith(base)||!group(file))throw Error('恢复路径超出资料目录');
  let cursor=path.dirname(target);
  while(cursor.length>=base.length){if(fs.existsSync(cursor)&&fs.lstatSync(cursor).isSymbolicLink())throw Error('恢复目标包含目录链接');cursor=path.dirname(cursor);}
  if(fs.existsSync(target)&&fs.lstatSync(target).isSymbolicLink())throw Error('恢复目标为文件链接');return target;
}
function stage(root,archive,selected){
  const files=archive.files.filter(x=>selected.includes(x.group));if(!files.length)throw Error('没有选择要恢复的资料');
  for(const row of files)safeTarget(root,row.path);
  const task=Buffer.from(JSON.stringify({...archive,files}));if(task.length>MAX)throw Error('恢复任务过大');
  const pending=path.join(root,'restore-pending.json'),temp=pending+'.tmp-'+crypto.randomUUID();let fd,owned=false;
  try{fd=fs.openSync(temp,'wx');owned=true;fs.writeFileSync(fd,task);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(temp,pending);owned=false;}
  finally{if(fd!==undefined)fs.closeSync(fd);if(owned)try{fs.unlinkSync(temp);}catch{}}
  return {staged:true,files:files.length};
}
function restoredBytes(row,root){
  const bytes=Buffer.from(row.data,'base64');
  if(row.path==='profile-settings.json'){
    const saved=JSON.parse(bytes),file=path.join(root,'profile-settings.json');
    if(!fs.existsSync(file))throw Error('请先在角色库建立此角色的设置，再恢复角色偏好');
    const current=JSON.parse(fs.readFileSync(file,'utf8'));
    if(saved.format!=='pet-profile-settings'||saved.characterId!==current.characterId)throw Error('角色设置备份身份无效');
    // Connection IDs, bindings and profile identity belong to this installation.
    for(const key of ['overrides','behavior','appearance','character','story','persona','automaticMemory','content','proactive'])current[key]=saved[key];
    return Buffer.from(JSON.stringify(current,null,2)+'\n');
  }
  if(row.path!=='companion.json')return bytes;
  const data=JSON.parse(bytes.toString('utf8'));
  // A restored snapshot cannot prove whether a later external send succeeded.
  for(const item of [...data.outbox,...data.qqInbox||[]])if(item.adapter==='qq-official'){item.status=item.status==='sent'||item.status==='done'?item.status:'expired';delete item.replyContext;delete item.media;}
  for(const item of data.outbox)if(['pending','sending','failed'].includes(item.status)){item.status='uncertain';item.error='从备份恢复的未完成消息，请核对送达后再决定是否重发';}
  for(const item of data.qqInbox||[])if(['pending','generating'].includes(item.status)){item.status='failed';item.media=[];item.error='从备份恢复的旧消息不自动生成，请重新发送';}
  for(const job of Object.values(data.occurrences)){
    if(job.generation==='running')job.generation='failed';
    if(!job.delivered){job.delivery='uncertain';for(const channel of Object.values(job.channels||{}))if(channel.status!=='done')channel.status='uncertain';}
  }
  if(data.proactive?.task&&['generating','sending','queued'].includes(data.proactive.task.status)){data.proactive.task.status='uncertain';data.proactive.lastResult='从备份恢复的任务不自动重发';}
  require('./companion-store.cjs').validate(data);return Buffer.from(JSON.stringify(data,null,2));
}
function replaceRestore(target,bytes){
  const temp=target+'.restore-tmp-'+crypto.randomUUID();let fd,owned=false;
  try{fd=fs.openSync(temp,'wx');owned=true;fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(temp,target);owned=false;}
  finally{if(fd!==undefined)fs.closeSync(fd);if(owned)try{fs.unlinkSync(temp);}catch{}}
}
function applyPending(root,options){
  const pending=path.join(root,'restore-pending.json');let pendingStat;
  try{pendingStat=fs.lstatSync(pending);}catch(error){if(error.code==='ENOENT')return '';throw error;}
  if(!pendingStat.isFile()||pendingStat.isSymbolicLink()||pendingStat.nlink>1)throw Error('待恢复任务不是独立普通文件，原存档未修改');
  if(pendingStat.size>MAX)throw Error('待恢复资料过大，原存档未修改');
  const archive=inspect(zlib.gzipSync(fs.readFileSync(pending)),options),backup=path.join(root,'restore-backups',Date.now()+'-'+crypto.randomBytes(4).toString('hex')),applied=[];
  const backupRoot=path.dirname(backup);
  try{if(fs.lstatSync(backupRoot).isSymbolicLink())throw Error('恢复备份目录不能是链接');}catch(error){if(error.code!=='ENOENT')throw error;}
  fs.mkdirSync(backupRoot,{recursive:true});
  if(fs.lstatSync(backupRoot).isSymbolicLink())throw Error('恢复备份目录不能是链接');
  fs.mkdirSync(backup);
  try{
    // Snapshot every existing original before modifying any target. An abrupt
    // process termination can then replay pending while the first originals
    // remain traceable in the previous, never overwritten backup directory.
    const prepared=archive.files.map(row=>{const target=safeTarget(root,row.path),old=fs.existsSync(target)?fs.readFileSync(target):null,bytes=restoredBytes(row,root);return {target,old,bytes,path:row.path};});
    for(const row of prepared)if(row.old!==null){const copy=path.join(backup,row.path);fs.mkdirSync(path.dirname(copy),{recursive:true});fs.writeFileSync(copy,row.old);}
    for(const row of prepared){fs.mkdirSync(path.dirname(row.target),{recursive:true});replaceRestore(row.target,row.bytes);applied.push(row);}
    fs.renameSync(pending,path.join(backup,'completed-restore.json'));return '资料已恢复，同名原件保留在 restore-backups；未包含的资料保持。接口密钥需在当前电脑重新确认。';
  }catch(error){
    const failures=[];
    for(const row of applied.reverse())try{
      if(row.old!==null){replaceRestore(row.target,row.old);}
      else if(fs.existsSync(row.target))fs.unlinkSync(row.target);
    }catch{failures.push(row.path);}
    if(failures.length)throw Object.assign(Error('资料恢复和部分回滚未完成；待恢复任务及原件副本已保留，请检查磁盘或权限后重新启动重试。'),{code:'restore-rollback-failed',files:failures,cause:error});
    throw error;
  }
}
module.exports={inventory,create,inspect,preview,stage,applyPending,group,assertCharacter};
