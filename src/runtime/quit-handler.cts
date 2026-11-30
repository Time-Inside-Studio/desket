// @ts-nocheck — Existing JavaScript contracts need explicit types.
function quitHandler({app,confirm,prepare,flush,finish,onError=console.error}){
  let pending=false,ready=false;
  return function beforeQuit(event){
    if(ready){finish();return;}
    event.preventDefault();
    if(pending)return;
    pending=true;
    Promise.resolve().then(confirm).then(async approved=>{
      if(!approved)return;
      // Do not tear down the tray or disable IPC before discard is approved.
      try{prepare();await flush();}catch(error){onError(error);}
      ready=true;app.quit();
    }).catch(onError).finally(()=>{pending=false;});
  };
}
module.exports={quitHandler};
