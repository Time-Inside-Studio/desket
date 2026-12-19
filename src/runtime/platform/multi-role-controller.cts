// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {randomUUID}=require('node:crypto');
function createMultiRoleController({library,launch,beforeStart,config,saveConfig,onChange=()=>{},onStarted=()=>{},onFocus=()=>{},diagnostics}){
  const rows=new Map();let selected=null,historyError='',frozen=false,quitCaptured=false,restoreErrors=[],closeTask=null,restoreTask=null,restoreEpoch=0;
  const changed=()=>onChange();
  function state(row){const v=row.runtime?.view();return {...row.selection,instanceId:row.id,profileId:row.runtime?.context.profile.profileId||null,phase:row.starting?'starting':v?.phase==='ready'?'running':v?.phase||'failed',leaseHeld:v?.writable??row.starting,reasonCode:v?.reasonCode||'none',error:row.error||'',syncError:row.syncError||'',...v?.runtime};}
  const occupied=()=>[...rows.values()].filter(r=>state(r).leaseHeld||r.starting);
  function focus(id){if(!rows.has(id))return;selected=id;onFocus(id);changed();}
  function rowFor(input={}){let row=input.instanceId?rows.get(input.instanceId):null;if(!input.instanceId){const live=occupied();if(live.length>1)throw Error('请明确选择要操作的角色');row=live[0];}if(!row)throw Error('运行角色不存在，请刷新阵容');return row;}
  function remember({includePendingRestore=false}={}){const current=config(),roster=occupied().map(r=>({...r.selection}));for(const e of [...restoreErrors,...(includePendingRestore?current.roster:[])])if(!roster.some(r=>r.characterId===e.characterId))roster.push({characterId:e.characterId,version:e.version});saveConfig({...current,roster});}
  function view(){const instances=[...rows.values()].map(state),runtime=instances.find(r=>r.instanceId===selected)||instances.find(r=>r.leaseHeld)||{phase:'idle',characterId:null,version:null,instanceId:null,profileId:null,leaseHeld:false,reasonCode:'none',error:''};return {...library.view(),instances,runtime,selectedInstanceId:selected,historyError,capacity:config().maxInstances,lastRoster:config().roster,restoreErrors:[...restoreErrors],canStart:!frozen&&occupied().length<config().maxInstances,canManage:!frozen};}
  async function start(input,{preserveRoster=false}={}){
    if(diagnostics&&!diagnostics.context().traceId)return diagnostics.operation('instance','start',()=>start(input,{preserveRoster}),{characterId:input?.characterId,packageVersion:input?.version});
    diagnostics?.event('instance.start.requested',{module:'instance',category:'action',status:'started',scope:{characterId:input?.characterId,packageVersion:input?.version},details:{trigger:preserveRoster?'restore':'user',activeCount:occupied().length,capacity:config().maxInstances}});
    const reject=reason=>diagnostics?.event('instance.start.rejected',{module:'instance',category:'business',level:'warn',status:'rejected',details:{reason}});
    if(beforeStart)await beforeStart(input?.characterId);
    if(frozen){reject('platform-stopping');throw Error('平台正在退出，请稍后重试');}
    if(typeof input?.version!=='string'||!input.version){reject('version-required');throw Error('请选择固定角色版本');}
    let pack;try{pack=library.resolve(input?.characterId,input.version);}catch(error){diagnostics?.event('instance.resolve.failed',{module:'instance',category:'error',level:'error',status:'failed',error});throw error;}
    const selection={characterId:pack.manifest.characterId,version:input.version};
    diagnostics?.event('instance.package.resolved',{module:'instance',category:'business',scope:{characterId:selection.characterId,packageVersion:selection.version}});
    const existing=occupied().find(r=>r.selection.characterId===selection.characterId);
    if(existing){if(existing.selection.version!==selection.version){reject('version-in-use');return {error:'此角色已有其他固定版本运行，请先停止后再切换',instanceId:existing.id};}focus(existing.id);if(existing.starting){diagnostics?.event('instance.start.reused',{module:'instance',category:'business',scope:{instanceId:existing.id},details:{phase:'starting',existing:true}});return existing.promise;}if(state(existing).phase==='running'){await existing.runtime.show();diagnostics?.event('instance.start.reused',{module:'instance',category:'business',scope:{instanceId:existing.id},details:{phase:'running',existing:true}});return {ok:true,existing:true,instanceId:existing.id};}reject('profile-held');return {error:'此角色仍持有档案，请先重试保存停止',instanceId:existing.id};}
    if(occupied().length>=config().maxInstances){reject('instance-capacity-reached');throw Error('已达到运行角色数量上限');}
    // Summary/metadata caches serve the management UI; startup must still
    // validate the pinned package's complete resource set before taking a lease.
    try{pack.validate?.({validateTheme:false});diagnostics?.event('instance.package.validated',{module:'instance',category:'business',scope:{characterId:selection.characterId,packageVersion:selection.version}});}catch(error){diagnostics?.event('instance.validation.failed',{module:'instance',category:'error',level:'error',status:'failed',scope:{characterId:selection.characterId,packageVersion:selection.version},error});throw error;}
    for(const [id,r]of rows)if(r.selection.characterId===selection.characterId&&!state(r).leaseHeld)rows.delete(id);
    quitCaptured=false;
    const row={id:randomUUID(),selection,starting:true,runtime:null,error:''};rows.set(row.id,row);selected=row.id;changed();
    const log=diagnostics?.child({instanceId:row.id,characterId:selection.characterId,packageVersion:selection.version});
    log?.event('instance.created',{module:'instance',category:'state'});
    row.promise=(async()=>{try{
      library.select(selection.characterId,selection.version);
      row.runtime=launch({...selection,instanceId:row.id,slot:occupied().indexOf(row),capacity:config().maxInstances});
      if(!row.runtime?.ready)throw Error('角色启动入口不可用');
      const status=await row.runtime.ready;row.starting=false;
      if(!rows.has(row.id)||row.stopping||frozen)return {cancelled:true,instanceId:row.id};
      if(status.phase!=='ready'){log?.event('instance.ready.failed',{module:'instance',category:'error',level:'error',status:'failed',details:{phase:status.phase,reason:status.reasonCode,writable:status.writable}});row.error=status.reasonCode==='restore-failed'&&!status.writable?'资料恢复未完成，已停止角色启动；待恢复任务和已有原件备份保留。请检查磁盘或权限，完全退出后重新启动重试。':'角色启动未完成，资料已保留。请检查错误或重试停止。';changed();return {error:row.error,instanceId:row.id};}
      log?.event('instance.ready',{module:'instance',category:'state'});
      focus(row.id);historyError='';try{await onStarted(selection);if(!preserveRoster)remember();}catch(error){log?.event('instance.history.failed',{module:'storage',category:'error',level:'warn',status:'partial',error});historyError='角色已运行，但阵容或启动历史未能保存。';}
      changed();return {ok:true,instanceId:row.id};
    }catch(error){log?.event('instance.launch.failed',{module:'instance',category:'error',level:'error',status:'failed',error});row.starting=false;row.error=error.message||'角色启动失败，资料已保留';changed();return {error:row.error,instanceId:row.id};}})();return row.promise;
  }
  async function stop(input={},options={}){
    if(frozen&&!options.confirmed)throw Error('平台正在整体停止，请等待结果');
    if(!options.preserveRoster)quitCaptured=false;
    const row=rowFor(input);if(row.stopping)return row.stopping;
    row.stopping=(async()=>{try{const result=await row.runtime?.stop({...options,relaunch:false});
      if(result?.cancelled)return result;
      if(result?.closed||!row.runtime?.view().writable){rows.delete(row.id);if(selected===row.id){selected=occupied()[0]?.id||null;if(selected)onFocus(selected);}if(!options.preserveRoster)remember();changed();return {...result,closed:true};}
      row.error=result?.phase==='save-failed'?'资料保存失败，角色已暂停，请重试。':'角色仍有任务或资源待停止，请重试。';changed();return {...result,error:row.error};
    }catch(error){diagnostics?.event('instance.stop.failed',{module:'instance',category:'error',level:'error',status:'failed',scope:{instanceId:row.id,characterId:row.selection.characterId,packageVersion:row.selection.version},error});row.error=error.message;changed();return {error:row.error};}finally{row.stopping=null;}})();return row.stopping;
  }
  function stopAll(options={}){if(closeTask)return closeTask;closeTask=closeAll(options).finally(()=>{closeTask=null;});return closeTask;}
  async function closeAll({preserveRoster=true,confirmed=false}={}){
    frozen=true;restoreEpoch++;changed();const pending=occupied();
    try{
      if(!confirmed)for(const row of pending)if(row.runtime?.prepareClose&&!await row.runtime.prepareClose()){frozen=false;quitCaptured=false;changed();return {cancelled:true};}
      if(preserveRoster&&!quitCaptured){remember({includePendingRestore:!!restoreTask});quitCaptured=true;}
      const results=await Promise.all(pending.map(row=>stop({instanceId:row.id},{confirmed:true,preserveRoster:true})));
      if(occupied().length)return {closed:false,error:results.filter(r=>r.error).map(r=>r.error).join('；')||'部分角色尚未停止'};
      if(!preserveRoster){restoreErrors=[];remember();}return {closed:true};
    }finally{frozen=false;changed();}
  }
  return Object.freeze({view,phase:id=>rows.has(id)?state(rows.get(id)).phase:'idle',start,stop,stopAll,focus,
    show(input){const row=rowFor(input);focus(row.id);return Promise.resolve(row.runtime.show()).then(()=>({ok:true}));},
    hide(input){const row=rowFor(input);return Promise.resolve(row.runtime.hide()).then(()=>({ok:true}));},
    chat(input){const row=rowFor(input);focus(row.id);return Promise.resolve(row.runtime.chat()).then(()=>({ok:true}));},
    command(input){const row=rowFor(input);focus(row.id);return row.runtime.command(input.command,input.value);},
    restore(){if(frozen)throw Error('平台正在退出');if(restoreTask)return restoreTask;const generation=++restoreEpoch;
      restoreTask=(async()=>{const roster=config().roster;restoreErrors=[];const results=[];for(const row of roster){if(generation!==restoreEpoch)return {cancelled:true,results};let result;try{result=await start(row,{preserveRoster:true});}catch(error){result={error:error.message};}results.push({...row,...result});if(result.error)restoreErrors.push({...row,error:result.error});}changed();return {ok:!restoreErrors.length,results};})().finally(()=>{restoreTask=null;});return restoreTask;},
    preview(folder){if(frozen)throw Error('平台正在退出');return library.preview(folder);},
    cancelPreview(){library.previews.clear();return {cancelled:true};},
    install(token){if(frozen)throw Error('平台正在退出');const preview=library.previews.get(token),manifest=preview?.info;
      if(manifest?.packageType==='extension'&&occupied().some(r=>r.selection.characterId===manifest.targetCharacterId))throw Error('请先停止受影响角色再安装扩展素材');
      if(manifest&&occupied().some(r=>r.selection.characterId===manifest.characterId&&r.selection.version===manifest.packageVersion))throw Error('不能替换运行中的角色版本');
      const result=library.install(token);if(result?.then)return result.then(value=>{changed();return value;});changed();return result;},
    markSync(instanceId,error){const row=rows.get(instanceId);if(row){row.syncError=error||'';changed();}},
    changed
  });
}
module.exports={createMultiRoleController};
