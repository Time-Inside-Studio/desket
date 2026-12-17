// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const MAX_BYTES=4*1024*1024,MAX_PIXELS=4000000,MAX_FRAMES=300,MAX_DECODED_PIXELS=48000000;
function renderFrames(input){
  const bytes=Buffer.from(input);
  if(bytes.length<14||bytes.length>MAX_BYTES||!/^GIF8[79]a$/.test(bytes.toString('ascii',0,6))||bytes.at(-1)!==0x3b)throw Error('GIF 文件不完整或超过 4 MB');
  const width=bytes.readUInt16LE(6),height=bytes.readUInt16LE(8);
  if(!width||!height||width*height>MAX_PIXELS)throw Error('GIF 画布超过 400 万像素');
  const {parseGIF,decompressFrame}=require('gifuct-js'),gif=parseGIF(bytes),frames=gif.frames.filter(f=>f.image);
  if(!frames.length||frames.length>MAX_FRAMES)throw Error('GIF 帧数无效或超过 300 帧');
  let pixels=0;
  for(const frame of frames){
    const d=frame.image.descriptor;
    if(!d.width||!d.height||d.left+d.width>width||d.top+d.height>height)throw Error('GIF 帧尺寸无效');
    pixels+=d.width*d.height;
    if(pixels>MAX_DECODED_PIXELS)throw Error('GIF 累计解码像素超过 4800 万');
    if(frame.image.data.minCodeSize<2||frame.image.data.minCodeSize>8||!frame.image.data.blocks.length)throw Error('GIF 压缩数据无效');
  }
  const delays=frames.map(f=>Math.max(20,(f.gce?.delay||10)*10)),duration=delays.reduce((a,b)=>a+b,0);
  const wanted=new Set([0,duration/2,duration-1].map(time=>{let end=0;return frames.findIndex((_,i)=>(end+=delays[i])>time);}));
  const scale=Math.min(1,400/width,400/height),outWidth=Math.max(1,Math.round(width*scale)),outHeight=Math.max(1,Math.round(height*scale));
  const canvas=Buffer.alloc(width*height*4),snapshots=[];
  const background=gif.gct?.[gif.lsd.backgroundColorIndex]||[255,255,255];
  function fill(d,transparent){for(let y=d.top;y<d.top+d.height;y++)for(let x=d.left;x<d.left+d.width;x++){const p=(y*width+x)*4;canvas[p]=background[0];canvas[p+1]=background[1];canvas[p+2]=background[2];canvas[p+3]=transparent?0:255;}}
  fill({left:0,top:0,width,height},!!frames[0].gce?.extras.transparentColorGiven);
  for(let i=0;i<frames.length;i++){
    const frame=frames[i],d=frame.image.descriptor,restore=frame.gce?.extras.disposal===3?Buffer.from(canvas):null;
    const decoded=decompressFrame(frame,gif.gct,true);
    if(decoded.patch.length!==d.width*d.height*4||decoded.pixels.length!==d.width*d.height)throw Error('GIF 帧解码不完整');
    for(let y=0;y<d.height;y++)for(let x=0;x<d.width;x++){
      const s=(y*d.width+x)*4,p=((y+d.top)*width+x+d.left)*4;
      if(decoded.patch[s+3]){if(!decoded.colorTable?.[decoded.pixels[y*d.width+x]])throw Error('GIF 调色板无效');canvas.set(decoded.patch.subarray(s,s+4),p);}
    }
    if(wanted.has(i)){
      const rgba=Buffer.alloc(outWidth*outHeight*4);
      for(let y=0;y<outHeight;y++)for(let x=0;x<outWidth;x++){const s=(Math.min(height-1,Math.floor(y/scale))*width+Math.min(width-1,Math.floor(x/scale)))*4;canvas.copy(rgba,(y*outWidth+x)*4,s,s+4);}
      snapshots.push({index:i,rgba});
    }
    if(restore)restore.copy(canvas);
    else if(frame.gce?.extras.disposal===2)fill(d,!!frame.gce.extras.transparentColorGiven);
  }
  return {width:outWidth,height:outHeight,total:frames.length,frames:snapshots};
}
function decodeGif(bytes,{signal,timeoutMs=5000}={}){
  if(signal?.aborted)return Promise.reject(Error('GIF 处理已取消'));
  return new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:bytes,resourceLimits:{maxOldGenerationSizeMb:96}});
    let done=false;const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.terminate().catch(()=>{});if(error)reject(error);else resolve(value);};
    const abort=()=>finish(Error('GIF 处理已取消')),timer=setTimeout(()=>finish(Error('GIF 处理超时')),timeoutMs);
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    worker.once('message',result=>result.error?finish(Error(result.error)):finish(null,result));
    worker.once('error',()=>finish(Error('GIF 解码失败')));worker.once('exit',()=>{if(!done)finish(Error('GIF 解码未完成'));});
  });
}
if(!isMainThread){try{parentPort.postMessage(renderFrames(workerData));}catch{parentPort.postMessage({error:'GIF 解码失败：文件损坏或超过帧数、尺寸、解码额度限制'});}}
module.exports={renderFrames,decodeGif,MAX_PIXELS,MAX_FRAMES,MAX_DECODED_PIXELS};
