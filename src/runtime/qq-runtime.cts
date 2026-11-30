// @ts-nocheck — Existing JavaScript contracts need explicit types.
const crypto=require('node:crypto'),OneBot=require('./onebot.cjs'),Events=require('./important-events.cjs'),Sentences=require('./sentence-output.js');
class QQRuntime{
  constructor(companion,{chat,generate,canGenerate=()=>true,available=()=>true,canSend,onJournal=()=>{},onStop=()=>{},claimConnection=()=>()=>{},random=Math.random,clock=Date.now,timers={setTimeout,clearTimeout}}={}){this.c=companion;this.claimConnection=claimConnection;this.chat=chat;this.generate=generate;this.canGenerate=canGenerate;this.available=available;this.canSend=canSend||(()=>this.available());this.onJournal=onJournal;this.random=random;this.now=clock;this.timers=timers;this.sendTimer=null;this.onStop=onStop;this.connected=false;this.error='';this.processing=false;this.flushing=false;this.version=0;this.nextCheck=0;this.controllers=new Set();this.wakePending=false;this.healthTask=null;this.flushTask=null;this.pending=new Set();this.stopError=false;this.proactivePending=new Set();}
  get paused(){return !!this._paused;}
  set paused(value){this._paused=!!value;if(value)this.cancelSendTimer();else this.wake();}
  cancelSendTimer(){if(this.sendTimer!==null)this.timers.clearTimeout(this.sendTimer);this.sendTimer=null;}
  scheduleSend(at){this.cancelSendTimer();this.sendTimer=this.timers.setTimeout(()=>{this.sendTimer=null;if(this.sendReady())this.wake();},Math.max(1,at-this.now()));this.sendTimer?.unref?.();}
  get data(){return this.c.store.data;}
  bound(q=this.data.qq){return !!q.player&&!!q.self&&q.binding===OneBot.fingerprint(q,this.c.secrets.get('qq'),this.c.secrets.get('qq-events'));}
  summary(){return {connected:this.connected,error:this.error,listening:!!this.receiver?.server,bound:!!this.bound(),hasToken:!!this.c.secrets.get('qq'),hasEventSecret:!!this.c.secrets.get('qq-events'),eventUrl:'http://127.0.0.1:'+(this.data.qq.eventPort||3001)+'/onebot/events'};}
  track(promise){const task=Promise.resolve(promise);this.pending.add(task);task.then(()=>this.pending.delete(task),()=>this.pending.delete(task));return task;}
  async drain(){while(this.pending.size)await Promise.allSettled([...this.pending]);if(this.stopError)throw Error('事件监听释放失败');}
  request(name,body,externalSignal){
    if(this.c.stopped)return Promise.reject(Error('角色连接已停止'));
    const controller=new AbortController(),version=this.version;this.controllers.add(controller);
    return this.track((async()=>{try{const result=await OneBot.action(this.data.qq,this.c.secrets.get('qq'),name,body,externalSignal?AbortSignal.any([externalSignal,controller.signal]):controller.signal);if(controller.signal.aborted||version!==this.version||this.c.stopped)throw Error('角色连接已停止');return result;}finally{this.controllers.delete(controller);}})());
  }
  async drainProactive(){await Promise.allSettled([...this.proactivePending]);}
  proactiveRequest(body){const provider=this.c.proactiveService();const task=this.request('send_private_msg',body,provider?.sendSignal(this.c));this.proactivePending.add(task);task.then(()=>this.proactivePending.delete(task),()=>this.proactivePending.delete(task));return task;}
  stop(){
    this.cancelSendTimer();this.onStop();this.version++;const receiver=this.receiver,releaseConnection=this.releaseConnection;this.receiver=null;this.releaseConnection=null;
    this.connected=false;this.nextCheck=0;this.c.cancel('proactive');for(const controller of this.controllers)controller.abort();
    const closing=receiver?Promise.resolve().then(()=>receiver.stop()).then(()=>releaseConnection?.()).catch(()=>{this.stopError=true;}):Promise.resolve().then(()=>releaseConnection?.());
    this.receiverClosing=Promise.allSettled([this.receiverClosing,closing]).then(()=>{});return this.track(this.receiverClosing);
  }
  sendReady(){return !this.c.stopped&&!this.c.store.fatal&&!this.paused&&this.canSend()&&this.data.qq.enabled&&this.bound();}
  wake(){
    if(this.wakePending||this.c.stopped)return;this.wakePending=true;const version=this.version;
    queueMicrotask(()=>{
      this.wakePending=false;
      if(this.c.stopped||this.c.store.fatal||this.paused||!this.data.qq.enabled||!this.bound())return;
      // Generate and deliver independently: a later model request must not hold a finished reply.
      void this.pump().catch(()=>{if(this.c.stopped||version!==this.version)return;this.error='接收队列保存失败，已保留现有记录';this.c.onChange();});
      void this.flush().catch(()=>{if(this.c.stopped||version!==this.version)return;this.error='发送队列保存失败，请检查磁盘空间';this.c.onChange();});
    });
  }
  start(){return this.track(this.startReceiver());}
  async startReceiver(){const closing=this.stop(),version=this.version;await closing;if(this.c.stopped||version!==this.version||this.c.store.fatal||!this.data.qq.enabled||!this.bound())return;try{this.releaseConnection=this.claimConnection(this.data.qq);}catch(error){this.error=error.message;this.c.onChange();return;}const receiver=new OneBot.Receiver({secret:this.c.secrets.get('qq-events'),onEvent:e=>{if(version!==this.version)throw new Error('绑定已更改');return this.receive(e);},onError:e=>{if(version!==this.version||this.c.stopped)return;this.error=e;this.c.onChange();}});this.receiver=receiver;try{await receiver.start(this.data.qq.eventPort);if(version!==this.version)await receiver.stop();else{this.error='';this.nextCheck=0;this.wake();}}catch{await receiver.stop();if(version===this.version){this.releaseConnection?.();this.releaseConnection=null;this.receiver=null;this.error='事件端口无法监听，请检查端口占用';}}if(version===this.version&&!this.c.stopped)this.c.onChange();}
  async command(command,input={}){
    if(this.c.stopped)throw Error('角色连接已停止');
    if(command==='qq:disable'){this.stop();this.c.change(d=>{d.qq.enabled=false;d.qq.proactive=false;});return this.c.view();}
    if(command==='qq:save'){
      const old=this.data.qq,q=OneBot.config(input,old),token=input.clearToken?'':String(input.token||this.c.secrets.get('qq')),secret=input.clearSecret?'':String(input.eventSecret||this.c.secrets.get('qq-events'));
      if(token.length>4000||secret.length>4000||/[\r\n]/.test(token)||/[\r\n]/.test(secret))throw new Error('桥接密钥格式无效');
      if(this.c.secrets.get('qq')&&!input.token&&!input.clearToken&&new URL(q.baseUrl).origin!==new URL(old.baseUrl).origin)throw new Error('桥接域名更换，请重新输入或清除访问令牌');
      if(q.binding!==OneBot.fingerprint(q,token,secret)){q.binding='';q.self='';q.enabled=false;q.proactive=false;}
      if(q.enabled&&(!q.player||!q.self||!secret))throw new Error('请先测试连接并确认绑定玩家');
      const oldToken=this.c.secrets.get('qq'),oldSecret=this.c.secrets.get('qq-events');this.stop();
      try{this.c.secrets.set('qq',token);this.c.secrets.set('qq-events',secret);this.c.change(d=>{d.qq=q;if(!old.proactive&&q.proactive)d.proactive.next=this.next(this.now(),q);});}catch(e){this.c.secrets.set('qq',oldToken);this.c.secrets.set('qq-events',oldSecret);throw e;}
      this.proof=null;await this.start();return this.c.view();
    }
    if(command==='qq:test'){
      const q=this.data.qq;if(!q.player)throw new Error('请先保存玩家 QQ 账号');if(!this.c.secrets.get('qq-events'))throw new Error('请先保存事件签名密钥');
      const version=this.version,result=await this.request('get_login_info',{});if(version!==this.version)throw new Error('设置已更改，请重新测试');if(result.self===q.player)throw new Error('桌宠小号不能与玩家账号相同');
      this.proof={...result,expires:this.now()+300000,binding:OneBot.fingerprint({...q,self:result.self},this.c.secrets.get('qq'),this.c.secrets.get('qq-events'))};return result;
    }
    if(command==='qq:bind'){
      const proof=this.proof;if(!input.confirmed||!proof||proof.expires<this.now()||input.self!==proof.self||proof.binding!==OneBot.fingerprint({...this.data.qq,self:proof.self},this.c.secrets.get('qq'),this.c.secrets.get('qq-events')))throw new Error('请先测试连接并核对两个 QQ 账号');
      this.c.change(d=>{d.qq.self=proof.self;d.qq.binding=proof.binding;d.qq.enabled=true;d.proactive.next=this.next(this.now(),d.qq);});this.proof=null;await this.start();return this.c.view();
    }
    if(command==='qq:retry'){
      const item=this.data.outbox.find(x=>x.id===input.id);if(!item||!['failed','uncertain'].includes(item.status)||!input.confirmed)throw new Error('请先核对未送达，再明确重试');if(item.expires<this.now()||item.player!==this.data.qq.player||item.binding!==this.data.qq.binding)throw new Error('消息已过期或绑定已改变，不能重发');this.c.change(d=>{const row=d.outbox.find(x=>x.id===item.id);row.status='pending';row.error='';});this.nextCheck=0;this.wake();return this.c.view();
    }
    throw new Error('未知 QQ 操作');
  }
  next(now,q=this.data.qq){return now+((q.minHours||2)+this.random()*((q.maxHours||6)-(q.minHours||2)))*3600000;}
  async receive(event){
    if(this.c.stopped||!this.data.qq.enabled||!this.bound())return;if(this.paused)throw new Error('系统暂停');const row=OneBot.privateMessage(event,this.data.qq,this.now());if(!row||this.data.qqSeen.includes(row.id))return;
    this.c.change(d=>{if(d.qqInbox.filter(x=>x.status==='pending'||x.status==='generating').length>=20)throw new Error('待处理私聊队列已满');d.qqSeen.push(row.id);d.qqSeen=d.qqSeen.slice(-5000);d.qqInbox=d.qqInbox.filter(x=>['pending','generating'].includes(x.status)).concat(d.qqInbox.filter(x=>!['pending','generating'].includes(x.status)).slice(-79));d.qqInbox.push({...row,status:'pending',binding:d.qq.binding});d.proactive.lastChat=this.now();});
    this.c.noteUser(this.now());
    try{this.onJournal({id:row.id,text:row.text,time:row.time,role:row.role,channel:'qq',kind:'chat',context:{channel:'qq',source:'qq-incoming'}});}catch{}this.wake();
  }
  pump(){return this.track(this.runPump());}
  async runPump(){
    if(this.processing||this.c.stopped||this.c.store.fatal||this.paused||!this.chat||!this.available()||!this.data.qq.enabled||!this.bound())return;this.processing=true;const version=this.version;
    try{while(this.available()&&this.data.qq.enabled&&version===this.version){const item=this.data.qqInbox.find(x=>x.status==='pending');if(!item)break;
      if(item.binding!==this.data.qq.binding||item.time<this.now()-86400000){this.c.change(d=>{const row=d.qqInbox.find(x=>x.id===item.id);row.status='expired';row.media=[];});continue;}
      this.c.change(d=>d.qqInbox.find(x=>x.id===item.id).status='generating');
      try{const result=await this.chat(item.text,{channel:'qq',id:item.id,time:item.time,media:item.media||[],semantic:item.semantic??true,omitted:item.omitted||0});if(!result?.ok)throw new Error(result?.error||'对话失败');if(version!==this.version)throw new Error('QQ 已停用或绑定已更改');this.enqueue({id:result.id||crypto.randomUUID(),text:result.text,spokenText:result.spokenText,kind:'reply',sourceId:item.id,split:!result.localOnly});this.c.change(d=>{const row=d.qqInbox.find(x=>x.id===item.id);row.status='done';row.media=[];row.notice=result.notice||'';});}
      catch(error){if(version!==this.version||this.c.stopped)return;this.c.change(d=>{const row=d.qqInbox.find(x=>x.id===item.id);row.status='failed';row.media=[];row.error=String(error.message).slice(0,160);});}
    }}finally{this.processing=false;}void this.flush().catch(()=>{if(this.c.stopped||version!==this.version)return;this.error='发送队列保存失败，请检查磁盘空间';this.c.onChange();});
  }
  enqueue({id=crypto.randomUUID(),text,spokenText=text,kind='event',sourceId='',now=this.now(),split=true}){
    if(typeof text!=='string'||!text.trim()||text.length>require('./reply-text.cjs').MAX_RECORD)throw new Error('发送文字无效');if(!this.bound())throw new Error('QQ 尚未绑定');
    const spoken=typeof spokenText==='string'&&text.startsWith(spokenText)?spokenText:text;
    const parts=split?Sentences.split(spoken):[{text,start:0,end:text.length}];
    if(split&&spoken.length<text.length){const suffix=text.slice(spoken.length),notice=suffix.trim();if(notice){const start=spoken.length+suffix.indexOf(notice);parts.push({text:notice,start,end:start+notice.length});}}
    if(!parts.length)throw new Error('发送文字无效');
    this.c.change(d=>{if(d.outbox.some(x=>x.id===id))return;if(d.outbox.length>=1000){const victim=d.outbox.findIndex(x=>['sent','expired'].includes(x.status));if(victim<0)throw new Error('QQ 发送记录已满，请核对未完成项');d.outbox.splice(victim,1);}d.outbox.push({id,text,parts,partIndex:0,nextSendAt:0,kind,sourceId,player:d.qq.player,binding:d.qq.binding,created:now,expires:now+(kind==='proactive'?1800000:86400000),status:'pending'});});this.wake();return id;
  }
  async health(now=this.now()){
    const version=this.version;
    if(this.healthTask?.version===version)return this.healthTask.promise;
    if(now<this.nextCheck)return;
    const task={version};this.healthTask=task;
    task.promise=Promise.resolve().then(async()=>{
      try{if(version!==this.version||!this.sendReady())return;const result=await this.request('get_login_info',{});if(version!==this.version)return;this.connected=result.self===this.data.qq.self;this.error=this.connected?'':'桥接登录账号与绑定小号不符';}
      catch{if(version!==this.version)return;this.connected=false;this.error='桥接连接失败，已暂停发送';}
      finally{if(this.healthTask===task)this.healthTask=null;}
      this.nextCheck=this.now()+(this.connected?60000:5000);this.c.onChange();
    });
    return this.track(task.promise);
  }
  flush(){
    if(this.flushTask)return this.flushTask;
    this.cancelSendTimer();
    if(!this.sendReady()||!this.data.outbox.some(x=>x.status==='pending'))return Promise.resolve();
    this.flushing=true;const version=this.version;
    this.flushTask=Promise.resolve().then(async()=>{
      if(version!==this.version||!this.sendReady())return;
      await this.health();if(version!==this.version||!this.connected||!this.sendReady())return;
      // Read the live queue after each send, including replies enqueued while a request was in flight.
      while(version===this.version&&this.sendReady()){
      const proactive=this.c.proactiveService();let item=this.data.outbox.find(x=>['pending','sending','failed','uncertain'].includes(x.status)&&(x.kind!=='event'||!this.c.remindersManaged||this.c.reminderService())&&(x.kind!=='proactive'||!this.c.proactiveManaged||proactive&&this.data.proactive.task?.id===x.id&&['sending','queued'].includes(this.data.proactive.task.status)));if(!item)break;const now=this.now();
      if(item.expires<now||item.binding!==this.data.qq.binding||item.player!==this.data.qq.player||item.kind==='proactive'&&(Events.quiet(now,this.data.qq.quietStart,this.data.qq.quietEnd)||now-this.data.proactive.lastChat<1800000)){this.c.change(d=>d.outbox.find(x=>x.id===item.id).status='expired');continue;}
      if(item.status!=='pending')break;
      if(item.nextSendAt>now){this.scheduleSend(item.nextSendAt);break;}
      if(!item.parts){this.c.change(d=>{const row=d.outbox.find(x=>x.id===item.id);const parts=Sentences.split(row.text);row.parts=parts.length?parts:[{text:row.text,start:0,end:row.text.length}];row.partIndex=0;row.nextSendAt=0;});item=this.data.outbox.find(x=>x.id===item.id);}
      const index=item.partIndex,part=item.parts[index];
      this.c.change(d=>{const row=d.outbox.find(x=>x.id===item.id);row.status='sending';row.attempted=now;});
      try{const body={user_id:Number(item.player),message:[{type:'text',data:{text:part.text}}],auto_escape:true},result=await (item.kind==='proactive'&&this.c.proactiveManaged?this.proactiveRequest(body):this.request('send_private_msg',body));if(item.kind==='proactive'&&this.c.proactiveManaged&&(proactive!==this.c.proactiveService()||this.data.proactive.task?.status!=='queued'))return;if(version!==this.version||this.c.stopped)return;this.c.change(d=>{const row=d.outbox.find(x=>x.id===item.id);row.parts[index].messageId=result.messageId;row.parts[index].sentAt=this.now();row.partIndex=index+1;row.status=row.partIndex===row.parts.length?'sent':'pending';row.nextSendAt=row.status==='pending'?this.now()+Sentences.qqDelay(part.text):0;row.messageId=result.messageId;row.sentAt=this.now();});}
      catch(error){if(item.kind==='proactive'&&this.c.proactiveManaged&&(proactive!==this.c.proactiveService()||!['sending','queued'].includes(this.data.proactive.task?.status)))return;if(version!==this.version||this.c.stopped)return;this.connected=false;this.nextCheck=this.now()+5000;this.error='发送未完成，请查看发送记录';this.c.change(d=>{const row=d.outbox.find(x=>x.id===item.id);row.status=error.definitive?'failed':'uncertain';row.error=String(error.message).slice(0,160);});break;}
      if(version!==this.version||this.c.stopped)return;
      if(index+1===item.parts.length&&item.kind==='proactive'&&this.c.proactiveManaged)proactive?.receipt(this.c,item.id,'done',this.now());
      if(index+1===item.parts.length)try{this.onJournal({id:item.id,time:this.now(),role:'assistant',text:item.text,kind:item.kind==='reply'?'chat':'event',context:{channel:'qq',source:'qq-'+item.kind}});}catch{}
      }
    }).finally(()=>{this.flushTask=null;this.flushing=false;if(version===this.version&&!this.c.stopped)this.c.onChange();});
    return this.track(this.flushTask);
  }
  async tick(now=this.now()){
    if(!this.sendReady())return;
    await this.health(now);if(!this.connected)return;this.wake();await this.flush();
    if(this.c.proactiveManaged){await this.c.proactiveService()?.tick(this.c,now);return;}
    const q=this.data.qq,p=this.data.proactive,day=Events.day(now);
    if(!q.proactive||this.processing||!this.generate||!this.canGenerate()||!this.available()||Events.quiet(now,q.quietStart,q.quietEnd)||now-p.lastChat<1800000||this.data.qqInbox.some(x=>['pending','generating'].includes(x.status))||this.data.outbox.some(x=>x.kind==='proactive'&&x.status==='pending'))return;
    if(!p.next){this.c.change(d=>d.proactive.next=this.next(now));return;}if(now<p.next||(p.day===day&&p.attempts>=3)||this.c.jobs.has('proactive'))return;
    const version=this.version,lastChat=p.lastChat;
    this.c.change(d=>{if(d.proactive.day!==day){d.proactive.day=day;d.proactive.attempts=0;}d.proactive.attempts++;d.proactive.next=this.next(now);});
    try{const text=await this.c.job('proactive',signal=>this.generate(signal));if(!text||version!==this.version||!this.available()||!this.data.qq.proactive||this.data.proactive.lastChat!==lastChat||Events.quiet(this.now(),q.quietStart,q.quietEnd))return;this.enqueue({text,kind:'proactive',now:this.now()});await this.flush(this.now());}catch{}
  }
}
module.exports={QQRuntime};
