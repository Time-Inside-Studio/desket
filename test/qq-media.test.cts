// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const M=require('../dist/runtime/qq-media.cjs'),P=require('../dist/runtime/ai-diagnostics.cjs'),V=require('../dist/runtime/vision-config.cjs'),{createStateContext}=require('../dist/runtime/state.cjs');
const image=(patch={})=>({type:'image',data:{url:'https://multimedia.nt.qq.com/download?appid=1&rkey=private-test',file:'test.png',...patch}});
function jpeg(){const b=Buffer.from([255,216,255,192,0,11,8,0,16,0,32,1,1,17,0,255,217]);return b;}
test('ordered QQ text, face names, image and marketplace summaries are data, unknown IDs are explicit',()=>{
  const parsed=M.segments([{type:'text',data:{text:'你好'}},{type:'face',data:{id:'14'}},image({summary:'[开心]'}),{type:'mface',data:{summary:'抱抱'}},{type:'face',data:{id:'99999'}},{type:'file',data:{url:'private'}}]);
  assert.match(parsed.text,/你好\[QQ表情：微笑\]\[图片1，平台表情名称/);assert.match(parsed.text,/抱抱/);assert.match(parsed.text,/未知表情 ID 99999/);assert.equal(parsed.media.length,2);assert.equal(parsed.semantic,true);assert.doesNotMatch(parsed.text,/rkey|private/);
  for(const text of ['[图片]','[动画表情]','【商城表情】','GIF','表情包'])assert.equal(M.summary(text),'');
  assert.equal(M.segments([image({summary:'[图片]'})]).semantic,false);
  const cq=M.segments('[CQ:image,url=https://unsafe.test]你好[CQ:at,qq=all]');assert.equal(cq.text,'[图片1]你好');assert.equal(cq.media[0].url,'https://unsafe.test');assert.throws(()=>M.mediaURL(cq.media[0].url));
  assert.equal(M.segments('[CQ:face,id=14]').text,'[QQ表情：微笑]');assert.equal(M.segments('&#91;CQ:image,file=local&#93;').text,'[CQ:image,file=local]');
  assert.equal(M.segments('[CQ:image,url=https://gchat.qpic.cn/a?x=1&amp;y=2&#44;3]').media[0].url,'https://gchat.qpic.cn/a?x=1&y=2,3');
  assert.equal(M.segments(Array(101).fill(image())),null);
  const bounded=M.segments(Array(5).fill(image()));assert.equal(bounded.media.length,3);assert.equal(bounded.omitted,2);
});
test('only QQ CDN HTTPS URLs and public pinned IPv4 addresses are accepted',()=>{
  for(const value of ['file:///C:/secret','http://gchat.qpic.cn/a','https://127.0.0.1/a','https://qpic.cn.evil.test/a','https://user:secret@gchat.qpic.cn/a','https://gchat.qpic.cn:444/a','https://gchat.qpic.cn/a#fragment','https://evil.test/a'])assert.throws(()=>M.mediaURL(value));
  for(const value of ['https://gchat.qpic.cn/a','https://c2cpicdw.qpic.cn/a?key=1','https://multimedia.nt.qq.com/download?key=1','https://multimedia.nt.qq.com.cn/download?key=1'])assert.equal(M.mediaURL(value).protocol,'https:');
  assert.equal(M.mediaURL('https://gxh.vip.qq.com/club/item/parcel/item/a.gif?version=1').hostname,'gxh.vip.qq.com');
  for(const value of ['http://gxh.vip.qq.com/a.gif','https://gxh.vip.qq.com.evil.test/a.gif','https://evil.gxh.vip.qq.com/a.gif','https://gxh.vip.qq.com:444/a.gif','https://gxh.vip.qq.com/a.gif#fragment','https://vip.qq.com/a.gif','https://other.qq.com/a.gif'])assert.throws(()=>M.mediaURL(value));
  for(const value of ['127.0.0.1','10.1.1.1','169.254.169.254','100.64.1.2','192.168.1.1','172.16.0.1','0.0.0.0','198.18.1.2','224.0.0.1','::1','::ffff:127.0.0.1'])assert.equal(M.publicAddress(value),false,value);
  assert.equal(M.publicAddress('1.1.1.1'),true);
});
test('bounded downloader rejects private DNS, redirects, size overflow, and cancellation without credentials',async()=>{
  const url='https://gchat.qpic.cn/a',resolve=async()=>[{address:'1.1.1.1',family:4}];let requests=0,status=200,length,body=Buffer.from('image-bytes');
  function request(_url,options,callback){
    requests++;assert.equal(options.headers.Authorization,undefined);assert.equal(options.headers.Accept,'image/png,image/jpeg,image/webp,image/gif');
    options.lookup('gchat.qpic.cn',{},(error,address,family)=>{assert.equal(error,null);assert.equal(address,'1.1.1.1');assert.equal(family,4);});
    options.lookup('gchat.qpic.cn',{all:true},(error,addresses)=>{assert.equal(error,null);assert.equal(addresses[0].address,'1.1.1.1');});
    const req=new EventEmitter();req.setTimeout=()=>{};req.end=()=>queueMicrotask(()=>{const res=new PassThrough();res.statusCode=status;res.headers=length?{'content-length':String(length)}:{};callback(res);res.end(body);});return req;
  }
  const opts={resolve,request};assert.equal((await M.download(url,opts)).toString(),'image-bytes');
  status=302;await assert.rejects(M.download(url,opts),/重定向/);status=200;
  length=M.MAX_BYTES+1;await assert.rejects(M.download(url,opts),/4 MB/);length=null;
  body=Buffer.alloc(M.MAX_BYTES+1);await assert.rejects(M.download(url,opts),/4 MB/);
  const before=requests;await assert.rejects(M.download(url,{...opts,resolve:async()=>[{address:'127.0.0.1',family:4}]}),/非公网/);assert.equal(requests,before);
  await assert.rejects(M.download('https://gxh.vip.qq.com/a.gif',{...opts,resolve:async()=>[{address:'127.0.0.1',family:4}]}),/非公网/);assert.equal(requests,before);
  const controller=new AbortController();controller.abort();await assert.rejects(M.download(url,{...opts,signal:controller.signal}),/取消/);assert.equal(requests,before);
});
test('format sniffing admits GIF and rejects animated PNG/WebP, invalid data and excessive pixels',()=>{
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');assert.deepEqual(M.imageInfo(gif),{mime:'image/gif',width:1,height:1});
  const png=Buffer.from(P.visionChallenge().url.split(',')[1],'base64');assert.deepEqual(M.imageInfo(png),{mime:'image/png',width:64,height:32});assert.equal(M.imageInfo(jpeg()).mime,'image/jpeg');
  assert.throws(()=>M.imageInfo(Buffer.from('GIF89a')),/GIF/);assert.throws(()=>M.imageInfo(Buffer.from('<svg/>')),/静态/);assert.throws(()=>M.imageInfo(Buffer.alloc(M.MAX_BYTES+1)),/4 MB/);
  const huge=Buffer.from(png);huge.writeUInt32BE(9000,16);assert.throws(()=>M.imageInfo(huge),/尺寸/);
  const animated=Buffer.concat([png.subarray(0,33),Buffer.from([0,0,0,0]),Buffer.from('acTL'),Buffer.alloc(4),png.subarray(33)]);assert.throws(()=>M.imageInfo(animated),/动态 PNG/);
  const webp=Buffer.alloc(30);webp.write('RIFF');webp.writeUInt32LE(22,4);webp.write('WEBPVP8X',8);webp.writeUInt32LE(10,16);webp[20]=2;assert.throws(()=>M.imageInfo(webp),/动态 WebP/);webp[20]=0;assert.equal(M.imageInfo(webp).mime,'image/webp');
});
test('unknown/unsupported models never download images, retain useful captions, and give local pure-image notices',async()=>{
  let loads=0;const load=async()=>{loads++;throw Error('must not load');};
  for(const vision of ['unknown','unsupported']){
    const result=await M.prepareMessage(M.segments([image()]),{vision},{load});assert.equal(result.localOnly,true);assert.equal(result.images.length,0);assert.match(result.notice,/图片理解/);
    const mixed=await M.prepareMessage(M.segments([{type:'text',data:{text:'吃饭了吗'}},image()]),{vision},{load});assert.equal(mixed.localOnly,false);assert.match(mixed.text,/吃饭了吗/);assert.ok(mixed.notice);
    const named=await M.prepareMessage(M.segments([image({summary:'抱抱'})]),{vision},{load});assert.equal(named.localOnly,false);assert.match(named.text,/平台表情名称/);
  }
  const gif=await M.prepareMessage(M.segments([image({file:'a.gif'})]),{vision:'unknown'},{load});assert.equal(gif.localOnly,true);assert.match(gif.notice,/图片理解/);assert.equal(loads,0);
});
test('static images normalize to data URLs, no URL is sent to model, partial failures preserve text',async()=>{
  const png=Buffer.from(P.visionChallenge().url.split(',')[1],'base64');let calls=0;
  const result=await M.prepareMessage(M.segments([image(),image({file:'b.gif'}),image()]),{vision:'supported'},{load:async()=>{if(++calls===2)throw Error('图片下载失败');return png;},normalize:()=>jpeg()});
  assert.equal(result.images.length,2);assert.equal(result.images[0].label,'图片1');assert.match(result.images[0].url,/^data:image\/jpeg;base64,/);assert.equal(result.localOnly,false);assert.match(result.notice,/图片2.*下载失败/);assert.doesNotMatch(result.notice,/配置支持图片的模型/);assert.doesNotMatch(JSON.stringify(result),/rkey/);
  const mixed=await M.prepareMessage(M.segments([{type:'text',data:{text:'你好'}},image()]),{vision:'supported'},{load:async()=>Buffer.from('GIF89a'),normalize:()=>jpeg()});assert.equal(mixed.localOnly,false);assert.match(mixed.notice,/GIF/);
  const controller=new AbortController();controller.abort();await assert.rejects(M.prepareMessage(M.segments([image()]),{vision:'supported'},{signal:controller.signal,load:async()=>{throw Error('cancelled');}}),/取消/);
});
test('GIF bytes without a file suffix use async frame normalization and keep one upload per attachment',async()=>{
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');let calls=0;
  const row=M.segments([image({file:'opaque-cache-id'})]);
  const result=await M.prepareMessage(row,{vision:'supported'},{load:async()=>gif,normalize:async(bytes,info,{signal})=>{calls++;assert.equal(info.mime,'image/gif');assert.ok(signal);return jpeg();}});
  assert.equal(calls,1);assert.equal(result.images.length,1);assert.match(result.images[0].label,/GIF.*从左到右/);assert.equal(result.notice,'');assert.equal(result.localOnly,false);assert.doesNotMatch(JSON.stringify(result),/private-test|GIF89a/);
});
test('vision settings are explicit, verified proofs bind endpoint/model/key, changes invalidate old results',()=>{
  const config={baseUrl:'https://example.test/v1',model:'m'},key='private',target=V.identity(config,key),proof={id:'proof',target};
  const tested=V.save(config,{}, {vision:'supported',visionProof:'proof'},key,proof);assert.equal(tested.visionVerified,true);
  assert.equal(V.save(config,tested,{vision:'supported'},key).visionVerified,true);
  assert.equal(V.save({...config,model:'changed'},tested,{},key).vision,'unknown');
  assert.equal(V.save(config,tested,{},'different').vision,'unknown');
  assert.equal(V.save({...config,baseUrl:'https://example.test/other'},tested,{},key).visionVerified,false);
  assert.equal(V.save(config,{}, {vision:'supported',visionProof:'wrong'},key,proof).visionVerified,false);
  assert.equal(V.save(config,{}, {vision:'unsupported'},key).vision,'unsupported');assert.throws(()=>V.save(config,{}, {vision:'invalid'},key));
  const pack=new (require('../dist/runtime/character-pack.cjs').CharacterPack)(require('node:path').resolve(__dirname,'../docs/package-examples/character/payload'));
  const S=createStateContext({characterId:pack.manifest.characterId,adapter:pack.manifest.runtime.adapter,appearance:pack.read('appearance'),persona:pack.read('persona'),appearanceRules:pack.read('appearanceRules'),services:{canon:require('../dist/runtime/canon-factory.cjs').createCanon({pack}),dialogue:{action(){},context(){},part(){}},daily:{reaction(){},cooldowns:{}}}});
  assert.equal(S.normalize({ai:tested}).ai.visionVerified,true);assert.equal(S.normalize({ai:{vision:'bogus',visionVerified:true}}).ai.vision,'unknown');
});
