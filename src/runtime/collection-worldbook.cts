// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),M=require('./collection-worldbook-model.cjs');
const FILE='collection-worldbook.json';
const approvedPath=path.join(__dirname,'../../assets/series-canon/example-work/approved-background-lore.json');
let approved;
try{approved=JSON.parse(fs.readFileSync(approvedPath,'utf8'));}
catch(error){
 if(error.code!=='ENOENT')throw error;
 if(process.type==='browser')console.warn('Desket：集合世界书原作资料缺失，本次仅使用本地世界书内容。');
}
if(approved!==undefined&&(approved?.format!=='pet-series-worldbook-approved'||approved.version!==1||approved.groupId!==M.GROUP||!Array.isArray(approved.entries)||!approved.entries.length||approved.entries.length>200))throw Error('集合世界书审定资料无效');
const entries=(approved?.entries??[]).map(e=>{const clean=M.entry(e);if(e.eligibility!=='reviewed'||!Array.isArray(e.sourceIds)||!e.sourceIds.length||e.sourceCount!==e.sourceIds.length||!e.sourceIds.every(id=>Object.hasOwn(approved.sources,id))||M.hash({...clean,eligibility:e.eligibility,sourceIds:e.sourceIds,sourceCount:e.sourceCount})!==e.baseHash)throw Error('集合世界书条目证据无效');return structuredClone(e);});
const BASE={groupId:M.GROUP,version:M.hash(entries),entries};
const available=approved!==undefined;
const packageBase=M.packageBase;

function safe(file){let p=path.resolve(file);while(true){try{const s=fs.lstatSync(p);if(s.isSymbolicLink()||s.isFile()&&s.nlink>1)throw Error('集合资料路径包含链接');}catch(e){if(e.code!=='ENOENT')throw e;}const parent=path.dirname(p);if(parent===p)break;p=parent;}}
function backupOriginal(file,backup,revision){
 safe(backup);if(fs.existsSync(backup)){const stat=fs.statSync(backup);if(!stat.isFile()||stat.size>M.MAX_BYTES||M.hash(fs.readFileSync(backup,'utf8'))!==revision)throw Error('集合世界书已有备份损坏或不匹配，原件已保留');return;}
 const original=fs.readFileSync(file);if(original.length>M.MAX_BYTES||M.hash(original.toString('utf8'))!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');
 let fd,owned=false;try{fd=fs.openSync(backup,'wx');owned=true;fs.writeFileSync(fd,original);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;owned=false;}
 finally{try{if(fd!==undefined)fs.closeSync(fd);}finally{if(owned&&fs.existsSync(backup))fs.unlinkSync(backup);}}
}
class Store{

 constructor(root,{database=null,collectionId='example-work',base,sourceRecords}={}){if(typeof collectionId!=='string'||!/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(collectionId)||collectionId==='ungrouped')throw Error('集合身份无效');this.root=path.resolve(root);this.file=collectionId===M.GROUP?path.join(this.root,FILE):path.join(this.root,'collection-worldbooks',collectionId+'.json');this.base=base?structuredClone(base):BASE;this.database=database;this.collectionId=collectionId;this.available=!!base||available;this.sourceRecords=structuredClone(sourceRecords||approved?.sources||{});if(this.base.groupId!==collectionId)throw Error('集合世界书身份不匹配');}

 requireAvailable(){if(!this.available)throw Error('集合共享世界书资料尚未安装');}

 revision(){if(this.database)return this.read().revision;safe(this.file);if(!fs.existsSync(this.file))return 'new';const stat=fs.statSync(this.file);if(!stat.isFile()||stat.size>M.MAX_BYTES)throw Error('集合世界书文件异常，原件已保留');return M.hash(fs.readFileSync(this.file,'utf8'));}

 read(){
  if(this.database){const row=this.database.readCollectionWorkspace(this.collectionId);if(!row)return {workspace:M.empty(this.base),revision:'new'};const raw=JSON.stringify(row.workspace,null,2)+'\n';return {workspace:M.validate(row.workspace,this.collectionId),revision:M.hash(raw)};}
  safe(this.file);if(!fs.existsSync(this.file))return {workspace:M.empty(this.base),revision:'new'};const stat=fs.statSync(this.file);if(!stat.isFile()||stat.size>M.MAX_BYTES)throw Error('集合世界书文件异常，原件已保留');

  const raw=fs.readFileSync(this.file,'utf8');if(Buffer.byteLength(raw)>M.MAX_BYTES)throw Error('集合世界书文件异常，原件已保留');const revision=M.hash(raw);

  try{return {workspace:M.validate(JSON.parse(raw),this.collectionId),revision};}catch{throw Error('集合世界书读取失败，原件已保留，请从集合备份恢复');}}

 view(options={}){try{const r=this.read();return {...M.publicView(this.base,r.workspace,options),revision:r.revision,recovery:false};}catch(e){return {...M.publicView(this.base,M.empty(this.base),options),rows:[],revision:(()=>{try{return this.revision();}catch{return 'unavailable';}})(),recovery:true,errorNote:e.message};}}

 save(value,revision,baseVersion,{restore=false}={}){
  this.requireAvailable();

  if(baseVersion!==this.base.version)throw Error('基础版本已变化，请重新载入');const workspace=M.validate(value,this.collectionId);M.effective(this.base,workspace);workspace.baseVersion=this.base.version;

  const raw=JSON.stringify(workspace,null,2)+'\n';if(Buffer.byteLength(raw)>M.MAX_BYTES)throw Error('集合资料超过1 MB');
  if(this.database){const current=this.read();if(current.revision!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');this.database.transaction(()=>this.database.writeCollectionWorkspace(this.collectionId,workspace));return {workspace,revision:M.hash(raw)};}

  safe(this.file);fs.mkdirSync(path.dirname(this.file),{recursive:true});safe(this.file+'.lock');let release,temp;

  try{release=require('./platform/profile-index-lock.cjs').acquire(this.file+'.lock',{label:'集合世界书'});}catch{throw Error('集合世界书正在保存或有遗留锁，请检查后重试');}
  try{if(this.revision()!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');if(!restore)this.read();
   if(revision!=='new'){const backup=this.file+'.before-save.'+revision+'.bak';backupOriginal(this.file,backup,revision);}
   const candidate=this.file+'.'+crypto.randomUUID()+'.tmp';const out=fs.openSync(candidate,'wx');temp=candidate;try{fs.writeFileSync(out,raw);fs.fsyncSync(out);}finally{fs.closeSync(out);}if(this.revision()!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');release.verify();fs.renameSync(temp,this.file);temp=null;
   return {workspace,revision:M.hash(raw)};
  }finally{try{if(temp&&fs.existsSync(temp))fs.unlinkSync(temp);}finally{release();}}}
 mutate(action,input,revision,baseVersion){this.requireAvailable();const value=M.mutate(this.base,this.read().workspace,action,input);return this.save(value,revision,baseVersion);}

 snapshot(groupId){if(!this.available)return null;const base=structuredClone(this.base);try{const current=this.read();return {format:'pet-collection-worldbook-snapshot',groupId,member:groupId===this.collectionId,base,...current};}catch{return {format:'pet-collection-worldbook-snapshot',groupId,member:groupId===this.collectionId,base,workspace:{...M.empty(this.base),enabled:false},revision:'unavailable',warning:'集合世界书读取失败，本次未采用共享资料'};}}

 sources(id,{spoilers=false}={}){this.requireAvailable();const row=M.effective(this.base,this.read().workspace).find(e=>e.id===id&&(spoilers||!e.spoiler));if(!row)throw Error('当前显示范围内没有此条目');const sourceType=this.base.entries.find(entry=>entry.id===id)?.origin==='package'?'package':'reviewed';return {sources:row.sourceIds.map(id=>structuredClone(this.sourceRecords[id])),sourceType,note:sourceType==='package'?'来源由资源包作者提供。':'来源位置沿用审核版记录。完整调用与剧情触发条件仍待还原。'};}

 backup(){this.requireAvailable();return M.exportWorkspace(this.read().workspace,this.collectionId);}

 restore(raw,revision,baseVersion){return this.save(M.importWorkspace(raw,this.collectionId),revision,baseVersion,{restore:true});}

}
function select(snapshot,personalBook,text,spoilers){
 return M.select(snapshot&&!snapshot.base?{...snapshot,base:BASE}:snapshot,personalBook,text,spoilers);




}
module.exports={Store,FILE,BASE,available,packageBase,select,safe,Model:M};

