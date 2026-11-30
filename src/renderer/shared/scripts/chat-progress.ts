// @ts-nocheck — Legacy browser script or shared CommonJS module.
(()=>{
  const api=window.desket,node=document.getElementById('chat-status')||document.getElementById('status');if(!api||!node)return;
  let state=null;api.get().then(s=>state=s);api.onUpdate(s=>state=s);
  const timer=setInterval(()=>{
    if(!state?.busy||!state.chatPending||!/^(判断表现|准备画面|生成台词|等待回复|示例角色正在回应)/.test(node.textContent))return;
    const seconds=Math.max(0,Math.floor((Date.now()-(state.chatPending.phaseStarted||state.chatPending.time))/1000));
    node.textContent=(state.chatPending.phase||'等待回复')+'… '+seconds+' 秒';
  },500);
  window.addEventListener('beforeunload',()=>clearInterval(timer));
})();
