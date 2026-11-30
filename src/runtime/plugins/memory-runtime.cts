// @ts-nocheck — Existing JavaScript contracts need explicit types.
const crypto=require('node:crypto');
const {clone,putMemory,forget,hash}=require('../companion-store.cjs');
const Models=require('../model-routes.cjs'),Events=require('../important-events.cjs');

function createMemoryRuntime({signal}={}){
  let active=true;const contexts=new Set(),tasks=new Set(),probes=new Set();
  const live=c=>active&&!signal?.aborted&&!c.stopped&&c.memoryService()===service;
  function assert(c,input){
    if(!live(c))throw Error('记忆插件已停用，请在插件启用。');
    if(input&&c.memoryManaged&&input.memoryOwner!==service.owner)throw Error('记忆插件入口已改变，请重新打开记忆页面。');
    contexts.add(c);
  }
  function track(c,run){
    let task;try{task=Promise.resolve(run());}catch(error){task=Promise.reject(error);}
    tasks.add(task);c?.pendingJobs.add(task);
    const finish=()=>{tasks.delete(task);c?.pendingJobs.delete(task);if(c?.stopped)contexts.delete(c);};task.then(finish,finish);return task;
  }
  const service=Object.freeze({owner:crypto.randomUUID(),
    prepare(c,text,externalSignal){return track(c,async()=>{assert(c);if(!c.memoryEngine)return service.retrieve(c,text);c.memoryEngine.resume();const revision=c.store.revision,epoch=c.memoryEpoch;const result=await c.memoryEngine.search(c.roleId,c.store,text,{signal:externalSignal});if(!live(c)||c.store.revision!==revision||c.memoryEpoch!==epoch)throw Error('记忆或角色已改变，请重试。');const rows=result.items.map(m=>({id:m.id,text:m.text}));Object.defineProperty(rows,'_validate',{value:()=>live(c)&&c.memoryEngine.snapshotValid(c.roleId,c.store,result.snapshot)});return rows;});},
    retrieve(c,text){return live(c)?c.store.retrieve(text).map(m=>({id:m.id,text:m.text})):[];},
    afterChat(c,user,successful){
      if(!live(c))return;contexts.add(c);const used=service.retrieve(c,user.text).map(m=>m.id);
      c.change(d=>{
        for(const m of d.memories)if(used.includes(m.id)){m.updated=Date.now();m.mentions++;}
        if(successful&&d.automaticMemory&&d.routes.memory.enabled){if(d.pending.length>=60){d.memoryPaused=true;return;}d.pending.push({id:user.id,text:user.text,time:user.time});}
      });
      if(c.store.data.pending.length>=6&&!c.store.data.memoryPaused)void service.extract(c).catch(()=>{});
    },
    extract(c,explicit,sourceId){
      return track(c,async()=>{
        assert(c);const config={...c.store.data.routes.memory};
        if(!config.enabled)throw Error('请先配置并启用记忆模型');if(c.jobs.has('memory'))throw Error('记忆整理正在进行');
        const rows=explicit?[{id:sourceId||crypto.randomUUID(),text:String(explicit).slice(0,2000),time:Date.now()}]:clone(c.store.data.pending.slice(0,6));if(!rows.length)return;
        const version=c.memoryEpoch,cleared=c.memoryCleared||0;
        try{
          const result=await c.job('memory',jobSignal=>c.moodRoutes.extract(config,c.secrets.get('memory'),rows,jobSignal));
          if(!live(c)||version!==c.memoryEpoch)return;
          c.change(data=>{
            for(const item of result||[]){const m=putMemory(data,{...item,sources:[item.sourceId],pinned:!!explicit});
              if(m&&item.event&&data.events.length<200){try{const event=Events.event({...item.event,memoryId:m.id,sourceId:item.sourceId},{},false);if(!data.events.some(old=>old.title===event.title&&old.when===event.when))data.events.push(event);}catch{}}
            }
            if(!explicit)data.pending=data.pending.filter(row=>!rows.some(source=>source.id===row.id));data.memoryPaused=false;
          });c.memoryEngine?.sync(c.roleId,c.store);
        }catch(error){
          if(live(c)&&cleared===(c.memoryCleared||0)&&(version===c.memoryEpoch||c.memoryCancelReason==='manual'))c.change(data=>data.memoryPaused=true);
          throw error;
        }
      });
    },
    async command(c,command,input={}){
      assert(c,input);
      if(command==='memory:preview')return track(c,async()=>{
        if(input.memoryOwner!==service.owner)throw Error('记忆插件入口已改变，请重新打开记忆页面。');
        if(typeof input.query!=='string'||input.query.length>2000||!input.query.trim())throw Error('请输入要预览的话，最多2000字');
        const revision=c.store.revision,epoch=c.memoryEpoch,context=c.memoryContext;
        const current=()=>{assert(c,input);if(input.memoryContext!==context||c.memoryContext!==context||input.revision!==revision||c.store.revision!==revision||c.memoryEpoch!==epoch)throw Error('记忆或角色已改变，请刷新后重新预览。');};
        current();c.memoryEngine?.resume();const result=c.memoryEngine?await c.memoryEngine.search(c.roleId,c.store,input.query,{signal}):await c.store.explain(input.query);current();
        return {...result,memoryOwner:service.owner,memoryContext:context,revision};
      });
      if(command==='memory:share'||command==='memory:link'||command==='memory:sync'){
        if(!c.memoryEngine)throw Error('请从平台入口使用增强记忆');c.cancel('memory','mutation');
        if(command==='memory:share')c.memoryEngine.share(c.roleId,c.store,input.id,input.scope);
        if(command==='memory:link')c.memoryEngine.link(c.roleId,c.store,input);
        if(command==='memory:sync')await c.memoryEngine.retry();return c.view();
      }
      if(command==='memory:rebuild'){if(input.confirmed!==true)throw Error('请先确认本次向量重建的条数与服务');if(!c.memoryEngine)throw Error('请从平台入口使用增强记忆');return track(c,()=>c.job('memory-index',jobSignal=>c.memoryEngine.rebuild(c.roleId,c.store,AbortSignal.any([jobSignal,...[signal].filter(Boolean)]))));}
      if(command==='memory:index-cancel'){c.cancel('memory-index');return c.view();}
      if(command==='memory:settings'){c.cancel('memory','mutation');c.change(d=>{d.automaticMemory=input.enabled===true;if(!d.automaticMemory)d.pending=[];});}
      else if(command==='memory:remember'){
        if(typeof input.text!=='string'||input.text.length>2000||!input.text.trim())throw Error('请输入要记住的内容，最多2000字');await service.extract(c,input.text,input.sourceId);
      }else if(command==='memory:retry'){c.change(d=>d.memoryPaused=false);await service.extract(c);}
      else if(command==='memory:save'){
        c.cancel('memory','mutation');c.change(d=>{
          if(input.id){const m=d.memories.find(m=>m.id===input.id);if(!m)throw Error('记忆不存在');
            if(typeof input.text==='string'){
              if(!input.text.trim()||input.text.length>600)throw Error('记忆须为1–600字');const fingerprint=hash(input.text.trim());
              if(fingerprint!==m.fingerprint&&!d.forgotten.includes(m.fingerprint)){if(d.forgotten.length>=10000)throw Error('遗忘标记已满');d.forgotten.push(m.fingerprint);}
              m.text=input.text.trim();m.fingerprint=fingerprint;
            }
            if(typeof input.pinned==='boolean')m.pinned=input.pinned;m.updated=Date.now();
          }else putMemory(d,{...input,pinned:true,sources:['manual']});
        });
      }else if(command==='memory:delete'){c.cancel('memory','mutation');if(!c.store.data.memories.some(m=>m.id===input.id))throw Error('记忆不存在');c.memoryEngine?.forget(c.roleId,input.id);c.change(d=>forget(d,input.id));}
      else if(command==='route:cancel'){c.cancel('memory');}
      else if(command==='route:save'){
        if(input.provider==='jev')throw Error('记忆整理需要文本生成模型');
        const oldKey=c.secrets.get('memory'),prepared=Models.prepare(input,c.store.data.routes.memory,oldKey);c.cancel('memory','mutation');c.secrets.set('memory',prepared.key);
        try{c.change(d=>d.routes.memory=prepared.config);}catch(error){c.secrets.set('memory',oldKey);throw error;}
      }else if(command==='route:models'||command==='route:test'){
        if(c.jobs.has('memory'))throw Error('该分区正在请求，请先取消');
        const {config,key}=Models.prepare({...input,enabled:command==='route:test'},c.store.data.routes.memory,c.secrets.get('memory'));
        if(config.provider==='jev')throw Error('记忆整理需要文本生成模型');if(!config.baseUrl)throw Error('请填写接口地址');
        const start=Date.now(),result=await track(c,()=>c.job('memory',jobSignal=>command==='route:models'?c.moodRoutes.listModels(config,key,jobSignal):c.moodRoutes.extract(config,key,[{id:'probe',text:'我喜欢喝温水。',time:Date.now()}],jobSignal)));
        if(!live(c))throw Error('记忆插件已停用');return command==='route:models'?result:{latencyMs:Date.now()-start};
      }else throw Error('未知记忆操作');
      if(c.memoryEngine)c.memoryEngine.sync(c.roleId,c.store);return c.view();
    },
    probe(run){
      if(!active||signal?.aborted)return Promise.reject(Error('记忆插件已停用'));
      const controller=new AbortController();probes.add(controller);
      return track(null,async()=>{try{const result=await run(controller.signal);if(!active||controller.signal.aborted)throw Error('记忆插件请求已取消');return result;}finally{probes.delete(controller);}});
    },
    async close(){active=false;for(const c of contexts){c.memoryEngine?.pause();if(!c.stopped){c.cancel('memory','plugin');c.cancel('memory-index');}}for(const controller of probes)controller.abort();await Promise.allSettled([...tasks]);contexts.clear();},
    view:()=>({owner:service.owner,active:active&&!signal?.aborted,pending:tasks.size})
  });
  return service;
}
module.exports={createMemoryRuntime};
