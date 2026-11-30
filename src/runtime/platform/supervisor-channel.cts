// @ts-nocheck — Existing JavaScript contracts need explicit types.
const readline=require('node:readline');
function channel({input=process.stdin,output=process.stdout}={}){
  const listeners=new Set(),pending=new Map();let next=0,closed=false;
  const lines=readline.createInterface({input,crlfDelay:Infinity});
  // .NET Framework may preface redirected stdin with its encoding preamble.
  // This is private pipe framing, never a signed package's JSON decoder.
  let firstLine=true;
  lines.on('line',line=>{let value;try{if(firstLine){firstLine=false;line=line.replace(/^\uFEFF/,'');}if(Buffer.byteLength(line)>8*1024*1024)throw Error('oversize');value=JSON.parse(line);}catch{return;}
    if(value.event==='reply'&&pending.has(value.id)){const p=pending.get(value.id);pending.delete(value.id);clearTimeout(p.timer);value.error?p.reject(Error(value.error)):p.resolve(value.result);}
    else for(const fn of listeners)fn(value);
  });
  lines.on('close',()=>{closed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('稳定启动器连接已关闭'));}pending.clear();});
  return {on(fn){listeners.add(fn);return()=>listeners.delete(fn);},send(value){if(closed)throw Error('稳定启动器连接已关闭');output.write(JSON.stringify(value)+'\n');},request(command,input={},timeoutMs=70000){return new Promise((resolve,reject)=>{const id=++next,timer=setTimeout(()=>{pending.delete(id);reject(Error('稳定启动器操作超时'));},timeoutMs);pending.set(id,{resolve,reject,timer});output.write(JSON.stringify({command,id,...input})+'\n');});},close(){lines.close();if(input===output&&typeof input.destroy==='function')input.destroy();}};
}
async function connect(args=process.argv){
  const values=args.filter(a=>a.startsWith('--supervisor-pipe='));if(values.length!==1||!/^\\\\\.\\pipe\\PetPlatform-[a-f0-9-]{36}$/.test(values[0].slice(18)))throw Error('稳定启动器管道参数无效');
  const socket=require('node:net').createConnection(values[0].slice(18));let timer;
  try{await Promise.race([new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('稳定启动器管道连接超时')),15000);})]);return channel({input:socket,output:socket});}
  catch(error){socket.destroy();throw error;}finally{clearTimeout(timer);}
}
module.exports={channel,connect};
