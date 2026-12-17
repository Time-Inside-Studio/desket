// Coalesce touches while an already-authorized library job is running.
class TouchWaiter<Request> {
  pending:{request:Request}|null=null;
  wait(promise:PromiseLike<unknown>,request:Request,{valid,ready,failed,settled}:{
    valid(request:Request):boolean;
    ready(request:Request):void;
    failed?(request:Request):void;
    settled?():void;
  }){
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
