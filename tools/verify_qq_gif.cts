// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {app,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const out=path.resolve(process.argv.find(a=>a.startsWith('--out='))?.slice(6)||'qa/qq-gif');
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const {gif}=require('../test/gif-fixture.cts'),M=require(path.join(root,'dist/runtime/qq-media.cjs')),{normalize}=require(path.join(root,'dist/runtime/qq-image.cjs'));
  const bytes=gif([1,2,3].map(color=>({colors:Array(32*32).fill(color)})),{width:32,height:32});
  const prepared=await M.prepareMessage(M.segments([{type:'image',data:{url:'https://gchat.qpic.cn/fixture',file:'animation.gif'}}]),{vision:'supported'},{load:async()=>bytes,normalize});
  assert.equal(prepared.images.length,1);assert.equal(prepared.localOnly,false);assert.equal(prepared.notice,'');assert.match(prepared.images[0].label,/GIF.*从左到右/);
  const image=nativeImage.createFromDataURL(prepared.images[0].url),size=image.getSize();assert.deepEqual(size,{width:112,height:32});
  const bitmap=image.toBitmap();for(const [index,channel] of [[0,2],[1,0],[2,1]]){const p=(16*size.width+index*40+16)*4;assert.ok(bitmap[p+channel]>220);for(let c=0;c<3;c++)if(c!==channel)assert.ok(bitmap[p+c]<35);}
  fs.writeFileSync(path.join(out,'gif-samples.jpg'),image.toJPEG(90));
  const transparent=await normalize(gif([{colors:[0,1],transparent:true}]),{mime:'image/gif'});assert.ok(!nativeImage.createFromBuffer(transparent).isEmpty());
  const about=require(path.join(root,'dist/runtime/about.cjs')).info();for(const name of ['gifuct-js','js-binary-schema-parser']){const component=about.components.find(c=>c.id===name);assert.equal(component.license,'MIT');assert.ok(component.notice.includes('MIT'));}
  const report={ok:true,checks:['GIF reaches JPEG upload as one ordered collage','Electron worker and BGRA color channels verified','transparent GIF decodes','both GIF component versions and MIT licenses load'],components:about.components.length};
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));app.quit();
}).catch(error=>{console.error(error);app.exit(1);});
