// Application-owned routing. A renderer never selects its own runtime.
function createRuntimeServices({ipcMain,globalShortcut,app,initialShortcuts=undefined,onFocus=(_id?: string)=>{},onChange=()=>{},onVisibilityFailure=(_result?: any)=>{},diagnostics,webContents=()=>require('desket-host').webContents}){
  const { roleShortcuts, roleShortcutActions, defaultShortcuts, formatShortcut }: typeof import('../../shared/contracts/desktop-shortcuts') = require('../desktop-shortcuts.cjs');
  let bindings = initialShortcuts ?? defaultShortcuts(process.platform === 'darwin');
  const routes=new Map(),events=new Map(),owners=new Map(),roles=new Map(),shortcuts=new Map(),connections=new Map(),subscriptions=new Map(),listenerFailures=new Map();let focused=null,audio=null,audioLease=null,windowsHidden=false,quiet=false;let visibilityTask:Promise<unknown>=Promise.resolve();
  const tracedCalls=new Set(['chat:send','appearance:manual','pet:action','pet:touch','pet:part','panel:open','mini:open']);
  const tracedEvents=new Set(['pet:touch','pet:part','pet:menu','drag:start','drag:end','mini:open','panel:open']);
  function reportFailure(owner,entry,name,error){
    if(!diagnostics||['scope-stopped','cancelled'].includes(error?.code))return;
    const key=owner+'|'+name,now=Date.now(),previous=listenerFailures.get(key)||{time:0,count:0};previous.count++;
    if(now-previous.time>=10000){diagnostics.event('interaction.handler.failed',{module:'interaction',category:'error',level:'error',status:'failed',scope:{...entry.scope,instanceId:owner},details:{channel:name,count:previous.count},error});previous.time=now;previous.count=0;}
    listenerFailures.set(key,previous);
  }
  function shortcutLabels() {
    return Object.fromEntries(roleShortcutActions.map(action => [
      action, formatShortcut(bindings[action], process.platform === 'darwin'),
    ]));
  }

  function shortcutStatus() {
    const active = [...roles.values()].filter(role => !role.paused && role.actions);
    return Object.fromEntries(roleShortcutActions.map(action => {
      const key = bindings[action];
      const enabled = active.some(role => role.actions[roleShortcuts[action]]);
      return [key, enabled ? shortcuts.get(key)?.status ?? 'unavailable' : 'idle'];
    }));
  }

  function registerShortcuts(id, role) {
    if (role.paused || !role.actions) return;
    for (const action of roleShortcutActions) {
      // Role callbacks keep their original identifiers independently of the system binding.
      const handler = roleShortcuts[action];
      const key = bindings[action];
      if (!role.actions[handler] || shortcuts.has(key)) continue;
      const entry = { status: 'pending' };
      shortcuts.set(key, entry);
      try {
        const accepted = globalShortcut.register(key, () => {
          if (shortcuts.get(key) !== entry) return;
          if (action === 'visibility') {
            void toggleWindows();
            return;
          }
          const target = roles.get(focused);
          const callback = target?.actions?.[handler];
          if (callback && !target.paused) Promise.resolve().then(() => {
            if (shortcuts.get(key) === entry && roles.get(focused) === target && !target.paused)
              return target.run(callback);
          }).catch(error => reportFailure(focused, target, 'shortcut', error));
        });
        if (accepted) continue;
      } catch (error) {
        reportFailure(id, role, 'shortcut', error);
      }
      shortcuts.delete(key);
      role.actions.shortcutRejected?.(key);
    }
  }

  function setShortcutBindings(next: typeof bindings) {
    const previous = bindings;
    bindings = next;
    for (const action of roleShortcutActions) {
      const oldKey = previous[action];
      if (oldKey !== next[action] && shortcuts.delete(oldKey)) globalShortcut.unregister(oldKey);
    }
    for (const [id, role] of roles) registerShortcuts(id, role);
    for (const role of roles.values()) if (!role.paused) role.actions?.shortcutsChanged?.();
    onChange();
  }
  app?.on('desket:shortcut-registered', key => {
    if (!shortcuts.has(key)) return;
    shortcuts.get(key).status = 'ready';
    for (const role of roles.values()) if (!role.paused) role.actions?.shortcutRegistered?.(key);
    onChange();
  });
  app?.on('desket:shortcut-rejected', key => {
    if (!shortcuts.delete(key)) return;
    for (const role of roles.values()) if (!role.paused) role.actions?.shortcutRejected?.(key);
    onChange();
  });
  function focus(id){if(!roles.has(id)||roles.get(id).paused||focused===id)return;focused=id;onFocus(id);onChange();}
  function setQuiet(value){quiet=!!value;const next=quiet;for(const [id,role] of roles)if(!role.paused&&role.actions?.quietChanged)Promise.resolve().then(()=>role.run(()=>role.actions.quietChanged(next))).catch(error=>reportFailure(id,role,'quiet',error));onChange();return quiet;}
  function allowQuiet(expected,value){if(quiet===expected)setQuiet(value);return quiet;}
  function reportVisibility(failures,hidden){
    if(!failures.length)return;
    try{onVisibilityFailure({hidden,failures});}catch{}
  }
  let chatVisibility;
  function attachChatVisibility(adapter) { chatVisibility = adapter; }
  function changeWindows(target){
    visibilityTask=visibilityTask.catch(()=>{}).then(async()=>{
      const hiding=target===null?!windowsHidden:target;if(hiding===windowsHidden)return {hidden:windowsHidden};windowsHidden=hiding;onChange();
      const failures=[];
      if (chatVisibility) {
        try {
          const errors = hiding ? chatVisibility.hide() : chatVisibility.restore();
          if (errors.length) failures.push({ instanceId: 'Desket', count: errors.length });
        } catch { failures.push({ instanceId: 'Desket', count: 1 }); }
      }
      const targets=[...roles];for(const [id,role] of targets){
        if(roles.get(id)!==role)continue;
        if(role.paused)continue;
        try{
          if(hiding&&!role.actions?.hideAll)role.wasVisible=!!role.actions?.visible?.();
          const action=hiding?(role.actions?.hideAll||role.actions?.hide):(role.actions?.showAll||(role.wasVisible?role.actions?.show:null));
          if(action){const result=await role.run(action);if(Array.isArray(result)&&result.length){failures.push({instanceId:id,count:result.length});for(const error of result)reportFailure(id,role,'visibility',error);}}
        }catch(error){failures.push({instanceId:id,count:1});reportFailure(id,role,'visibility',error);}
        if(!hiding)role.wasVisible=false;
      }
      const result={hidden:windowsHidden,failures};onChange();reportVisibility(failures,windowsHidden);return result;
    });
    return visibilityTask;
  }
  function toggleWindows(){return changeWindows(null);}
  function register(id,{run=fn=>fn(),scope={}}={}){
    if(roles.has(id))throw Error('instance-active');const role={run,scope,handles:new Set(),listeners:new Set(),windows:new Set(),actions:null,subscriptions:[],paused:false};roles.set(id,role);
    const ipc={
      handle(name,fn){
        if(!routes.has(name)){routes.set(name,new Map());ipcMain.handle(name,(event,...args)=>{
          const owner=owners.get(event.sender?.id),target=routes.get(name)?.get(owner),entry=roles.get(owner);
          if(!entry||entry.paused||!target||event.sender.isDestroyed()||event.senderFrame!==event.sender.mainFrame)throw Error('角色窗口已停止或无权执行此操作');
          if(['chat:send','appearance:manual','pet:action','panel:open','mini:open'].includes(name))focus(owner);
          const invoke=()=>entry.run(()=>target(event,...args));
          return diagnostics&&tracedCalls.has(name)?diagnostics.operation('interaction',name,invoke,{...entry.scope,instanceId:owner,traceId:require('node:crypto').randomUUID()}):invoke();
        });}
        if(routes.get(name).has(id))throw Error('duplicate-role-handler');routes.get(name).set(id,fn);role.handles.add(name);
      },
      removeHandler(name){routes.get(name)?.delete(id);role.handles.delete(name);if(routes.get(name)?.size===0){ipcMain.removeHandler(name);routes.delete(name);}},
      on(name,fn){
        if(!events.has(name)){const subscribers=new Map(),listener=(event,...args)=>{
          const owner=owners.get(event.sender?.id),entry=roles.get(owner);if(!entry||entry.paused||event.sender.isDestroyed()||event.senderFrame!==event.sender.mainFrame)return;
          const handlers=subscribers.get(owner);if(!handlers)return;
          if(['drag:start','pet:menu','panel:open','mini:open'].includes(name))focus(owner);
          for(const handler of handlers)Promise.resolve().then(()=>{
            const invoke=()=>entry.run(()=>handler(event,...args));
            return diagnostics&&tracedEvents.has(name)?diagnostics.operation('interaction',name,invoke,{...entry.scope,instanceId:owner,traceId:require('node:crypto').randomUUID()}):invoke();
          }).catch(error=>{if(!tracedEvents.has(name))reportFailure(owner,entry,name,error);});
        };events.set(name,{subscribers,listener});ipcMain.on(name,listener);}
        const subscribers=events.get(name).subscribers;if(!subscribers.has(id))subscribers.set(id,new Set());subscribers.get(id).add(fn);role.listeners.add(name);return ipc;
      },
      removeListener(name,fn){const entry=events.get(name);entry?.subscribers.get(id)?.delete(fn);if(entry?.subscribers.get(id)?.size===0){entry.subscribers.delete(id);role.listeners.delete(name);}if(entry&&entry.subscribers.size===0){ipcMain.removeListener(name,entry.listener);events.delete(name);}return ipc;}
    };
    function release(){
      for(const cancel of role.subscriptions.splice(0))cancel();
      for(const name of Array.from(role.handles))ipc.removeHandler(name);
      for(const name of Array.from(role.listeners))for(const fn of Array.from(events.get(name)?.subscribers.get(id)||[]))ipc.removeListener(name,fn);
      for(const wc of role.windows)if(owners.get(wc)===id)owners.delete(wc);
      for(const [key,owner] of connections)if(owner===id)connections.delete(key);
      for(const key of listenerFailures.keys())if(key.startsWith(id+'|'))listenerFailures.delete(key);
      if(audio?.owner===id)audio=null;let audioError;if(audioLease?.id===id)try{audioLease.release();}catch(error){audioError=error;}roles.delete(id);if(focused===id)focused=[...roles.keys()].at(-1)||null;
      if(!roles.size){for(const key of shortcuts.keys())globalShortcut.unregister(key);shortcuts.clear();}onChange();if(audioError)throw audioError;
    }
    return {ipc,focus:()=>focus(id),pause(){role.paused=true;},
      window(window){const wc=window.webContents;if(owners.has(wc.id))throw Error('window-already-owned');owners.set(wc.id,id);role.windows.add(wc.id);window.on('focus',()=>focus(id));wc.once('destroyed',()=>{owners.delete(wc.id);role.windows.delete(wc.id);});},
      subscribe(emitter,name,fn){let names=subscriptions.get(emitter);if(!names){names=new Map();subscriptions.set(emitter,names);}let entry=names.get(name);if(!entry){const subscribers=new Map(),listener=(...args)=>{for(const [id,handlers]of subscribers)for(const handler of handlers)Promise.resolve().then(()=>!roles.get(id)?.paused&&roles.get(id)?.run(()=>handler(...args))).catch(()=>{});};entry={subscribers,listener};names.set(name,entry);emitter.on(name,listener);}if(!entry.subscribers.has(id))entry.subscribers.set(id,new Set());entry.subscribers.get(id).add(fn);const cancel=()=>{entry.subscribers.get(id)?.delete(fn);if(!entry.subscribers.get(id)?.size)entry.subscribers.delete(id);if(!entry.subscribers.size){emitter.removeListener(name,entry.listener);names.delete(name);if(!names.size)subscriptions.delete(emitter);}};role.subscriptions.push(cancel);return cancel;},
      actions(actions){role.actions=actions;if(windowsHidden&&actions.hideAll){visibilityTask=visibilityTask.catch(()=>{}).then(async()=>{if(!windowsHidden||roles.get(id)!==role||role.paused)return;try{const result=await role.run(actions.hideAll);if(Array.isArray(result)&&result.length){for(const error of result)reportFailure(id,role,'visibility',error);reportVisibility([{instanceId:id,count:result.length}],true);}}catch(error){reportFailure(id,role,'visibility',error);reportVisibility([{instanceId:id,count:1}],true);}});}registerShortcuts(id, role);onChange();},
      connection(key){const existing=connections.get(key);if(existing&&existing!==id)throw Error('此QQ连接已由另一位运行角色使用，请先停止该连接的角色');connections.set(key,id);return ()=>{if(connections.get(key)===id)connections.delete(key);};},
      muteExcept(wcId){const contents=webContents();if(audioLease&&audioLease.id!==id||!audioLease&&audio&&focused!==id&&audio.owner!==id){contents.fromId(wcId)?.setAudioMuted(true);return;}audio={owner:id,wcId};for(const wc of owners.keys()){const window=contents.fromId(wc);if(window&&!window.isDestroyed())window.setAudioMuted(wc!==wcId);}},
      audioEnded(wcId){if(audio?.wcId===wcId)audio=null;},
      release,
    };
  }
  function reserveAudio(id,{external=false}={}){
    if(!external&&(!roles.has(id)||roles.get(id).paused)||audioLease)throw Error('共同发言音频正在使用');
    const contents=webContents(),saved=new Map(),lease={id,release};audioLease=lease;
    try{for(const [wc,owner]of owners){const window=contents.fromId(wc);if(window&&!window.isDestroyed()){saved.set(wc,window.isAudioMuted());window.setAudioMuted(owner!==id);}}}
    catch(error){try{release();}catch{}throw error;}
    function release(){if(audioLease!==lease)return;audioLease=null;let failure;for(const [wc,muted]of saved)try{const window=contents.fromId(wc);if(window&&!window.isDestroyed())window.setAudioMuted(muted);}catch(error){failure||=error;}if(audio?.owner===id)audio=null;if(failure)throw failure;}
    return release;
  }
  return Object.freeze({register,focus,hasConnection:key=>connections.has(key),shortcutStatus,shortcutLabels,shortcutBindings:()=>bindings,setShortcutBindings,attachChatVisibility,toggleWindows,setWindowsHidden:value=>changeWindows(!!value),windowsHidden:()=>windowsHidden,setQuiet,allowQuiet,quiet:()=>quiet,reserveAudio,reserveStoryAudio:id=>reserveAudio(id,{external:true}),inspect:()=>({roles:roles.size,windows:owners.size,handlers:routes.size,listeners:events.size,shortcuts:shortcuts.size,connections:connections.size,systemListeners:[...subscriptions.values()].reduce((n,m)=>n+m.size,0),audioOwner:audio?.owner||null,worldAudioOwner:audioLease?.id||null,focused})});
}
function releaseRoleResources(roleRoutes,requestBudget,instanceId){try{roleRoutes?.release();}finally{requestBudget.release(instanceId);}}
module.exports={createRuntimeServices,releaseRoleResources};
