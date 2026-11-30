function chatDelivery(channel,window=null){
  if(channel==='qq')return {surface:'none'};
  return window?{surface:'scene',window}:{surface:'desktop'};
}
function resolveDelivery(delivery,sceneWindow){
  if(delivery.surface==='scene'){
    const w=delivery.window;
    return w&&w===sceneWindow&&!w.isDestroyed()&&!w.webContents.isDestroyed()?'scene':'none';
  }
  // Desktop replies received during a scene must not reappear on leaving it.
  return delivery.surface==='desktop'&&!sceneWindow?'desktop':'none';
}
function readySpeech(window,{state,line,wanted,sendState,setRenderActivity}){
  // DOM load precedes asynchronous fonts/voice setup. Resend after listeners
  // exist, so an intervening reply and its appearance events cannot be lost.
  window.__activityKey=null;sendState(window,state);
  if(wanted&&line)window.webContents.send('pet:speech',line);
  setRenderActivity();
}
module.exports={chatDelivery,resolveDelivery,readySpeech};
