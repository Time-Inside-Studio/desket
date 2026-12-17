const https=require('node:https'),dns=require('node:dns').promises,net=require('node:net');
const MAX_IMAGES=3,MAX_BYTES=4*1024*1024;
const faces={0:'惊讶',1:'撇嘴',2:'色',3:'发呆',4:'得意',5:'流泪',6:'害羞',7:'闭嘴',8:'睡',9:'大哭',10:'尴尬',11:'发怒',12:'调皮',13:'呲牙',14:'微笑',15:'难过',16:'酷',21:'可爱',24:'饥饿',25:'困',26:'惊恐',27:'流汗',28:'憨笑',29:'悠闲',30:'奋斗',31:'咒骂',32:'疑问',33:'嘘',34:'晕',36:'衰',37:'骷髅',38:'敲打',39:'再见',49:'拥抱',53:'蛋糕',59:'便便',63:'玫瑰',64:'凋谢',66:'爱心',67:'心碎',76:'赞',77:'踩',78:'握手',79:'胜利',85:'飞吻',96:'冷汗',97:'擦汗',98:'抠鼻',99:'鼓掌',100:'糗大了',101:'坏笑',102:'左哼哼',103:'右哼哼',104:'哈欠',105:'鄙视',106:'委屈',107:'快哭了',108:'阴险',109:'亲亲',110:'吓',111:'可怜',112:'菜刀',114:'篮球',116:'示爱',118:'抱拳',119:'勾引',120:'拳头',121:'差劲',122:'爱你',123:'不',124:'好',125:'转圈',129:'挥手'};
function summary(value){
  if(typeof value!=='string')return '';
  const text=value.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,100);
  return /^(?:\[|【)?(?:图片|动画表情|表情|表情包|商城表情|贴图|image|gif)(?:\]|】)?$/i.test(text)?'':text;
}
function cqSegments(message){
  const decode=text=>text.replace(/&#91;/g,'[').replace(/&#93;/g,']').replace(/&#44;/g,',').replace(/&amp;/g,'&');
  const parts=[];let start=0;
  // Decode only whitelisted attachment metadata, never commands, nested forwards or local files.
  for(const match of message.matchAll(/\[CQ:([a-z]+)((?:,[^\]]*)?)\]/g)){
    if(match.index>start)parts.push({type:'text',data:{text:decode(message.slice(start,match.index))}});
    if(['face','image','mface'].includes(match[1])){
      const data={};for(const field of match[2].slice(1).split(',')){const index=field.indexOf('=');if(index<1)continue;const key=field.slice(0,index);if(['id','url','file','summary'].includes(key))data[key]=decode(field.slice(index+1));}
      parts.push({type:match[1],data});
    }
    start=match.index+match[0].length;if(parts.length>100)return null;
  }
  if(start<message.length)parts.push({type:'text',data:{text:decode(message.slice(start))}});
  return parts;
}
function segments(message){
  if(typeof message==='string')message=cqSegments(message);
  if(!Array.isArray(message)||message.length>100)return null;
  const chunks=[],media=[];let semantic=false,omitted=0;
  for(const part of message){
    const data=part?.data||{};
    if(part?.type==='text'&&typeof data.text==='string'){chunks.push(data.text);semantic||=!!data.text.trim();}
    else if(part?.type==='face'){
      const id=String(data.id??'');if(!/^\d{1,6}$/.test(id))continue;
      chunks.push('[QQ表情：'+(faces[id]||'未知表情 ID '+id)+']');semantic=true;
    }else if(['image','mface'].includes(part?.type)){
      if(media.length>=MAX_IMAGES){omitted++;continue;}
      const caption=summary(data.summary),image={url:typeof data.url==='string'?data.url.slice(0,4096):'',file:typeof data.file==='string'?data.file.slice(0,256):'',summary:caption};
      media.push(image);semantic||=!!caption;
      chunks.push('[图片'+media.length+(caption?'，平台表情名称：'+JSON.stringify(caption):'')+']');
    }
  }
  return {text:chunks.join('').trim(),semantic,media,omitted};
}
function mediaURL(value){
  let url;try{url=new URL(value);}catch{throw Error('图片没有可用的下载地址');}
  const host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.hash||url.port&&url.port!=='443'||!(host==='qpic.cn'||host.endsWith('.qpic.cn')||host==='multimedia.nt.qq.com'||host==='multimedia.nt.qq.com.cn'||host==='gxh.vip.qq.com'))throw Error('图片地址不在允许的 QQ HTTPS 图片域名内');
  return url;
}
const blocked=new net.BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])blocked.addSubnet(address,prefix,'ipv4');
function publicAddress(address){return net.isIP(address)===4&&!blocked.check(address,'ipv4');}
async function download(value,{signal=AbortSignal.timeout(10000),resolve=dns.lookup,request=https.request}={}){
  const url=mediaURL(value);
  let abort;
  const cancelled=new Promise((_,reject)=>{abort=()=>reject(Error('图片下载已取消'));if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});});
  let addresses;try{addresses=await Promise.race([resolve(url.hostname,{all:true,family:4}),cancelled]);}finally{signal.removeEventListener('abort',abort);}
  if(!addresses.length||addresses.some(x=>!publicAddress(x.address)))throw Error('图片域名解析到非公网地址');
  if(signal?.aborted)throw Error('图片下载已取消');
  // Pin the validated address; do not forward model/bridge credentials or follow redirects.
  return new Promise<Buffer>((resolve,reject)=>{
    const req=request(url,{signal,headers:{Accept:'image/png,image/jpeg,image/webp,image/gif'},lookup:(_host,options,done)=>done(null,...(options.all?[[addresses[0]]]:[addresses[0].address,4]))},res=>{
      if(res.statusCode!==200){res.destroy();reject(Error('图片下载失败或发生重定向'));return;}
      if(Number(res.headers['content-length'])>MAX_BYTES){res.destroy();reject(Error('图片超过 4 MB'));return;}
      let size=0;const chunks=[];
      res.on('data',chunk=>{size+=chunk.length;if(size>MAX_BYTES){res.destroy(Error('图片超过 4 MB'));return;}chunks.push(chunk);});
      res.on('end',()=>resolve(Buffer.concat(chunks)));res.on('error',()=>reject(Error(size>MAX_BYTES?'图片超过 4 MB':'图片下载未完成')));res.on('aborted',()=>reject(Error('图片下载未完成')));
    });
    req.setTimeout(10000,()=>req.destroy(Error('图片下载超时')));req.on('error',()=>reject(Error('图片下载失败、超时或已取消')));req.end();
  });
}
function imageInfo(bytes){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_BYTES)throw Error('图片为空或超过 4 MB');
  let width,height,mime;
  if(/^GIF8[79]a$/.test(bytes.toString('ascii',0,6))){
    if(bytes.length<14||bytes.at(-1)!==0x3b)throw Error('GIF 文件不完整');
    mime='image/gif';width=bytes.readUInt16LE(6);height=bytes.readUInt16LE(8);
    if(width*height>4000000)throw Error('GIF 画布超过 400 万像素');
  }else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.length>=24){
    mime='image/png';width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);
    for(let i=8;i+12<=bytes.length;){const length=bytes.readUInt32BE(i),type=bytes.toString('ascii',i+4,i+8);if(type==='acTL')throw Error('动态 PNG 暂不识别');i+=length+12;}
  }else if(bytes[0]===255&&bytes[1]===216){
    mime='image/jpeg';let i=2;
    while(i+4<=bytes.length){if(bytes[i++]!==255)break;while(bytes[i]===255)i++;const marker=bytes[i++];if(marker===217||marker===218)break;if(marker===1||marker>=208&&marker<=215)continue;const length=bytes.readUInt16BE(i);if(length<2||i+length>bytes.length)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=7){height=bytes.readUInt16BE(i+3);width=bytes.readUInt16BE(i+5);break;}i+=length;}
  }else if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
    mime='image/webp';
    for(let i=12;i+8<=bytes.length;){const type=bytes.toString('ascii',i,i+4),length=bytes.readUInt32LE(i+4),start=i+8;if(start+length>bytes.length)break;
      if(type==='ANIM'||type==='ANMF'||type==='VP8X'&&(bytes[start]&2))throw Error('动态 WebP 暂不识别');
      if(type==='VP8X'&&length>=10){width=1+bytes.readUIntLE(start+4,3);height=1+bytes.readUIntLE(start+7,3);}
      if(type==='VP8 '&&length>=10){width=bytes.readUInt16LE(start+6)&16383;height=bytes.readUInt16LE(start+8)&16383;}
      if(type==='VP8L'&&length>=5){const bits=bytes.readUInt32LE(start+1);width=(bits&16383)+1;height=((bits>>>14)&16383)+1;}
      i=start+length+(length%2);
    }
  }
  if(!mime||!width||!height)throw Error('仅支持有效的静态 PNG、JPEG、WebP 或 GIF 图片');
  if(width>8192||height>8192||width*height>16000000)throw Error('图片尺寸超过安全上限');
  return {mime,width,height};
}
type MediaCapability = {vision?:string; visionVerified?:boolean};
function capability(config:MediaCapability={}){return ['supported','unsupported'].includes(config.vision)?config.vision:'unknown';}
function capabilityText(config:MediaCapability={}){
  return capability(config)==='supported'?'图片理解已启用'+(config.visionVerified?'（已通过独立测试）':'（手动声明，尚未验证）')+'；接收的静态图片及 GIF 抽帧拼图会发送给当前模型，可能计费。':capability(config)==='unsupported'?'当前模型已设为不支持图片理解；仅处理文字、QQ 表情名称和平台提供的有效摘要。':'尚未验证图片理解能力；默认不上传图片。文字连接测试成功不代表支持图片理解。';
}
async function prepareMessage(row,config,{signal,load=download,normalize}:{signal?:AbortSignal;load?:typeof download;normalize?:(bytes:Buffer,info:unknown,options:{signal:AbortSignal})=>Promise<Buffer>}={}){
  const media=row.media||[],images=[],issues=[];
  if(!media.length&&!row.omitted)return {text:row.text,images,notice:'',localOnly:false};
  const timeout=AbortSignal.timeout(15000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  for(let i=0;i<media.length;i++){
    const image=media[i];
    if(capability(config)!=='supported'){issues.push('图片'+(i+1)+'：'+(capability(config)==='unsupported'?'当前模型不支持图片理解':'尚未启用或验证图片理解'));continue;}
    try{
      const bytes=await load(image.url,{signal:combined}),info=imageInfo(bytes);
      if(combined.aborted)throw Error('图片下载超时或已取消');
      if(typeof normalize!=='function')throw Error('图片解码器不可用');
      const normalized=await normalize(bytes,info,{signal:combined});if(combined.aborted)throw Error('图片处理超时或已取消');
      if(!Buffer.isBuffer(normalized)||normalized.length>MAX_BYTES||imageInfo(normalized).mime!=='image/jpeg')throw Error('图片解码失败');
      images.push({label:'图片'+(i+1)+(info.mime==='image/gif'?'（GIF 按时间从左到右抽取至多3帧的拼图，仅据这些抽样画面理解，不代表完整动画）':''),url:'data:image/jpeg;base64,'+normalized.toString('base64')});
    }catch(error){if(signal?.aborted)throw Error('已取消这次对话。');issues.push('图片'+(i+1)+'：'+(timeout.aborted?'图片处理超时':error.message));}
  }
  if(row.omitted)issues.push('超出单条最多 3 张的图片未处理');
  const notice=issues.length?'[图片处理提示] '+issues.join('；')+'。可用文字补充'+(capability(config)==='supported'?'。':'，或在设置中配置支持图片的模型。'):'';
  return {text:row.text,images,notice,localOnly:!row.semantic&&!images.length};
}
module.exports={MAX_IMAGES,MAX_BYTES,segments,summary,mediaURL,publicAddress,download,imageInfo,capability,capabilityText,prepareMessage};
