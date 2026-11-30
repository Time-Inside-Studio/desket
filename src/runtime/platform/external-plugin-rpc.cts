// @ts-nocheck — Existing JavaScript contracts need explicit types.
// P0 read-only admission prototype. Transport identity is supplied by the host.
const C=require('./external-plugin-contract.cjs');
class ExternalPluginRPC{
  constructor({pluginId,senderId,frameURL,grants=[],targets=[],readState,timeoutMs=C.LIMITS.timeoutMs}){
    C.need(typeof pluginId==='string'&&Number.isSafeInteger(senderId)&&typeof frameURL==='string'&&typeof readState==='function','INVALID_BINDING');
    C.need(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=30000,'INVALID_BINDING');
    this.pluginId=pluginId;this.senderId=senderId;this.frameURL=frameURL;this.grants=new Set(grants);this.targets=new Set(targets);this.readState=readState;this.timeoutMs=timeoutMs;
    this.active=true;this.epoch=0;this.pending=new Map();this.seen=new Set();this.windowStart=0;this.windowCount=0;
  }
  revoke(){this.active=false;this.epoch++;for(const controller of this.pending.values())controller.abort();}
  async receive(binding,wire){
    let requestId=null,controller,timer;
    try{
      C.need(this.active,'SESSION_REVOKED');
      C.need(binding?.senderId===this.senderId&&binding.mainFrame===true&&binding.frameURL===this.frameURL,'INVALID_SENDER');
      const now=Date.now();if(now-this.windowStart>=1000){this.windowStart=now;this.windowCount=0;}
      C.need(++this.windowCount<=C.LIMITS.requestsPerSecond,'RATE_LIMITED');
      C.need(typeof wire==='string'&&Buffer.byteLength(wire,'utf8')<=C.LIMITS.wireBytes,'LIMIT_EXCEEDED');
      const req=C.assert('request',C.parse(Buffer.from(wire),C.LIMITS.wireBytes));requestId=req.requestId;
      C.need(!this.seen.has(requestId)&&!this.pending.has(requestId),'DUPLICATE_REQUEST');
      C.need(this.pending.size<C.LIMITS.inflight,'BUSY');
      this.seen.add(requestId);if(this.seen.size>C.LIMITS.requestHistory)this.seen.delete(this.seen.values().next().value);
      const epoch=this.epoch;controller=new AbortController();this.pending.set(requestId,controller);
      let value;
      if(req.method==='capabilities.get')value={sdkVersion:C.SDK_VERSION,permissions:[...this.grants].sort()};
      else{
        C.need(this.grants.has('state.read'),'PERMISSION_DENIED');C.need(this.targets.has(req.args.target),'SCOPE_DENIED');
        const aborted=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(C.fault(this.active?'TIMEOUT':'SESSION_REVOKED')),{once:true}));
        timer=setTimeout(()=>controller.abort(),this.timeoutMs);
        value=await Promise.race([Promise.resolve().then(()=>this.readState(req.args.target,{signal:controller.signal})),aborted]);
      }
      C.need(this.active&&epoch===this.epoch&&!controller.signal.aborted,'SESSION_REVOKED');
      const response=JSON.stringify({protocol:C.PROTOCOL,requestId,ok:true,value});
      C.need(Buffer.byteLength(response)<=C.LIMITS.wireBytes,'LIMIT_EXCEEDED');return response;
    }catch(error){
      const allowed=new Set(['SESSION_REVOKED','INVALID_SENDER','RATE_LIMITED','LIMIT_EXCEEDED','INVALID_JSON','INVALID_CONTRACT','DUPLICATE_REQUEST','BUSY','PERMISSION_DENIED','SCOPE_DENIED','TIMEOUT']);
      return JSON.stringify({protocol:C.PROTOCOL,requestId,ok:false,error:{code:allowed.has(error?.code)?error.code:'HOST_ERROR'}});
    }finally{clearTimeout(timer);if(controller&&this.pending.get(requestId)===controller)this.pending.delete(requestId);}
  }
}
module.exports={ExternalPluginRPC};
