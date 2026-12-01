const {nativeImage}=require('electron');
async function normalize(bytes,info,{signal}: { signal?: AbortSignal } = {}){
  let image;
  if(info.mime!=='image/gif'&&nativeImage.normalizeForModel)return nativeImage.normalizeForModel(bytes);
  if(info.mime==='image/gif'){
    const sheet=await require('./gif-frames.cjs').decodeGif(bytes,{signal});
    const gap=8,width=sheet.width*sheet.frames.length+gap*(sheet.frames.length-1),height=sheet.height;
    const bitmap=Buffer.alloc(width*height*4,255);
    sheet.frames.forEach((frame,index)=>{for(let y=0;y<height;y++)for(let x=0;x<sheet.width;x++){
      const s=(y*sheet.width+x)*4,p=(y*width+index*(sheet.width+gap)+x)*4,a=frame.rgba[s+3]/255;
      bitmap[p]=Math.round(frame.rgba[s+2]*a+255*(1-a));bitmap[p+1]=Math.round(frame.rgba[s+1]*a+255*(1-a));bitmap[p+2]=Math.round(frame.rgba[s]*a+255*(1-a));
    }});
    if(nativeImage.normalizeForModel){
      for(let i=0;i<bitmap.length;i+=4){const blue=bitmap[i];bitmap[i]=bitmap[i+2];bitmap[i+2]=blue;}
      return nativeImage.normalizeForModel(bitmap,width,height);
    }
    image=nativeImage.createFromBitmap(bitmap,{width,height});
  }else image=nativeImage.createFromBuffer(bytes);
  if(image.isEmpty())throw Error('图片解码失败');
  const size=image.getSize();if(size.width*size.height>16000000)throw Error('图片尺寸超过安全上限');
  if(Math.max(size.width,size.height)>1280)image=image.resize(size.width>=size.height?{width:1280}:{height:1280});
  // Electron bitmaps use premultiplied BGRA; composite transparency on white.
  const scaled=image.getSize(),bitmap=image.toBitmap();
  for(let i=0;i<bitmap.length;i+=4){const alpha=bitmap[i+3]/255;for(let c=0;c<3;c++)bitmap[i+c]=Math.min(255,Math.round(bitmap[i+c]+255*(1-alpha)));bitmap[i+3]=255;}
  return nativeImage.createFromBitmap(bitmap,{width:scaled.width,height:scaled.height}).toJPEG(85);
}
module.exports={normalize};
