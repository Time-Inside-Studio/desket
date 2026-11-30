// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Coalesce touches while an already-authorized library job is running.
class TouchWaiter {
  constructor(){this.pending=null;}
  wait(promise,request,{valid,ready,failed,settled}){
    const token={request};this.pending=token;
    Promise.resolve(promise).then(()=>{
      if(this.pending!==token)return;
      this.pending=null;
      try{if(valid(request))ready(request);}finally{settled?.();}
    },()=>{
      if(this.pending!==token)return;
      this.pending=null;
      try{if(valid(request))failed?.(request);}finally{settled?.();}
    });
  }
  cancel(){this.pending=null;}
}
module.exports={TouchWaiter};
