'use strict';
const {Worker}=require('node:worker_threads'),path=require('node:path');
type RoleRef = { id: string; characterId: string; version: string };
type ProfileRequest = { root: string; builtinRoot?: string | null; settings: { revision: string; data?: { seriesBindings?: unknown; characterGroups?: Record<string,string> } }; participants: RoleRef[]; candidates?: RoleRef[]; liveRoles?: RoleRef[] | null; signal?: AbortSignal; timeoutMs?: number };
type ProfileResult = { revision: string; generation: number; selected: string[]; profiles: Map<string, unknown> };
type WorkerReply = { ok: boolean; revision?: string; generation?: number; selected?: string[]; profiles?: Array<[string, unknown]>; error?: string };
// The caller must revalidate live revisions and package generation before use.
function resolveProfilesOffThread({root,builtinRoot,settings,participants,candidates=[],liveRoles=null,signal,timeoutMs=15000}: ProfileRequest): Promise<ProfileResult>{
 if(!root||!settings||typeof settings.revision!=='string'||!Array.isArray(participants)||participants.length!==2||!Array.isArray(candidates)||!Number.isFinite(timeoutMs)||timeoutMs<=0)throw Error('角色档案请求无效');
 if(signal?.aborted)return Promise.reject(Error('角色档案请求已取消'));
  const safeRows=(rows: RoleRef[])=>rows.map(({id,characterId,version})=>({id,characterId,version}));
 const input={root,builtinRoot,settings:{revision:settings.revision,seriesBindings:settings.data?.seriesBindings,characterGroups:settings.data?.characterGroups},participants:safeRows(participants),candidates:safeRows(candidates),liveRoles:safeRows(liveRoles||[...participants,...candidates])};
  return new Promise<ProfileResult>((resolve,reject)=>{
  const worker=new Worker(path.join(__dirname,'profile-worker.cjs'),{workerData:input});let done=false;
   const finish=(error: Error | null,value?: ProfileResult)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.removeAllListeners('message');worker.removeAllListeners('error');worker.removeAllListeners('exit');void worker.terminate();if(error)reject(error);else if(value)resolve(value);};
  const abort=()=>finish(Error('角色档案请求已取消'));
  const timer=setTimeout(()=>finish(Error('角色档案解析超时')),timeoutMs);timer.unref?.();
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)return abort();
   worker.once('message',(value: WorkerReply)=>value?.ok&&value.revision!==undefined&&value.generation!==undefined&&value.selected&&value.profiles?finish(null,{revision:value.revision,generation:value.generation,selected:value.selected,profiles:new Map(value.profiles)}):finish(Error(value?.error||'角色档案解析失败')));
  worker.once('error',error=>finish(error));worker.once('exit',()=>finish(Error('角色档案后台线程提前退出')));
 });
}
module.exports={resolveProfilesOffThread};
