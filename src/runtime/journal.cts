// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {createReadStream}=require('node:fs');
const {createInterface}=require('node:readline');
const kinds=new Set(['chat','interaction','event']);
const dayOf=time=>{const d=new Date(time);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const validDay=x=>x==='legacy'||/^\d{4}-\d{2}-\d{2}$/.test(x);
function clean(row){
  if(!row||typeof row.id!=='string'||row.id.length>160||!kinds.has(row.kind)||!['user','assistant','event'].includes(row.role)||typeof row.text!=='string'||!row.text.trim()||row.text.length>40000)return null;
  const out={id:row.id,time:Number.isFinite(row.time)?row.time:null,kind:row.kind,role:row.role,text:row.text};
  if(row.context){out.context={};for(const k of ['channel','outfit','pose','scene','part','affectionTier','relationship','source','libraryCategory','libraryId','canonStatus','canonReason','canonSourceIds','moodOriginal','moodFinal','moodFallback','moodReason','moodEvent','moodPlayback','moodExpressions','moodResponse','moodError'])if(typeof row.context[k]==='string')out.context[k]=row.context[k].slice(0,k==='canonSourceIds'?1600:['moodOriginal','moodFinal','moodExpressions','moodResponse'].includes(k)?400:160);}
  return out;
}
// Reverse UTF-8 lines by byte boundaries; never load a day's entire log to paginate.
async function* reverseRows(file,before=Infinity){
  const h=await fs.open(file,'r');
  try{
    let end=Math.min((await h.stat()).size,before),pos=end,tail=Buffer.alloc(0);
    while(pos>0){const start=Math.max(0,pos-65536),buf=Buffer.alloc(pos-start);await h.read(buf,0,buf.length,start);const block=Buffer.concat([buf,tail]);let right=block.length;
      for(let i=block.length-1;i>=0;i--)if(block[i]===10){const line=block.subarray(i+1,right);if(line.length){try{const record=clean(JSON.parse(line.toString('utf8')));if(record)yield {record,offset:start+i+1};}catch{}}right=i;}
      tail=block.subarray(0,right);pos=start;
    }
    if(tail.length)try{const record=clean(JSON.parse(tail.toString('utf8')));if(record)yield {record,offset:0};}catch{}
  }finally{await h.close();}
}
class Journal{
  constructor(root,{onChange=()=>{},onError=()=>{}}={}){this.root=root;this.onChange=onChange;this.onError=onError;this.queue=Promise.resolve();this.ids=new Set();this.prepared=new Set();this.pending=new Map();this.revision=0;this.error='';}
  async prepare(day){
    const file=path.join(this.root,day+'.jsonl');if(this.prepared.has(day))return file;
    await fs.mkdir(this.root,{recursive:true});
    try{const h=await fs.open(file,'r+');try{const {size}=await h.stat();if(size){const count=Math.min(size,512000),b=Buffer.alloc(count);await h.read(b,0,count,size-count);if(b.at(-1)!==10){const at=b.lastIndexOf(10),tail=b.subarray(at+1);try{JSON.parse(tail.toString('utf8'));await h.write(Buffer.from('\n'),0,1,size);}catch{await fs.writeFile(file+'.damaged-'+Date.now(),tail);await h.truncate(size-count+at+1);}}}}finally{await h.close();}}catch(e){if(e.code!=='ENOENT')throw e;}
    // Read IDs once per day (and again after a failed append). A rejected write
    // may already have written complete lines before failing or a partial tail.
    try{for await(const {record}of reverseRows(file))this.ids.add(record.id);}catch(e){if(e.code!=='ENOENT')throw e;}
    this.prepared.add(day);return file;
  }
  enqueue(fn){const task=this.queue.then(fn);this.queue=task.catch(()=>{this.error='手记读写失败，请检查磁盘空间或文件权限后重试。';this.onError(this.error);});return task;}
  clearKind(kind){
    if(!kinds.has(kind))return Promise.reject(new Error('无效的记录类型'));
    return this.enqueue(async()=>{
      let names;try{names=await fs.readdir(this.root);}catch(error){if(error.code==='ENOENT')names=[];else throw error;}
      let removed=0;
      try{
        for(const name of names.filter(n=>/^(?:\d{4}-\d{2}-\d{2}|legacy)\.jsonl(?:\.bak)?$/.test(n))){
          const file=path.join(this.root,name),temp=file+'.cleaning';
          let output,input,lines;
          try{
            output=await fs.open(temp,'w');
            input=createReadStream(file,{encoding:'utf8'});lines=createInterface({input,crlfDelay:Infinity});
            for await(const line of lines){
              if(!line.trim())continue;
              // Abort rather than silently discard damaged or unrecognized records.
              const row=JSON.parse(line);
              if(row.kind===kind){removed++;continue;}
              await output.write(line+'\n');
            }
            await output.close();output=null;await fs.rename(temp,file);
          }finally{lines?.close();input?.destroy();await output?.close();await fs.rm(temp,{force:true});}
        }
        // Explicit deletion also forgets unsaved rows; a later flush must not
        // resurrect chat the user has just cleared.
        for(const [id,row]of this.pending)if(row.kind===kind){this.pending.delete(id);removed++;}
        if(!this.pending.size)this.error='';return {removed};
      }finally{
        // Even a partial failure invalidates readers' byte-offset cursors.
        this.ids.clear();this.prepared.clear();this.revision++;this.onChange(this.revision);
      }
    });
  }
  append(rows){
    const records=(Array.isArray(rows)?rows:[rows]).map(clean).filter(Boolean);
    return this.enqueue(async()=>{
      for(const r of records)if(!this.pending.has(r.id))this.pending.set(r.id,r);
      return this.writePending();
    });
  }
  async writePending(){
    const groups=new Map();for(const r of this.pending.values()){const day=r.time===null?'legacy':dayOf(r.time);if(!groups.has(day))groups.set(day,[]);groups.get(day).push(r);}
    let changed=false;
    try{for(const [day,group]of groups){
      try{
        const file=await this.prepare(day),fresh=group.filter(r=>!this.ids.has(r.id));
        if(fresh.length){await fs.appendFile(file,fresh.map(r=>JSON.stringify(r)+'\n').join(''),'utf8');changed=true;}
        for(const r of group){this.ids.add(r.id);this.pending.delete(r.id);}
      }catch(error){this.prepared.delete(day);throw error;}
    }this.error='';return changed;}
    finally{if(changed){this.revision++;this.onChange(this.revision);}}
  }
  async migrate(state){
    await fs.mkdir(this.root,{recursive:true});const marker=path.join(this.root,'migration-v1.json');
    try{await fs.access(marker);return;}catch{}
    try{for await(const {record}of reverseRows(path.join(this.root,'legacy.jsonl')))this.ids.add(record.id);}catch(e){if(e.code!=='ENOENT')throw e;}
    const hash=x=>crypto.createHash('sha256').update(x).digest('hex').slice(0,24);
    const rows=(state.history||[]).map((m,i)=>({id:'legacy-chat-'+hash(i+'|'+m.role+'|'+m.content),time:null,kind:'chat',role:m.role,text:m.content}));
    for(const e of state.events||[])rows.push({id:'event-'+hash(e.id+'|'+e.time),time:e.time,kind:'event',role:'event',text:e.text});
    // Existing timed events may have been written before an interrupted migration.
    for(const day of new Set(rows.filter(r=>r.time!==null).map(r=>dayOf(r.time))))try{for await(const {record}of reverseRows(path.join(this.root,day+'.jsonl')))this.ids.add(record.id);}catch(e){if(e.code!=='ENOENT')throw e;}
    await this.append(rows);await fs.writeFile(marker+'.tmp',JSON.stringify({version:1}));await fs.rename(marker+'.tmp',marker);
  }
  async list(input={}){
    await this.queue;const kind=kinds.has(input.kind)?input.kind:'all',date=typeof input.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(input.date)?input.date:'';
    const limit=Math.max(1,Math.min(50,Math.floor(Number(input.limit)||50)));
    const cursor=input.cursor&&validDay(input.cursor.day)&&Number.isSafeInteger(input.cursor.offset)&&input.cursor.offset>=0?input.cursor:null;
    let days;try{days=(await fs.readdir(this.root)).filter(f=>/^(?:\d{4}-\d{2}-\d{2}|legacy)\.jsonl$/.test(f)).map(f=>f.slice(0,-6)).sort((a,b)=>a==='legacy'?1:b==='legacy'?-1:b.localeCompare(a));}catch(e){if(e.code==='ENOENT')return {items:[],cursor:null,revision:this.revision};throw e;}
    if(cursor){const i=days.indexOf(cursor.day);if(i<0)return {items:[],cursor:null,revision:this.revision};days=days.slice(i);}
    const items=[];let next=null;
    for(const day of days){if(date&&day!==date&&day!=='legacy')continue;
      for await(const {record,offset}of reverseRows(path.join(this.root,day+'.jsonl'),cursor?.day===day?cursor.offset:Infinity)){
        if(kind!=='all'&&record.kind!==kind||date&&(record.time===null||dayOf(record.time)!==date))continue;
        if(items.length===limit)return {items,cursor:next,revision:this.revision};items.push(record);next={day,offset};
      }
    }
    return {items,cursor:null,revision:this.revision};
  }
  flush(){
    // Preserve the existing resolving flush/error-field contract. Failed rows
    // remain in memory until a successful append/flush or explicit deletion.
    this.enqueue(()=>this.pending.size?this.writePending():undefined).catch(()=>{});return this.queue;
  }
}
module.exports={Journal,dayOf};
