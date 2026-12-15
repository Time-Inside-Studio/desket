// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {is,compare}=require('./contracts.cjs');
const builtin=require('../plugins/worldbook.cjs');
const UI=require('./ui-contributions.cjs');
const CAPABILITIES=new Set(['prompt.context','character.runtime','library.service','scene.runtime','character.presentation','character.routine','character.interaction','character.reminders','character.memory','character.proactive','character.dialogue','character.care','graph.readonly','graph.profiles','ui.contributions']);
const clone=value=>structuredClone(value);

// Trusted code only. Capabilities delimit host services; this is not a code sandbox.
class PluginHost{
  constructor({repository,plugins=[builtin],timeoutMs=15000}){
    this.repository=repository;this.timeoutMs=timeoutMs;this.definitions=new Map();this.instances=new Map();this.contributions=new Map();this.failures=new Map();this.events=[];this.queue=Promise.resolve();this.closed=false;this.uiRevision=0;
    for(const source of plugins){
      if(!is('name',source.id)||!is('version',source.version)||source.apiVersion!==1||source.scope!=='platform'||typeof source.create!=='function'||!Array.isArray(source.capabilities)||source.capabilities.some(c=>!CAPABILITIES.has(c))||new Set(source.capabilities).size!==source.capabilities.length||this.definitions.has(source.id))throw Error('插件清单或 API 版本无效');
      const dependencies=clone(source.dependencies||{});
      for(const [id,range] of Object.entries(dependencies))if(!is('name',id)||!range||!is('version',range.minVersion)||!is('version',range.maxExclusiveVersion)||compare(range.minVersion,range.maxExclusiveVersion)>=0)throw Error('插件依赖清单无效');
      this.definitions.set(source.id,Object.freeze({...source,capabilities:Object.freeze([...source.capabilities]),dependencies}));
    }
    this.ready=this.sync();
  }
  enqueue(fn){const task=this.queue.then(fn);this.queue=task.catch(()=>{});return task;}
  event(id,status){this.events.push({pluginId:id,status,time:new Date().toISOString()});if(this.events.length>100)this.events.shift();}
  order(ids){
    const result=[],visiting=new Set(),done=new Set();
    const visit=id=>{
      const d=this.definitions.get(id);if(!d)throw Error('缺少依赖插件：'+id);if(done.has(id))return;if(visiting.has(id))throw Error('插件依赖存在循环：'+id);visiting.add(id);
      for(const [key,range] of Object.entries(d.dependencies)){
        const dep=this.definitions.get(key);if(!dep)throw Error('缺少依赖插件：'+key);
        if(compare(dep.version,range.minVersion)<0||compare(dep.version,range.maxExclusiveVersion)>=0)throw Error('依赖版本不兼容：'+dep.name);
        visit(key);
      }
      visiting.delete(id);done.add(id);result.push(id);
    };
    ids.forEach(visit);return result;
  }
  async stage(record,name,fn){
    const task=Promise.resolve().then(fn);record.pending=task;let timer;
    try{return await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('插件'+name+'超时，资源仍待释放')),this.timeoutMs);})]);}
    finally{clearTimeout(timer);task.then(()=>{if(record.pending===task)record.pending=null;},()=>{if(record.pending===task)record.pending=null;});}
  }
  register(record,capability,key,value){
    if(!record.accepting||record.abort.signal.aborted||!record.definition.capabilities.includes(capability)||typeof key!=='string')throw Error('插件贡献未授权或生命周期已停止');
    const identity=capability+':'+key;if(this.contributions.has(identity))throw Error('插件贡献重复：'+key);
    const entry={owner:record.definition.id,value};this.contributions.set(identity,entry);if(capability==='ui.contributions')this.uiRevision++;
    let released=false;const release=()=>{if(released)return;released=true;if(this.contributions.get(identity)===entry){this.contributions.delete(identity);if(capability==='ui.contributions')this.uiRevision++;}};record.releases.push(release);return release;
  }
  ui(){return {revision:this.uiRevision,items:[...this.contributions].filter(([key,entry])=>key.startsWith('ui.contributions:')&&this.instances.get(entry.owner)?.status==='running').map(([,entry])=>({...clone(entry.value),owner:entry.owner}))};}
  get(capability,key){const entry=this.contributions.get(capability+':'+key);return entry&&this.instances.get(entry.owner)?.status==='running'?entry.value:null;}
  owner(capability,key){const entry=this.contributions.get(capability+':'+key);return entry&&this.instances.get(entry.owner)?.status==='running'?entry.owner:null;}
  async _start(id,data){
    const existing=this.instances.get(id);if(existing?.status==='running')return;if(existing)throw Error('插件仍有未释放资源，请先重试停用');
    const d=this.definitions.get(id);if(!d)throw Error('插件不存在');if(data.plugins?.[id]===false)throw Error('依赖插件尚未启用：'+d.name);
    for(const key of this.order([id]).filter(key=>key!==id))await this._start(key,data);
    const record={definition:d,status:'starting',abort:new AbortController(),accepting:true,releases:[],resources:[],uses:new Set(),pending:null,instance:null,stopped:false,disposed:false};this.instances.set(id,record);
    const services=Object.freeze({
      signal:record.abort.signal,
      registerContext:(key,fn)=>{if(key!==id||typeof fn!=='function')throw Error('提示上下文贡献无效');return this.register(record,'prompt.context',key,fn);},
      registerRuntime:fn=>{if(typeof fn!=='function')throw Error('角色运行贡献无效');return this.register(record,'character.runtime','desktop',fn);},
      registerLibrary:value=>{if(!value||typeof value.view!=='function'||typeof value.resolve!=='function')throw Error('资源库贡献无效');return this.register(record,'library.service','library',value);},
      registerScene:value=>{if(!value||typeof value.open!=='function'||typeof value.close!=='function')throw Error('场景贡献无效');return this.register(record,'scene.runtime','scene',value);},
      registerPresentation:value=>{if(!value||typeof value.create!=='function'||typeof value.close!=='function')throw Error('角色表现贡献无效');return this.register(record,'character.presentation','presentation',value);},
      registerGraph:value=>{if(!value||['open','read','close'].some(key=>typeof value[key]!=='function'))throw Error('人物图谱贡献无效');return this.register(record,'graph.readonly','graph',value);},
      registerGraphProfiles:value=>{if(!value||typeof value.write!=='function')throw Error('人物资料编辑贡献无效');return this.register(record,'graph.profiles','profiles',value);},
      registerCare:value=>{if(!value||['create','close'].some(key=>typeof value[key]!=='function'))throw Error('养成与关系贡献无效');return this.register(record,'character.care','care',value);},
      registerRoutine:value=>{if(!value||['create','close','automaticSleep'].some(key=>typeof value[key]!=='function'))throw Error('活动与作息贡献无效');return this.register(record,'character.routine','routine',value);},
      registerInteraction:value=>{if(!value||['create','close'].some(key=>typeof value[key]!=='function'))throw Error('本地互动贡献无效');return this.register(record,'character.interaction','interaction',value);},
      registerReminders:value=>{if(!value||['tick','command','close'].some(key=>typeof value[key]!=='function'))throw Error('提醒贡献无效');return this.register(record,'character.reminders','reminders',value);},
      registerProactive:value=>{if(!value||['tick','status','noteUser','cancel','receipt','sendSignal','preview','close'].some(key=>typeof value[key]!=='function'))throw Error('主动关心贡献无效');return this.register(record,'character.proactive','proactive',value);},
      registerMemory:value=>{if(!value||['retrieve','afterChat','extract','command','probe','close'].some(key=>typeof value[key]!=='function'))throw Error('记忆贡献无效');return this.register(record,'character.memory','memory',value);},
      registerDialogue:value=>{if(!value||['create','probe','close'].some(key=>typeof value[key]!=='function'))throw Error('角色对话贡献无效');return this.register(record,'character.dialogue','dialogue',value);},
      registerUI:value=>{
        const item=UI.validate(value),slot=v=>[v.kind,v.scope,v.kind==='settings'?v.section+':'+v.block:v.page||v.command].join(':');
        if([...this.contributions].some(([key,entry])=>key.startsWith('ui.contributions:')&&slot(entry.value)===slot(item)))throw Error('界面贡献目标重复');
        const release=this.register(record,'ui.contributions',item.id,item);record.hasUI=true;return release;
      },
      dependency:(capability,key)=>{const owner=this.owner(capability,key);if(!owner||!Object.hasOwn(d.dependencies,owner))throw Error('依赖能力未声明或未启动');return this.get(capability,key);},
      own:dispose=>{if(!record.accepting||typeof dispose!=='function')throw Error('插件不能再登记资源');record.resources.push({dispose,done:false});}
    });
    try{
      record.instance=d.create(services);
      if(record.instance&&typeof record.instance.then==='function'){
        // A malformed asynchronous constructor must be observed too. Its late
        // continuation cannot register contributions after admission is revoked.
        record.pending=Promise.resolve(record.instance).then(instance=>{record.instance=instance;});
        record.pending.catch(()=>{});throw Error('插件构造必须同步完成');
      }
      if(!record.instance||['start','stop','dispose'].some(method=>typeof record.instance[method]!=='function'))throw Error('插件生命周期无效');
      await this.stage(record,'启动',()=>record.instance.start());
      for(const item of d.ui||[])services.registerUI(item);
      record.status='running';if(record.hasUI)this.uiRevision++;this.failures.delete(id);this.event(id,'started');
    }catch(error){
      record.accepting=false;record.abort.abort();for(const release of record.releases)release();
      this.failures.set(id,'插件启动失败；贡献已撤销，可重试启用。');record.status='failed';this.event(id,'failed');
      try{await this._stop(id);}catch{this.failures.set(id,'插件启动失败，资源未释放；请重试停用。');}
      throw error;
    }
  }
  async _stop(id){
    const record=this.instances.get(id);if(!record)return;
    for(const use of record.uses){const status=use.runtime?.view?.();if(status?.writable===false&&['stopped','failed','cancelled'].includes(status.phase))record.uses.delete(use);}
    if(record.uses.size)throw Error('插件仍被运行中的角色使用，请先保存并停止角色');
    record.status='stopping';record.accepting=false;record.abort.abort();for(const release of record.releases)release();
    try{
      if(record.pending){const pending=record.pending;await this.stage(record,'等待任务',()=>pending);}
      if(!record.stopped)await this.stage(record,'停止',async()=>{await record.instance?.stop?.();record.stopped=true;});
      for(const resource of [...record.resources].reverse())if(!resource.done)await this.stage(record,'释放资源',async()=>{await resource.dispose();resource.done=true;});
      if(!record.disposed)await this.stage(record,'释放',async()=>{await record.instance?.dispose?.();record.disposed=true;});
      this.instances.delete(id);this.event(id,'stopped');
    }catch(error){record.status='stop-failed';this.failures.set(id,'插件停止或释放未完成，请重试停用。');this.event(id,'stop-failed');throw error;}
  }
  sync(){return this.enqueue(async()=>{
    if(this.closed)return;const {data}=this.repository.core();
    for(const id of this.definitions.keys())if(data.plugins?.[id]!==false&&!this.failures.has(id))try{await this._start(id,data);}catch{if(!this.failures.has(id))this.failures.set(id,'依赖缺失、停用或版本不兼容；请检查依赖后重试。');}
  });}
  view(){
    const {data,revision}=this.repository.core();return {revision,items:[...this.definitions.values()].map(d=>({id:d.id,name:d.name,description:d.description,version:d.version,apiVersion:d.apiVersion,scope:d.scope,capabilities:[...d.capabilities],dependencies:Object.keys(d.dependencies).map(id=>({id,name:this.definitions.get(id)?.name||id,...d.dependencies[id]})),enabled:data.plugins?.[d.id]!==false,status:this.instances.get(d.id)?.status|| (this.failures.has(d.id)?'failed':'disabled'),error:this.failures.get(d.id)||'',inUse:this.instances.get(d.id)?.uses.size||0,builtin:true})),events:[...this.events]};
  }
  toggle(id,enabled,revision,{beforeStop}={}){return this.enqueue(async()=>{
    if(this.closed)throw Error('插件宿主已关闭');if(!this.definitions.has(id)||typeof enabled!=='boolean')throw Error('插件或启用状态无效');
    const {data,revision:current}=this.repository.core();if(current!==revision)throw Error('插件设置已改变，请重新载入');
    const next=clone(data),changed=enabled?this.order([id]):[id];next.plugins={...next.plugins};
    if(!enabled){
      const dependents=[...this.definitions.values()].filter(d=>d.id!==id&&data.plugins?.[d.id]!==false&&Object.hasOwn(d.dependencies,id));
      if(dependents.length)throw Error('请先停用依赖此插件的功能：'+dependents.map(d=>d.name).join('、'));
      if(beforeStop)await beforeStop(id);if(this.repository.core().revision!==current)throw Error('插件设置已改变，请重新载入');
    }
    for(const key of changed)next.plugins[key]=enabled;
    if(id==='business.care'&&enabled)next.careResumedAt=Date.now();
    const running=new Set([...this.instances].filter(([,r])=>r.status==='running').map(([key])=>key));
    try{
      if(enabled){for(const key of changed){this.failures.delete(key);if(this.instances.get(key)?.status!=='running')await this._stop(key);await this._start(key,next);}}
      else{await this._stop(id);this.failures.delete(id);}
      this.repository.writeCore(next,current);
    }catch(error){
      // Failed stops remain owned and retryable. Never restart over live resources.
      for(const key of [...changed].reverse())if(!running.has(key)&&this.instances.get(key)?.status==='running')try{await this._stop(key);}catch{}
      for(const key of changed)if(running.has(key)&&!this.instances.has(key))try{await this._start(key,data);}catch{}
      throw error;
    }
    return this.view();
  });}
  context(id,value){const fn=this.get('prompt.context',id);return fn?fn(clone(value)):null;}
  launch(selection){
    const owner=this.owner('character.runtime','desktop'),create=this.get('character.runtime','desktop');if(!owner||!create)throw Error('请先在插件启用“桌面陪伴”及其依赖');
    const record=this.instances.get(owner),use={};record.uses.add(use);let runtime;
    try{runtime=create(selection);use.runtime=runtime;if(!runtime?.ready||typeof runtime.stop!=='function')throw Error('桌面陪伴返回了无效运行实例');}catch(error){record.uses.delete(use);throw error;}
    const release=result=>{if(result?.closed===true||result?.writable===false&&['failed','stopped','cancelled'].includes(result.phase))record.uses.delete(use);return result;};
    return Object.freeze({context:runtime.context,ready:Promise.resolve(runtime.ready).then(release),view:()=>runtime.view?.(),show:()=>runtime.show?.(),hide:()=>runtime.hide?.(),chat:()=>runtime.chat?.(),command:(name,input)=>runtime.command?.(name,input),prepareClose:()=>runtime.prepareClose?.()??true,stop:async options=>release(await runtime.stop(options))});
  }
  dispose(){return this.enqueue(async()=>{for(const id of [...this.instances.keys()].reverse())await this._stop(id);this.closed=true;});}
}
module.exports={PluginHost};
