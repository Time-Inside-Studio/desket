const fs=require('node:fs'),path=require('node:path');
const C=require('./contracts.cjs'),{DIAGNOSTIC_DIRECTORY}=require('./data-policy.cjs');
type WriterLimits = { maxQueue:number; maxLineBytes:number; maxFileBytes:number; maxFiles:number };
type WriterEvent = { eventId:string; utcTime:string; code:string; module:string; level:string; status:string };
type QueueItem = { line:string; bytes:number; resolve:(persisted:boolean)=>void; priority:boolean; day:string };
type LogFile = { path:string; bytes:number; records:number; day:string };
type WriterStats = { state:'open'|'clearing'|'closing'|'closed'; accepted:number; persisted:number; dropped:number; rejected:number; writeFailures:number; queryFailures:number; clearFailures:number; closeFailures:number; evicted:number; cleared:number; lastErrorCode:string|null };
type WriterOptions = { root:string; runId:string; processBootId:string; io?:typeof fs.promises; validateRecord?:(row:unknown)=>boolean } & Partial<WriterLimits>;
function isLogEvent(row:unknown):row is WriterEvent{return C.is('logEvent',row);}
const limits={maxQueue:[1,4096,256],maxLineBytes:[512,65536,4096],maxFileBytes:[1024,16*1024*1024,1024*1024],maxFiles:[1,16,3]};
class JsonlWriter{
  #io:typeof fs.promises;#directory:string;#validate:(row:unknown)=>boolean;#queue:QueueItem[]=[];#draining:Promise<void>|null=null;#handle:Awaited<ReturnType<typeof fs.promises.open>>|null=null;#files:LogFile[]=[];#ordinal=0;#initialized=false;#closePromise:Promise<unknown>|null=null;
  maxQueue:number;maxLineBytes:number;maxFileBytes:number;maxFiles:number;stats:WriterStats;
  constructor({root,runId,processBootId,io=fs.promises,validateRecord,...options}:WriterOptions){
    if(typeof root!=='string'||!path.isAbsolute(root))throw Error('Explicit absolute log root required');
    C.assert('uuid',runId);C.assert('uuid',processBootId);
    this.#io=io;this.#directory=path.join(root,DIAGNOSTIC_DIRECTORY,runId+'-'+processBootId);
    this.#validate=validateRecord||((row)=>{
      if(!isLogEvent(row))return false;
      const [module,level,status]=C.logCatalog[row.code];
      return row.module===module&&row.level===level&&row.status===status&&Number.isFinite(Date.parse(row.utcTime));
    });
    for(const [key,[min,max,fallback]] of Object.entries(limits)){
      const value=options[key]??fallback;if(!Number.isInteger(value)||value<min||value>max)throw Error('Invalid writer limit');this[key]=value;
    }
    if(this.maxFileBytes<this.maxLineBytes)throw Error('File limit must fit a record');
    this.stats={state:'open',accepted:0,persisted:0,dropped:0,rejected:0,writeFailures:0,queryFailures:0,clearFailures:0,closeFailures:0,evicted:0,cleared:0,lastErrorCode:null};
  }
  health(){return {...this.stats,pending:this.#queue.length};}
  #error(kind,error){this.stats[kind]++;this.stats.lastErrorCode=['EACCES','EPERM','ENOSPC','EIO','ENOENT','EEXIST'].includes(error?.code)?error.code:'IO_ERROR';}
  enqueue(event:WriterEvent,{priority=false}:{priority?:boolean}={}){
    if(this.stats.state!=='open'){this.stats.rejected++;return {status:'closed',persisted:Promise.resolve(false)};}
    const line=JSON.stringify(event)+'\n',bytes=Buffer.byteLength(line);
    if(bytes>this.maxLineBytes){this.stats.dropped++;return {status:'dropped',persisted:Promise.resolve(false)};}
    if(this.#queue.length>=this.maxQueue){
      let index=-1;if(priority)for(let cursor=this.#queue.length-1;cursor>0;cursor--)if(!this.#queue[cursor].priority){index=cursor;break;}
      if(index<0){this.stats.dropped++;return {status:'dropped',persisted:Promise.resolve(false)};}
      const [evicted]=this.#queue.splice(index,1);this.stats.dropped++;evicted.resolve(false);
    }
    const day=event.utcTime.slice(0,10);
    let resolve;const persisted=new Promise(done=>{resolve=done;});this.#queue.push({line,bytes,resolve,priority,day});this.stats.accepted++;this.#start();
    return {status:'queued',eventId:event.eventId,persisted};
  }
  #start(){if(!this.#draining)this.#draining=Promise.resolve().then(()=>this.#drain()).finally(()=>{this.#draining=null;if(this.#queue.length)this.#start();});}
  async #initialize(){
    if(this.#initialized)return;
    const parent=path.dirname(this.#directory);
    // Check existing ancestors before mkdir, and check again after creating them.
    // This is a host-owned directory boundary, not a hostile filesystem sandbox.
    const verify=async()=>{let cursor=parent;while(true){
      try{if((await this.#io.lstat(cursor)).isSymbolicLink())throw Object.assign(Error('Unsafe diagnostic root'),{code:'EPERM'});}catch(error){if(error.code!=='ENOENT')throw error;}
      const next=path.dirname(cursor);if(next===cursor)break;cursor=next;
    }};
    await verify();await this.#io.mkdir(parent,{recursive:true});await verify();
    await this.#io.mkdir(this.#directory);this.#initialized=true;
  }
  async #rotate(day){
    await this.#initialize();if(this.#handle){await this.#handle.close();this.#handle=null;}
    // Failure to reclaim an owned file stops this write, never widens the quota.
    while(this.#files.length>=this.maxFiles){const old=this.#files[0];await this.#io.unlink(old.path);this.#files.shift();this.stats.evicted+=old.records;}
    const file={path:path.join(this.#directory,String(this.#ordinal++)+'.jsonl'),bytes:0,records:0,day};
    this.#handle=await this.#io.open(file.path,'wx');this.#files.push(file);
  }
  async #drain(){
    while(this.#queue.length){const item=this.#queue[0];
      try{
        const current=this.#files.at(-1);
        if(!this.#handle||current.day!==item.day||current.bytes+item.bytes>this.maxFileBytes)await this.#rotate(item.day);
        await this.#handle.writeFile(item.line);this.#files.at(-1).bytes+=item.bytes;this.#files.at(-1).records++;this.stats.persisted++;item.resolve(true);
      }catch(error){
        this.#error('writeFailures',error);item.resolve(false);
        // A partial write has uncertain length. Never append another JSON line to it.
        if(this.#handle){try{await this.#handle.close();}catch(e){this.#error('closeFailures',e);}this.#handle=null;}
      }
      this.#queue.shift();
    }
  }
  async flush(){while(this.#draining)await this.#draining;return this.health();}
  async clear(){
    if(this.stats.state!=='open')return {ok:false,reasonCode:'closed'};
    this.stats.state='clearing';await this.flush();
    try{
      if(this.#handle){await this.#handle.close();this.#handle=null;}
      while(this.#files.length){await this.#io.unlink(this.#files[0].path);this.#files.shift();}
      this.stats.cleared++;return {ok:true};
    }catch(error){this.#error('clearFailures',error);return {ok:false,reasonCode:'io'};}
    finally{this.stats.state='open';}
  }
  close(){
    if(this.#closePromise)return this.#closePromise;
    // Public diagnostics host serializes clear and close; low-level callers retry.
    if(this.stats.state==='clearing')return Promise.resolve({ok:false,reasonCode:'clearing'});
    this.stats.state='closing';
    this.#closePromise=(async()=>{await this.flush();try{if(this.#handle)await this.#handle.close();}catch(error){this.#error('closeFailures',error);}finally{this.#handle=null;this.stats.state='closed';}return this.health();})();
    return this.#closePromise;
  }
  async read(){
    await this.flush();const events=[];let corrupt=0;
    for(const file of this.#files.slice())try{
      const stat=await this.#io.lstat(file.path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>this.maxFileBytes)throw Error('Invalid log file');
      for(const line of (await this.#io.readFile(file.path,'utf8')).split('\n').filter(Boolean)){
        try{
          const row=JSON.parse(line);if(!this.#validate(row))throw Error('Invalid record facts');
          events.push(row);
        }catch{corrupt++;}
      }
    }catch(error){this.#error('queryFailures',error);}
    return {events,corrupt,health:this.health()};
  }
}
module.exports={JsonlWriter};
