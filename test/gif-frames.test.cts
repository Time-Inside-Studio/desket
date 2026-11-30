// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {renderFrames,decodeGif}=require('../dist/runtime/gif-frames.cjs'),{gif}=require('./gif-fixture.cts');
const pixel=(sheet,frame,x)=>[...sheet.frames[frame].rgba.subarray(x*4,x*4+4)];
test('GIF time samples composite partial patches and restore the previous background',()=>{
  const sheet=renderFrames(gif([{colors:[1,1]},{left:0,width:1,colors:[2],disposal:2},{left:1,width:1,colors:[3]}]));
  assert.deepEqual(sheet.frames.map(f=>f.index),[0,1,2]);assert.deepEqual(pixel(sheet,0,0),[255,0,0,255]);assert.deepEqual(pixel(sheet,1,0),[0,0,255,255]);assert.deepEqual(pixel(sheet,1,1),[255,0,0,255]);assert.deepEqual(pixel(sheet,2,0),[255,255,255,255]);assert.deepEqual(pixel(sheet,2,1),[0,255,0,255]);
});
test('restore-to-previous disposal and transparent patches preserve underlying pixels',()=>{
  const sheet=renderFrames(gif([{colors:[1,1]},{left:0,width:1,colors:[2],disposal:3},{colors:[0,3],transparent:true}]));
  assert.deepEqual(pixel(sheet,1,0),[0,0,255,255]);assert.deepEqual(pixel(sheet,2,0),[255,0,0,255]);assert.deepEqual(pixel(sheet,2,1),[0,255,0,255]);
});
test('sampling follows frame duration, de-duplicates repeated samples and shrinks large canvases',()=>{
  const sheet=renderFrames(gif([{delay:200},{delay:1},{delay:1}]));assert.deepEqual(sheet.frames.map(f=>f.index),[0,2]);
  const single=renderFrames(gif([{width:1,height:1,colors:[1]}],{width:800,height:400}));assert.equal(single.width,400);assert.equal(single.height,200);assert.equal(single.frames.length,1);
});
test('GIF decoding rejects truncated, oversized, too many frames and excessive aggregate pixels',()=>{
  const bytes=gif([{}]);assert.throws(()=>renderFrames(bytes.subarray(0,-1)),/不完整/);
  assert.throws(()=>renderFrames(gif([{}],{width:3000,height:3000})),/400 万/);
  assert.throws(()=>renderFrames(gif(Array.from({length:301},()=>({})))),/300 帧/);
  assert.throws(()=>renderFrames(gif(Array.from({length:49},()=>({width:1000,height:1000})),{width:1000,height:1000})),/4800 万/);
  assert.throws(()=>renderFrames(gif([{left:1,width:2}])) ,/尺寸/);
});
test('worker decoding returns bounded frames and honors cancellation and timeout',async()=>{
  const result=await decodeGif(gif([{}]));assert.equal(result.frames.length,1);assert.equal(result.width,2);
  const controller=new AbortController();const pending=decodeGif(gif([{}]),{signal:controller.signal});controller.abort();await assert.rejects(pending,/取消/);
  await assert.rejects(decodeGif(gif([{}]),{signal:controller.signal}),/取消/);
  await assert.rejects(decodeGif(gif([{}]),{timeoutMs:1}),/超时/);
  await assert.rejects(decodeGif(Buffer.from('GIF89a')),/解码失败/);
});
