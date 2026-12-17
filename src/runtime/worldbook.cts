// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {FORMAT,VERSION,FILE,MAX_BYTES,MAX_ENTRIES,empty,validate,select}=require('./worldbook-rules.cjs');
const META_ID='__desket_worldbook_meta__';
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
class WorldbookStore{
  constructor(root,characterId,{database=null,profileId=null}={}){this.root=root;this.characterId=characterId;this.file=path.join(root,FILE);this.database=database;this.profileId=profileId;}
  read(){
    if(this.database&&this.profileId){
      const rows=this.database.listWorldbookEntries('character',this.characterId),meta=rows.find(row=>row.id===META_ID),entries=rows.filter(row=>row.id!==META_ID);
      const book=validate({format:FORMAT,version:VERSION,characterId:this.characterId,enabled:meta?.enabled!==false,budget:Number.isInteger(meta?.budget)?meta.budget:2400,entries},this.characterId);
      return {book,revision:rows.length?digest(Buffer.from(JSON.stringify(book,null,2)+'\n')):'new'};
    }
    return this.readFile();
  }
  readFile(){
    if(!fs.existsSync(this.file))return {book:empty(this.characterId),revision:'new'};
    if(fs.lstatSync(this.file).isSymbolicLink()||fs.statSync(this.file).size>MAX_BYTES)throw Error('世界书文件异常或超过1 MB，原文件未修改');
    const bytes=fs.readFileSync(this.file);
    try{return {book:validate(JSON.parse(bytes.toString('utf8')),this.characterId),revision:digest(bytes)};}
    catch{throw Error('世界书读取失败，请检查本角色的 worldbook.json；原文件未修改');}
  }
  snapshot(){try{return this.read().book;}catch{return {...empty(this.characterId),enabled:false};}}
  save(value,revision){
    const book=validate(value,this.characterId);
    const bytes=Buffer.from(JSON.stringify(book,null,2)+'\n');if(bytes.length>MAX_BYTES)throw Error('世界书总大小超过1 MB');
    if(this.database&&this.profileId){
      const current=this.read();if(revision!==current.revision)throw Error('世界书已在其他位置修改，请重新载入后再保存');
      this.database.transaction(()=>this.database.replaceWorldbookEntries('character',this.characterId,[{id:META_ID,title:'',content:'',enabled:book.enabled,budget:book.budget},...book.entries]));
      return {book,revision:digest(bytes)};
    }
    const safe=require('./platform/update-files.cjs').safe,lock=this.file+'.lock';safe(this.root,{missing:true,directory:true});fs.mkdirSync(this.root,{recursive:true});safe(this.file,{missing:true});safe(lock,{missing:true});let lockFd,temp,fd;
    try{lockFd=fs.openSync(lock,'wx');}catch(error){if(error.code==='EEXIST')throw Error('世界书正在保存或有遗留锁，请检查后重试');throw error;}
    try{const current=this.read();if(revision!==current.revision)throw Error('世界书已在其他位置修改，请重新载入后再保存');
      const candidate=this.file+'.tmp-'+crypto.randomUUID();fd=fs.openSync(candidate,'wx');temp=candidate;
      fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(temp,this.file);temp=undefined;return {book,revision:digest(bytes)};
    }finally{try{if(fd!==undefined)fs.closeSync(fd);}finally{try{if(temp&&fs.existsSync(temp))fs.unlinkSync(temp);}finally{try{fs.closeSync(lockFd);}finally{fs.unlinkSync(lock);}}}}
  }
}
module.exports={FORMAT,VERSION,FILE,MAX_BYTES,MAX_ENTRIES,empty,validate,select,WorldbookStore};
