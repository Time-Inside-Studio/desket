const crypto=require('node:crypto');
let current;
async function bootstrap(args=process.argv){
  if(!args.includes('--supervised-engine'))return null;
  const io=await require('./supervisor-channel.cjs').connect(args);
  const context=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{off();reject(Error('稳定启动器未提供有效会话'));},15000);const off=io.on(v=>{if(v.event!=='host-bootstrap')return;clearTimeout(timer);off();resolve(v.context);});});
  const pending=new Map();io.on(v=>{if(v.event!=='host-reply'||!pending.has(v.id))return;const p=pending.get(v.id);pending.delete(v.id);clearTimeout(p.timer);v.error?p.reject(Error(v.error)):p.resolve(v.result);});
  current={context,request(action,input={}){return new Promise((resolve,reject)=>{const id=crypto.randomUUID(),timer=setTimeout(()=>{pending.delete(id);reject(Error('更新操作未能完成，请检查启动器状态。'));},120000);pending.set(id,{resolve,reject,timer});io.send({kind:'host-request',id,action,input});});}};return context;
}
function get(){return current;}
async function relaunch(app){if(current){const r=await current.request('restart');if(!r.accepted)throw Error('稳定启动器未接受重启请求');app.quit();}else{app.relaunch();app.quit();}}
module.exports={bootstrap,get,relaunch};
