// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const Cursor=require('../dist/runtime/pet-cursor.js');
class Surface{
  constructor(){this.events=new Map();}
  addEventListener(name,fn){if(!this.events.has(name))this.events.set(name,new Set());this.events.get(name).add(fn);}
  removeEventListener(name,fn){this.events.get(name)?.delete(fn);}
  emit(name,extra={}){for(const fn of this.events.get(name)||[])fn({clientX:10,clientY:10,button:0,pointerId:1,pointerType:'mouse',...extra});}
}
function fixture(){
  const view=new Surface(),doc=new Surface(),canvas=new Surface();canvas.dataset={};canvas.ownerDocument=doc;doc.defaultView=view;
  const styles=new Map();canvas.style={setProperty:(key,value)=>styles.set(key,value),removeProperty:key=>styles.delete(key)};
  let solid=true,overlay=false;doc.elementFromPoint=()=>overlay?{}:canvas;
  const cursor=new Cursor(canvas,()=>solid);
  return {view,doc,canvas,cursor,styles,state:()=>canvas.dataset.petCursor,solid:value=>solid=value,overlay:value=>overlay=value};
}
test('hand only covers visible body, updates after appearance changes and respects overlays',()=>{
  const f=fixture();assert.equal(f.state(),'default');
  f.doc.emit('pointermove');assert.equal(f.state(),'hand');
  f.solid(false);f.cursor.refresh();assert.equal(f.state(),'default');
  f.solid(true);f.cursor.refresh();assert.equal(f.state(),'hand');
  f.overlay(true);f.cursor.refresh();assert.equal(f.state(),'default');
});
test('press and desktop dragging keep grip outside body until matching release',()=>{
  const f=fixture();f.doc.emit('pointerdown');assert.equal(f.state(),'grip');
  f.solid(false);f.doc.emit('pointermove');assert.equal(f.state(),'grip');
  f.cursor.setDragging(true);f.doc.emit('pointerup',{pointerId:2});assert.equal(f.state(),'grip');
  f.doc.emit('pointerup');assert.equal(f.state(),'default');
  f.solid(true);f.doc.emit('pointerdown');f.doc.emit('pointerup');assert.equal(f.state(),'hand');
});
test('transparent pixels, right mouse and touch cannot start grabbing',()=>{
  const f=fixture();f.solid(false);f.doc.emit('pointerdown');assert.equal(f.state(),'default');
  f.solid(true);f.doc.emit('pointerdown',{button:2});assert.equal(f.state(),'default');
  f.doc.emit('pointerdown',{pointerType:'touch'});assert.equal(f.state(),'default');
});
test('returning after a release outside the window cannot leave a stuck grip',()=>{
  const f=fixture();f.doc.emit('pointerdown');f.doc.emit('pointerout',{relatedTarget:null});
  assert.equal(f.state(),'grip');f.doc.emit('pointermove',{buttons:0});assert.equal(f.state(),'hand');
});
test('cancel, blur, lost capture and hiding always clear grip',()=>{
  for(const reason of ['pointercancel','blur','lostpointercapture','visibilitychange']){
    const f=fixture();f.doc.emit('pointerdown');
    if(reason==='blur')f.view.emit(reason);
    else if(reason==='lostpointercapture')f.canvas.emit(reason);
    else {f.doc.hidden=true;f.doc.emit(reason);}
    assert.notEqual(f.state(),'grip',reason);
  }
});
test('leaving the window clears hover and dispose removes listeners',()=>{
  const f=fixture();f.doc.emit('pointermove');f.doc.emit('pointerout',{relatedTarget:null});assert.equal(f.state(),'default');
  f.cursor.dispose();f.doc.emit('pointerdown');assert.equal(f.state(),undefined);
  for(const target of [f.doc,f.view,f.canvas])for(const list of target.events.values())assert.equal(list.size,0);
});
test('scaling waits for both images, follows the latest setting and preserves pointer state',()=>{
  const f=fixture(),images=[],draws=[];f.doc.baseURI='file:///app/src/pet.html';
  f.doc.createElement=tag=>{
    if(tag==='img'){const image={complete:false,naturalWidth:0};images.push(image);return image;}
    const buffer={getContext:()=>({clearRect(){},drawImage:(image,x,y,w,h)=>draws.push({image,w,h})}),toDataURL:()=>`data:image/png;base64,size${buffer.width}`};return buffer;
  };
  f.doc.emit('pointerdown');f.cursor.setScale(50);assert.equal(images.length,2);assert.equal(f.styles.size,0);
  images[0].complete=true;images[0].naturalWidth=64;images[0].onload();assert.equal(f.styles.size,0);
  f.cursor.setScale(150);images[1].complete=true;images[1].naturalWidth=64;images[1].onload();
  assert.equal(f.styles.get('--pet-hand-cursor'),'url("data:image/png;base64,size96") 27 24');
  assert.equal(f.styles.get('--pet-grip-cursor'),'url("data:image/png;base64,size96") 27 24');
  assert.equal(f.state(),'grip');assert.deepEqual(draws.map(d=>[d.w,d.h]),[[96,96],[96,96]]);
  f.cursor.setScale(500);assert.equal(f.cursor.scale,200);assert.match(f.styles.get('--pet-hand-cursor'),/size128.*36 32/);
  f.cursor.setScale(1);assert.match(f.styles.get('--pet-grip-cursor'),/size32.*9 8/);
  f.cursor.setScale(NaN);assert.equal(f.cursor.scale,100);assert.equal(f.styles.size,0);
  f.cursor.setScale(75);f.cursor.dispose();assert.equal(f.styles.size,0);assert.ok(images.every(image=>image.onload===null));
  f.cursor.setScale(200);assert.equal(f.styles.size,0);
});
test('returning to the original size before image load cannot apply a stale size',()=>{
  const f=fixture(),images=[];f.doc.baseURI='file:///app/src/scene.html';
  f.doc.createElement=()=>{const image={};images.push(image);return image;};
  f.cursor.setScale(200);f.cursor.setScale(100);
  for(const image of images){image.complete=true;image.naturalWidth=64;image.onload();}
  assert.equal(f.styles.size,0);
});
