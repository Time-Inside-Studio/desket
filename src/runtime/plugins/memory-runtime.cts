// @ts-nocheck — Existing JavaScript contracts need explicit types.
const crypto=require('node:crypto');
const {hash}=require('../companion-store.cjs');
const MemoryRules=require('../core-memory-runtime.cjs');
const Models=require('../model-routes.cjs'),Events=require('../important-events.cjs');

function createMemoryRuntime({signal}={}){
  let active=true;const contexts=new Set(),tasks=new Set(),probes=new Set(),recordedSources=new WeakMap();
  const live=c=>active&&!signal?.aborted&&!c.stopped&&c.memoryService()===service;
  const sourceKey=row=>`${row.origin?.sessionId??''}\0${row.origin?.timelineId??''}\0${row.id}`;
  function seenFor(c){let set=recordedSources.get(c);if(!set){set=new Set();recordedSources.set(c,set);}return set;}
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
  function backfill(c,{retryIssues=false}={}){
    if(typeof c.readMemorySources!=='function')return null;
    const refs=c.store.data.pendingRefs;
    if(!Array.isArray(refs)||!refs.length)return null;
    if(c.store.data.pending.length>=60)return null;
    const hasCandidate=retryIssues?refs.length>0:refs.some(ref=>!ref.issue);
    if(!hasCandidate)return null;
    const target=c.memoryTarget();
    if(!MemoryRules.onlineAllowed(c.store.data,target))return null;
    let readFailed=false;
    const safeRead=batch=>{
      try{
        return c.readMemorySources(batch);
      }catch(error){
        readFailed=true;
        c.lastBackfillError=String(error?.code||'source-read-failed');
        throw error;
      }
    };
    let result=null;
    try{
      c.change(data=>{
        result=MemoryRules.backfillPendingRefs(data,{consentTarget:target,readSources:safeRead,retryIssues});
      });
      c.lastBackfillError='';
    }catch(error){
      if(readFailed)return {restored:0,deduped:0,flagged:0,remainingRefs:refs.length,readFailed:true};
      throw error;
    }
    return result;
  }
  function resolveBatchContext(c,rows,startTarget){
    if(!Array.isArray(rows)||!rows.length||typeof c.readMemorySources!=='function')return {contextItems:[],contextMap:undefined};
    if(!MemoryRules.contextAllowed(c.store.data,startTarget))return {contextItems:[],contextMap:undefined};
    const lookupRefs=[];const seenLookup=new Set();
    for(const row of rows){
      if(!row?.origin?.sessionId||row.contextConsent!==startTarget||!Array.isArray(row.contextRefs)||!row.contextRefs.length)continue;
      for(const ref of row.contextRefs){
        if(!ref||typeof ref.id!=='string'||!ref.id)continue;
        const key=`${row.origin.sessionId}\0${ref.id}`;
        if(seenLookup.has(key))continue;
        seenLookup.add(key);
        lookupRefs.push({origin:row.origin,id:ref.id,time:ref.time});
      }
    }
    if(!lookupRefs.length)return {contextItems:[],contextMap:undefined};
    let lookup;
    try{lookup=c.readMemorySources(lookupRefs);}catch{return {contextItems:[],contextMap:undefined};}
    const deleted=new Set(Array.isArray(c.store.data.deletedIds)?c.store.data.deletedIds:[]);
    const itemsById=new Map();const map={};
    for(const row of rows){
      if(!row?.origin?.sessionId||row.contextConsent!==startTarget||!Array.isArray(row.contextRefs)||!row.contextRefs.length)continue;
      const session=lookup?.sessions?.[row.origin.sessionId];
      if(!session||session.memoryPolicy==='isolated'||session.createdAt!==row.origin.startedAt||session.timelineId!==row.origin.timelineId||session.timelineOrder!==row.origin.timelineOrder)continue;
      const dbRows=lookup?.rowsBySession?.[row.origin.sessionId]||[];
      const verified=[];let wholeTurnValid=true;
      for(const ref of row.contextRefs){
        if(!ref||typeof ref.id!=='string'||!ref.id||!Number.isFinite(ref.time)||deleted.has(ref.id)){wholeTurnValid=false;break;}
        const matches=dbRows.filter(item=>item.id===ref.id);
        if(matches.length!==1){wholeTurnValid=false;break;}
        const dbRow=matches[0],msg=dbRow.message;
        const eligible=
          dbRow.role==='assistant' &&
          msg!==null && typeof msg==='object' &&
          msg.id===ref.id &&
          msg.role==='assistant' &&
          typeof msg.time==='number' && Number.isFinite(msg.time) && msg.time===ref.time &&
          msg.time<=row.time &&
          typeof msg.text==='string' && msg.text.trim().length>0 && msg.text.length<=2000 &&
          dbRow.contextText!==null && dbRow.contextText===msg.text &&
          !msg.storyKey && !msg.localMemory && !msg.incomplete &&
          msg.origin!=='follow-up' && msg.kind!=='event' &&
          (msg.channel===undefined||msg.channel==='desktop') &&
          (ref.sequence===undefined||msg.sequence===ref.sequence) &&
          (!ref.turnId||msg.turnId===ref.turnId) &&
          (typeof session.contextAfter!=='number'||typeof dbRow.position!=='number'||dbRow.position>session.contextAfter);
        if(!eligible){wholeTurnValid=false;break;}
        verified.push({id:ref.id,text:msg.text,time:msg.time});
      }
      if(!wholeTurnValid||!verified.length)continue;
      for(const entry of verified){
        const existing=itemsById.get(entry.id);
        if(existing){
          if(!existing.forMessageIds.includes(row.id))existing.forMessageIds.push(row.id);
        }else{
          itemsById.set(entry.id,{id:entry.id,role:'assistant',order:itemsById.size+1,forMessageIds:[row.id],text:entry.text,time:entry.time});
        }
        map[entry.id]={id:entry.id,text:entry.text,time:entry.time,forMessageIds:itemsById.get(entry.id).forMessageIds.slice()};
      }
    }
    const contextItems=[...itemsById.values()];
    return {contextItems,contextMap:contextItems.length?map:undefined};
  }
  const canStoreRef=row=>!!(row?.origin&&typeof row.origin.sessionId==='string'&&row.origin.sessionId&&typeof row.origin.timelineId==='string'&&row.origin.timelineId);
  const service=Object.freeze({owner:crypto.randomUUID(),
    prepare(c,text,externalSignal,session){return track(c,async()=>{assert(c);if(!c.memoryEngine)return service.retrieve(c,text,session);c.memoryEngine.resume();const revision=c.store.revision,epoch=c.memoryEpoch;const result=await c.memoryEngine.search(c.roleId,c.store,text,{signal:externalSignal,session});if(!live(c)||c.store.revision!==revision||c.memoryEpoch!==epoch)throw Error('记忆或角色已改变，请重试。');const rows=result.items.map(m=>({id:m.id,text:m.text}));Object.defineProperty(rows,'_validate',{value:()=>live(c)&&c.memoryEpoch===epoch&&c.store.data.useMemories!==false&&c.memoryEngine.snapshotValid(c.roleId,c.store,result.snapshot,session)});return rows;});},
    retrieve(c,text,session=c.memorySession?.()){return live(c)?c.store.retrieve(text,session).map(m=>({id:m.id,text:m.text})):[];},
    afterChat(c,user,successful,batch){
      if(!live(c))return;contexts.add(c);const used=service.retrieve(c,user.text).map(m=>m.id);
      const target=c.memoryTarget();
      const permitted=MemoryRules.onlineAllowed(c.store.data,target);
      if(successful&&permitted&&!c.jobs.has('memory')){
        backfill(c);
      }
      const seen=seenFor(c);
      const candidates=batch===undefined?[user]:batch;
      const fresh=successful&&permitted?candidates.filter(row=>!seen.has(sourceKey(row))):[];
      let outcome={addedPending:0,addedRefs:0,uncollected:0,overflowed:false,totalUnique:0};
      const recordOptions=typeof c.readMemorySources==='function'?{consentTarget:target,contextTarget:target,canStoreRef}:undefined;
      c.change(d=>{outcome=MemoryRules.recordChatWithOverflow(d,user,used,successful && permitted,Date.now,fresh,recordOptions);});
      const added=outcome.addedPending+outcome.addedRefs;
      if(added>0){
        for(const row of fresh)seen.add(sourceKey(row));
        while(seen.size>4096)seen.delete(seen.values().next().value);
      }
      if(!permitted)return;
      if(added>0&&!c.jobs.has('memory')&&MemoryRules.extractionDue(c.store.data)){
        void service.extract(c,undefined,undefined,{mode:'normal'}).catch(error=>{
          if(MemoryRules.isExternalMemoryFailure(error))return;
          throw error;
        });
      }
    },
    extract(c,explicit,sourceId,options={}){
      return track(c,async()=>{
        assert(c);
        const session=c.memorySession?.();
        if(explicit && session?.memoryPolicy==='isolated')throw Error('独立会话已暂停记忆');
        const startTarget=c.memoryTarget();
        if(!MemoryRules.onlineAllowed(c.store.data,startTarget))throw Error('请在角色手记中允许在线整理');
        const config={...c.store.data.routes.memory};
        const strictByOrigin=typeof c.memorySession==='function';
        if(!explicit&&!c.store.data.pending.length&&Array.isArray(c.store.data.pendingRefs)&&c.store.data.pendingRefs.length){
          backfill(c,{retryIssues:options.mode!=='normal'});
        }
        const mode=explicit?'normal':(options.mode||(c.store.data.pending.some(row=>!!row.issue)?'issue':'normal'));
        const clearPauseOnApply=!explicit && mode==='normal' && !!c.store.data.memoryPaused;
        const useOutcome=typeof c.moodRoutes.extractOutcome==='function' && c.moodRoutes.extract===c.moodRoutes._defaultExtract;
        let sentWithContext=false;
        const result=await MemoryRules.extractMemory({enabled:config.enabled,busy:c.jobs.has('memory'),explicit:!!explicit,config,rows:()=>{
            const rows=MemoryRules.extractionRows(c.store.data,explicit,sourceId,crypto.randomUUID,Date.now,strictByOrigin,mode);
            if(explicit&&rows.length)rows[0].origin=MemoryRules.origin(session);
            return rows;
          },
          request:(route,sourceRows)=>c.job('memory',jobSignal=>{
            if(!useOutcome)return c.moodRoutes.extract(route,c.secrets.get('memory'),sourceRows,jobSignal);
            const ctx=!explicit?resolveBatchContext(c,sourceRows,startTarget):{contextItems:[],contextMap:undefined};
            sentWithContext=ctx.contextItems.length>0;
            return c.moodRoutes.extractOutcome(route,c.secrets.get('memory'),sourceRows,jobSignal,sentWithContext?{...ctx,redactLog:true}:undefined);
          }),
          live:()=>live(c) && MemoryRules.onlineAllowed(c.store.data,c.memoryTarget()) && c.memoryTarget()===startTarget && (!sentWithContext || MemoryRules.contextAllowed(c.store.data,startTarget)),epoch:()=>c.memoryEpoch,clearedVersion:()=>c.memoryCleared||0,cancelReason:()=>c.memoryCancelReason,
          apply:(result,sourceRows)=>{
            const isOutcome=result && typeof result==='object' && 'kind' in result && 'unattributable' in result;
            let applied;
            let changedIds=[];
            c.change(data=>{
              if(isOutcome){
                applied=MemoryRules.applyExtractionOutcome(data,result,sourceRows,!!explicit,
                  {hash,randomId:()=>crypto.randomUUID(),byteLength:Buffer.byteLength},Date.now,
                  (event,memoryId,eventSourceId)=>Events.event({...event,memoryId,sourceId:eventSourceId},{},false),
                  {verifyPending:true,clearPauseOnApply});
                changedIds=applied.changes;
              }else{
                changedIds=MemoryRules.applyExtraction(data,result,sourceRows,!!explicit,
                  {hash,randomId:()=>crypto.randomUUID(),byteLength:Buffer.byteLength},Date.now,
                  (event,memoryId,eventSourceId)=>Events.event({...event,memoryId,sourceId:eventSourceId},{},false),true);
                applied=changedIds;
              }
            });
            if(changedIds.length)c.lastMemoryId=changedIds.at(-1);
            return applied;
          },
          pause:()=>c.change(data=>data.memoryPaused=true),
          markFailed:(failedRows,code)=>c.change(data=>MemoryRules.markPendingIssue(data,failedRows,code)),
          sync:()=>c.memoryEngine?.sync(c.roleId,c.store)});
        if(!explicit&&live(c)&&MemoryRules.onlineAllowed(c.store.data,c.memoryTarget())&&c.memoryTarget()===startTarget){
          // Post-commit backfill runs independently so a readback error never rolls back the paid batch.
          backfill(c);
        }
        return result;
      });
    },
    async command(c,command,input={}){
      if(command==='memory:undo'){
        assert(c,input);
        if(!input.id || c.memoryNotice()?.id!==input.id)throw Error('记忆已更新，请在角色手记中查看');
      }
      if(command==='memory:save' || command==='memory:settings' && input.notices===false){
        assert(c,input);
        c.lastMemoryId=undefined;
      }
      return MemoryRules.memoryCommand(c,command,input,{owner:service.owner,consentTarget:c.memoryTarget(),signal,assert:value=>assert(c,value),live:()=>live(c),track:run=>track(c,run),extract:(text,sourceId)=>service.extract(c,text,sourceId),prepare:Models.prepare,anySignal:(jobSignal,pluginSignal)=>AbortSignal.any([jobSignal,...[pluginSignal].filter(Boolean)]),memory:{hash,randomId:()=>crypto.randomUUID(),byteLength:Buffer.byteLength},now:Date.now});},
    probe(run){
      if(!active||signal?.aborted)return Promise.reject(Error('记忆插件已停用'));
      const controller=new AbortController();probes.add(controller);
      return track(null,async()=>{try{const result=await run(controller.signal);if(!active||controller.signal.aborted)throw Error('记忆插件请求已取消');return result;}finally{probes.delete(controller);}});
    },
    async close(){active=false;for(const c of contexts){c.memoryEngine?.pause();if(!c.stopped){c.cancel('memory','plugin');c.cancel('memory-index');}}for(const controller of probes)controller.abort();await Promise.allSettled(tasks);contexts.clear();},
    view:()=>({owner:service.owner,active:active&&!signal?.aborted,pending:tasks.size})
  });
  return service;
}
module.exports={createMemoryRuntime};
