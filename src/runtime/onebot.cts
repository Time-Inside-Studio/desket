// @ts-nocheck — Existing JavaScript contracts need explicit types.
const http=require('node:http'),crypto=require('node:crypto');
const {request}=require('./model-routes.cjs');
const serviceURL = value => require('./model-url.cjs').serviceURL(value, 'qq');
const Media=require('./qq-media.cjs');
const account=value=>{const s=String(value??'');if(!/^[1-9]\d{4,14}$/.test(s))throw new Error('QQ 账号须为5–15位数字');return s;};
function config(input,old={}){
  for(const field of ['enabled','proactive'])if(input[field]!==undefined&&typeof input[field]!=='boolean')throw new Error('QQ 开关格式无效');
  const q={baseUrl:String(input.baseUrl??old.baseUrl??'http://127.0.0.1:3000').trim(),player:String(input.player??old.player??''),self:old.self||'',binding:old.binding||'',eventPort:Number(input.eventPort??old.eventPort??3001),enabled:(input.enabled??old.enabled)===true,proactive:(input.proactive??old.proactive)===true,quietStart:Number(input.quietStart??old.quietStart??23),quietEnd:Number(input.quietEnd??old.quietEnd??8),minHours:Number(input.minHours??old.minHours??2),maxHours:Number(input.maxHours??old.maxHours??6)};
  q.targetKind=(input.targetKind??old.targetKind)==='group'?'group':'private';
  q.targetId=q.targetKind==='group'?String(input.targetId??old.targetId??''):q.player;
  if(q.targetKind==='group'){q.player='';if(q.targetId)account(q.targetId);}
  serviceURL(q.baseUrl);if(q.baseUrl.length>500)throw new Error('桥接地址过长');if(q.player)account(q.player);
  if(!Number.isInteger(q.eventPort)||q.eventPort<1024||q.eventPort>65535||![q.quietStart,q.quietEnd].every(n=>Number.isInteger(n)&&n>=0&&n<=23)||!Number.isFinite(q.minHours)||!Number.isFinite(q.maxHours)||q.minHours<0.5||q.maxHours>24||q.maxHours<q.minHours)throw new Error('端口、静默时段或主动间隔无效');
  return q;
}
function fingerprint(q,token,secret){return crypto.createHash('sha256').update(JSON.stringify([q.baseUrl,q.targetKind==='group'?['group',q.targetId]:q.player,q.self,q.eventPort,token,secret])).digest('hex');}
function websocket(q){return /^wss?:/i.test(q.baseUrl);}
async function action(q,token,name,body={},signal,socket){
  if(!['get_login_info','send_private_msg','send_group_msg'].includes(name))throw new Error('不支持的桥接操作');const url=serviceURL(q.baseUrl);url.pathname=url.pathname.replace(/\/+$/,'')+'/'+name;
  const result=socket?await socket.request(name,body,signal):await request(url.href,{key:token,body,signal,timeoutMs:8000});
  if(result.status!=='ok'||result.retcode!==0){const error=new Error('OneBot 操作未成功（'+(Number.isInteger(result.retcode)?result.retcode:'未知状态')+'）');error.definitive=result.status==='failed'&&Number.isInteger(result.retcode)&&result.retcode!==0;throw error;}
  if(name==='get_login_info'){account(result.data?.user_id);return {self:String(result.data.user_id),nickname:String(result.data.nickname||'').slice(0,100)};}
  if(!result.data?.message_id)throw new Error('桥接未返回发送消息 ID，送达状态不明');return {messageId:String(result.data.message_id)};
}
function privateMessage(event,q,now=Date.now()){
  const group=q.targetKind==='group';
  if(event?.post_type!=='message'||event.message_type!==(group?'group':'private')||String(event.self_id)!==q.self||String(event.user_id)===q.self)return null;
  if(group){
    if(!q.targetId||String(event.group_id)!==q.targetId||!/^\d+$/.test(String(event.user_id)))return null;
    const mentioned=Array.isArray(event.message)
      ? event.message.some(part=>part?.type==='at'&&String(part.data?.qq)===q.self)
      : typeof event.message==='string'&&Array.from(event.message.matchAll(/\[CQ:at,([^\]]+)\]/g)).some(match=>match[1].split(',').includes('qq='+q.self));
    if(!mentioned)return null;
  }else if(String(event.user_id)!==q.player)return null;
  if(!Number.isInteger(event.time)||event.time*1000<now-86400000||event.time*1000>now+300000)return null;
  const messageId=String(event.message_id??'');if(!/^-?\d{1,30}$/.test(messageId))return null;
  const parsed=Media.segments(event.message);
  if(!parsed?.text||parsed.text.length>2000)return null;return {id:'qq:'+q.self+':'+(group?'group:'+q.targetId+':':'')+messageId,...parsed,time:event.time*1000,role:'user',channel:'qq'};
}
class Receiver{
  constructor({secret,onEvent,onError=()=>{}}){this.secret=secret;this.onEvent=onEvent;this.onError=onError;this.pending=new Set();this.stopping=false;}
  async start(port){
    if(!this.secret)throw new Error('请设置事件上报签名密钥');
    if(this.stopping||this.server)throw new Error('事件监听已停止或已启动');
    const server=this.server=http.createServer((req,res)=>{
      const task=receive(req,res);this.pending.add(task);
      task.then(()=>this.pending.delete(task),()=>this.pending.delete(task));
    });
    const receive=async(req,res)=>{
      try{
        if(this.stopping){res.writeHead(503).end();return;}
        if(req.method!=='POST'||req.url!=='/onebot/events'){res.writeHead(404).end();return;}
        let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>65536){res.writeHead(413).end();req.destroy();return;}chunks.push(chunk);}
        const bytes=Buffer.concat(chunks),signature=req.headers['x-signature'],expected='sha1='+crypto.createHmac('sha1',this.secret).update(bytes).digest('hex');
        if(typeof signature!=='string'||signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected))){res.writeHead(401).end();return;}
        let event;try{event=JSON.parse(bytes);}catch{res.writeHead(400).end();return;}
        if(this.stopping){res.writeHead(503).end();return;}
        await this.onEvent(event);res.writeHead(204).end();
      }catch{if(!res.headersSent)res.writeHead(503).end();else res.end();}
    };server.requestTimeout=5000;server.headersTimeout=5000;server.maxConnections=16;
    this.startTask=new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);server.on('error',()=>{if(!this.stopping)this.onError('事件监听出错');});resolve();});});
    await this.startTask;
  }
  stop(){
    if(this.closeTask)return this.closeTask;
    this.stopping=true;const server=this.server;this.server=null;
    this.closeTask=(async()=>{
      // listen() may still be pending. Close the actual server after it settles,
      // then wait for callbacks already admitted before declaring it released.
      await this.startTask?.catch(()=>{});
      if(server)await new Promise((resolve,reject)=>{server.close(error=>error&&error.code!=='ERR_SERVER_NOT_RUNNING'?reject(error):resolve());server.closeAllConnections();});
      while(this.pending.size)await Promise.allSettled(this.pending);
    })();
    this.closeTask.catch(()=>{});return this.closeTask;
  }
}
module.exports={config,account,fingerprint,action,websocket,privateMessage,Receiver};
