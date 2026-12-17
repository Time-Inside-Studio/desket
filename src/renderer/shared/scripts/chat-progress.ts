(()=>{
  type ChatProgressState = {busy: boolean;chatPending?: {phaseStarted?: number;time?: number;phase?: string}};
  type ChatProgressApi = {get(): Promise<ChatProgressState>;onUpdate(callback:(state:ChatProgressState)=>void):()=>void};
  const api=(window as Window & {desket?:ChatProgressApi}).desket,node=document.getElementById('chat-status')||document.getElementById('status');if(!api||!node)return;
  let state: ChatProgressState | null = null;api.get().then(s=>state=s);api.onUpdate(s=>state=s);
  const timer=setInterval(()=>{
    if(!state?.busy||!state.chatPending||!/^(判断表现|准备画面|生成台词|等待回复|示例角色正在回应)/.test(node.textContent||''))return;
    const seconds=Math.max(0,Math.floor((Date.now()-(state.chatPending.phaseStarted||state.chatPending.time))/1000));
    node.textContent=(state.chatPending.phase||'等待回复')+'… '+seconds+' 秒';
  },500);
  window.addEventListener('beforeunload',()=>clearInterval(timer));
})();
