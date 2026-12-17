const crypto=require('node:crypto'),Events=require('../important-events.cjs');
function createProactiveRuntime({signal,clock=Date.now,random=Math.random}: {signal?:AbortSignal;clock?:()=>number;random?:()=>number}={}){
  let active=true;const contexts=new Map(),tasks=new Set();
  const live=c=>active&&!signal?.aborted&&!c.stopped&&c.proactiveService()===service;
  function entry(c){if(!contexts.has(c))contexts.set(c,{abort:new AbortController(),busy:false,recovered:false});return contexts.get(c);}
  const next=(c,now)=>now+(c.store.data.proactiveConfig.minHours+random()*(c.store.data.proactiveConfig.maxHours-c.store.data.proactiveConfig.minHours))*3600000;
  function track(c,run){const promise=Promise.resolve().then(run);tasks.add(promise);c.pendingJobs.add(promise);const finish=()=>{tasks.delete(promise);c.pendingJobs.delete(promise);};promise.then(finish,finish);return promise;}
  function cancel(c,reason='主动关心已取消'){
    const e=contexts.get(c);if(e){e.abort.abort();e.abort=new AbortController();}c.cancel('proactive');
    const t=c.store.data.proactive.task;
    if(t&&['generating','sending','queued'].includes(t.status))c.change(d=>{d.proactive.task.status=t.status==='sending'||d.outbox.some(row=>row.id===t.id&&row.status==='sending')?'uncertain':'expired';d.proactive.lastResult=reason;for(const row of d.outbox)if(row.kind==='proactive'&&row.id===t.id&&['pending','sending'].includes(row.status))row.status=row.status==='sending'?'uncertain':'expired';});
  }
  function noteUser(c,now=clock()){
    cancel(c,'用户已发来新消息');c.change(d=>{d.proactive.lastChat=now;d.proactive.unanswered=0;d.proactive.next=next(c,now);});
  }
  function recover(c,e,now){if(e.recovered)return;const t=c.store.data.proactive.task;
    c.change(d=>{if(t&&['generating','sending','queued'].includes(t.status)){d.proactive.task.status=t.status==='sending'||t.status==='queued'?'uncertain':'failed';d.proactive.lastResult='上次任务已中断，不自动重发';}if(!d.proactive.next||d.proactive.next<now)d.proactive.next=next(c,now);});e.recovered=true;
  }
  function reason(c,now=clock()){
    const d=c.store.data,q=d.proactiveConfig,p=d.proactive;
    if(!live(c))return '插件已停用';if(!q.enabled)return '自动关心未开启';if(c.getDialogue&&!c.getDialogue().enabled)return '角色对话插件已停用';if(!c.proactiveGenerate||!c.proactiveModelReady?.())return '请配置并启用聊天模型';
    if(Events.quiet(now,q.quietStart,q.quietEnd))return '免打扰时段';if(p.unanswered>=q.maxUnanswered)return '连续未回复已达上限';if(p.day===Events.day(now)&&p.attempts>=3)return '今日生成尝试已达上限';if(now-p.lastChat<1800000)return '最近聊天冷却中';
    if(c.proactiveBlocked?.(q.channel))return c.proactiveBlocked(q.channel);if(q.channel==='qq'&&(!c.qq?.sendReady()||!c.qq.connected))return 'QQ 未绑定或未连接';
    if(c.jobs.has('proactive'))return '正在处理主动关心';return '';
  }
  function receipt(c,id,status,now=clock()){
    if(!live(c)||c.store.data.proactive.task?.id!==id||!['sending','queued'].includes(c.store.data.proactive.task.status))return;
    c.change(d=>{d.proactive.task.status=status;d.proactive.lastResult=({done:'已送达，等待用户新消息',uncertain:'送达不明，不自动重发',failed:'投递失败',expired:'候选已过期'})[status]||status;if(status==='done'){d.proactive.unanswered++;d.proactive.lastDelivery=now;}});
  }
  async function process(c,now,e){
    if(!live(c)||c.store.fatal)return;recover(c,e,now);
    const t=c.store.data.proactive.task;
    if(t?.status==='queued'){const row=c.store.data.outbox.find(r=>r.id===t.id);const status=({sent:'done',failed:'failed',uncertain:'uncertain',expired:'expired'})[row?.status];if(status)receipt(c,t.id,status,now);else if(t.expires<now)receipt(c,t.id,'expired',now);return;}
    if(reason(c,now)||now<c.store.data.proactive.next)return;
    const config=structuredClone(c.store.data.proactiveConfig),lastChat=c.store.data.proactive.lastChat,controller=e.abort,id=crypto.randomUUID();
    c.change(d=>{const p=d.proactive;if(p.day!==Events.day(now)){p.day=Events.day(now);p.attempts=0;}p.attempts++;p.next=next(c,now);p.task={id,channel:config.channel,status:'generating',created:now,expires:now+1800000};p.lastResult='正在生成';});
    try{
      const text=await c.job('proactive',jobSignal=>c.proactiveGenerate(AbortSignal.any([controller.signal,jobSignal]),config));
      if(!live(c)||controller.signal.aborted||c.store.data.proactive.lastChat!==lastChat||JSON.stringify(c.store.data.proactiveConfig)!==JSON.stringify(config))return;
      const blocked=reason(c,clock());if(blocked){c.change(d=>{d.proactive.task.status='expired';d.proactive.lastResult=blocked;});return;}
      if(!text||String(text).trim()==='[SKIP]'){c.change(d=>{d.proactive.task.status='skipped';d.proactive.lastResult='本次没有合适话题，已跳过';});return;}
      if(typeof text!=='string'||text.length>require('../reply-text.cjs').MAX_RECORD)throw Error('主动关心返回内容无效');
      c.change(d=>{d.proactive.task.text=text;d.proactive.task.status='sending';d.proactive.lastResult='正在投递';});
      if(config.channel==='qq'){
        c.qq.enqueue({id,text,kind:'proactive',now:clock()});c.change(d=>d.proactive.task.status='queued');await c.qq.flush();
        const row=c.store.data.outbox.find(r=>r.id===id),status=({sent:'done',failed:'failed',uncertain:'uncertain',expired:'expired'})[row?.status];if(status)receipt(c,id,status);
      }else{
        const result=await c.deliverProactive({id,text,channel:'desktop',signal:controller.signal});
        if(live(c)&&!controller.signal.aborted)receipt(c,id,result?.status==='presented'?'done':result?.status==='deferred'?'expired':'uncertain');
      }
    }catch(error){if(live(c)&&!controller.signal.aborted)c.change(d=>{d.proactive.task.status=d.proactive.task.status==='sending'?'uncertain':'failed';d.proactive.lastResult=String(error.message||'生成失败').slice(0,240);});}
  }
  const service=Object.freeze({owner:crypto.randomUUID(),
    tick(c,now=clock()){if(!live(c))return Promise.resolve();const e=entry(c);if(e.busy)return Promise.resolve();e.busy=true;return track(c,async()=>{try{await process(c,now,e);}finally{e.busy=false;}});},
    status(c,now=clock()){return {owner:service.owner,reason:reason(c,now),next:c.store.data.proactive.next,...structuredClone(c.store.data.proactive)};},
    noteUser,cancel,receipt,sendSignal:c=>entry(c).abort.signal,
    preview(c,input: {proactiveOwner?:string;generate?:boolean;confirmed?:boolean}={}){if(!live(c)||input.proactiveOwner!==service.owner)throw Error('主动关心入口已改变，请重新打开设置');if(!input.generate)return service.status(c);if(input.confirmed!==true)throw Error('请先确认模型预览可能产生费用');if(!c.proactiveModelReady?.())throw Error('请先配置并启用聊天模型');if(c.jobs.has('proactive'))throw Error('主动关心正在请求');const controller=entry(c).abort,config=structuredClone(c.store.data.proactiveConfig);return track(c,async()=>{const text=await c.job('proactive',jobSignal=>c.proactiveGenerate(AbortSignal.any([controller.signal,jobSignal]),config));if(!live(c)||controller.signal.aborted)throw Error('预览已取消');return {text:text||'[SKIP]',preview:true};});},
    async close(){active=false;for(const c of contexts.keys())if(!c.stopped)cancel(c,'插件已停用，旧候选不再发送');await Promise.allSettled([...tasks,...[...contexts.keys()].map(c=>c.qq?.drainProactive?.())]);contexts.clear();}
  });return service;
}
module.exports={createProactiveRuntime};
