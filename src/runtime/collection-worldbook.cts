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
function requireAvailable(){if(!available)throw Error('集合共享世界书资料尚未安装');}
function safe(file){let p=path.resolve(file);while(true){try{const s=fs.lstatSync(p);if(s.isSymbolicLink()||s.isFile()&&s.nlink>1)throw Error('集合资料路径包含链接');}catch(e){if(e.code!=='ENOENT')throw e;}const parent=path.dirname(p);if(parent===p)break;p=parent;}}
function backupOriginal(file,backup,revision){
 safe(backup);if(fs.existsSync(backup)){const stat=fs.statSync(backup);if(!stat.isFile()||stat.size>M.MAX_BYTES||M.hash(fs.readFileSync(backup,'utf8'))!==revision)throw Error('集合世界书已有备份损坏或不匹配，原件已保留');return;}
 const original=fs.readFileSync(file);if(original.length>M.MAX_BYTES||M.hash(original.toString('utf8'))!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');
 let fd,owned=false;try{fd=fs.openSync(backup,'wx');owned=true;fs.writeFileSync(fd,original);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;owned=false;}
 finally{try{if(fd!==undefined)fs.closeSync(fd);}finally{if(owned&&fs.existsSync(backup))fs.unlinkSync(backup);}}
}
class Store{

 constructor(root,{database=null,collectionId='example-work'}={}){this.root=path.resolve(root);this.file=path.join(this.root,FILE);this.base=BASE;this.database=database;this.collectionId=collectionId;}

 revision(){if(this.database)return this.read().revision;safe(this.file);if(!fs.existsSync(this.file))return 'new';const stat=fs.statSync(this.file);if(!stat.isFile()||stat.size>M.MAX_BYTES)throw Error('集合世界书文件异常，原件已保留');return M.hash(fs.readFileSync(this.file,'utf8'));}

 read(){
  if(this.database){const row=this.database.readCollectionWorkspace(this.collectionId);if(!row)return {workspace:M.empty(BASE),revision:'new'};const raw=JSON.stringify(row.workspace,null,2)+'\n';return {workspace:M.validate(row.workspace),revision:M.hash(raw)};}
  safe(this.file);if(!fs.existsSync(this.file))return {workspace:M.empty(BASE),revision:'new'};const stat=fs.statSync(this.file);if(!stat.isFile()||stat.size>M.MAX_BYTES)throw Error('集合世界书文件异常，原件已保留');

  const raw=fs.readFileSync(this.file,'utf8');if(Buffer.byteLength(raw)>M.MAX_BYTES)throw Error('集合世界书文件异常，原件已保留');const revision=M.hash(raw);

  try{return {workspace:M.validate(JSON.parse(raw)),revision};}catch{throw Error('集合世界书读取失败，原件已保留，请从集合备份恢复');}}

 view(options={}){try{const r=this.read();return {...M.publicView(BASE,r.workspace,options),revision:r.revision,recovery:false};}catch(e){return {...M.publicView(BASE,M.empty(BASE),options),rows:[],revision:(()=>{try{return this.revision();}catch{return 'unavailable';}})(),recovery:true,errorNote:e.message};}}
 save(value,revision,baseVersion,{restore=false}={}){
  requireAvailable();
  if(baseVersion!==BASE.version)throw Error('基础版本已变化，请重新载入');const workspace=M.validate(value);M.effective(BASE,workspace);workspace.baseVersion=BASE.version;
  const raw=JSON.stringify(workspace,null,2)+'\n';if(Buffer.byteLength(raw)>M.MAX_BYTES)throw Error('集合资料超过1 MB');
  if(this.database){const current=this.read();if(current.revision!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');this.database.transaction(()=>this.database.writeCollectionWorkspace(this.collectionId,workspace));return {workspace,revision:M.hash(raw)};}

  safe(this.file);fs.mkdirSync(this.root,{recursive:true});safe(this.file+'.lock');let release,temp;
  try{release=require('./platform/profile-index-lock.cjs').acquire(this.file+'.lock',{label:'集合世界书'});}catch{throw Error('集合世界书正在保存或有遗留锁，请检查后重试');}
  try{if(this.revision()!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');if(!restore)this.read();
   if(revision!=='new'){const backup=this.file+'.before-save.'+revision+'.bak';backupOriginal(this.file,backup,revision);}
   const candidate=this.file+'.'+crypto.randomUUID()+'.tmp';const out=fs.openSync(candidate,'wx');temp=candidate;try{fs.writeFileSync(out,raw);fs.fsyncSync(out);}finally{fs.closeSync(out);}if(this.revision()!==revision)throw Error('集合世界书已在其他位置修改，请重新载入');release.verify();fs.renameSync(temp,this.file);temp=null;
   return {workspace,revision:M.hash(raw)};
  }finally{try{if(temp&&fs.existsSync(temp))fs.unlinkSync(temp);}finally{release();}}}
 mutate(action,input,revision,baseVersion){requireAvailable();const value=M.mutate(BASE,this.read().workspace,action,input);return this.save(value,revision,baseVersion);}
 snapshot(groupId){if(!available)return null;try{const current=this.read();return {format:'pet-collection-worldbook-snapshot',groupId,member:groupId===M.GROUP,...current};}catch{return {format:'pet-collection-worldbook-snapshot',groupId,member:groupId===M.GROUP,workspace:{...M.empty(BASE),enabled:false},revision:'unavailable',warning:'集合世界书读取失败，本次未采用共享资料'};}}
 sources(id,{spoilers=false}={}){requireAvailable();const row=M.effective(BASE,this.read().workspace).find(e=>e.id===id&&(spoilers||!e.spoiler));if(!row)throw Error('当前显示范围内没有此条目');return {sources:row.sourceIds.map(id=>structuredClone(approved.sources[id])),note:'来源位置沿用审核版记录。完整调用与剧情触发条件仍待还原。'};}
 backup(){requireAvailable();return M.exportWorkspace(this.read().workspace);}
 restore(raw,revision,baseVersion){return this.save(M.importWorkspace(raw),revision,baseVersion,{restore:true});}
}
function select(snapshot,personalBook,text,spoilers){
 if(!snapshot)return require('./worldbook.cjs').select(personalBook,text);
 const personal=personalBook||require('./worldbook.cjs').empty('unknown');
 const result=M.preview(BASE,snapshot.workspace,{characterId:personal.characterId,personalBook:personal,text,budget:personal.budget,member:snapshot.member,spoilers:spoilers??snapshot.workspace.spoilers},snapshot.revision);
 return {...result,entries:result.rows,warnings:[...result.warnings,...(snapshot.warning?[snapshot.warning]:[])]};
}
module.exports={Store,FILE,BASE,available,select,safe,Model:M};
