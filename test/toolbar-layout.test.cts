// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store,validate,layout,regionFor}=require('../dist/runtime/toolbar-layout.cjs');

test('quick chat distinguishes a collapsed menu from a dispatched command', () => {
  const {registerToolbarCommands} = require('../dist/runtime/role-toolbar-commands.cjs');
  const toolbarWindow = {webContents:{}, isVisible:()=>true};
  const handlers = new Map(), events = [];
  const toolbarUI = {expanded:false, collapse(){this.expanded=false;}};
  let opened = 0;
  registerToolbarCommands({toolbarUI, live:{toolbarWindow,state:{settings:{}}}, replyInteraction:{exclusive:()=>false},
    handle:(name,handler)=>handlers.set(name,handler), listen(){}, openMini(){opened++;},
    roleLog:{event:(_code,entry)=>events.push(entry.details.reason)}});
  const click = () => handlers.get('toolbar:command')({sender:toolbarWindow.webContents},'chat');
  click();
  toolbarUI.expanded = true;
  click();
  assert.equal(opened,1);
  assert.deepEqual(events,['collapsed','accepted']);
});
const overlap=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
test('automatic badge sits four DIP outside either visible character silhouette',()=>{
 const area={x:-1200,y:-100,width:2400,height:1000};
 for(const x of [-900,650])for(const expanded of [false,true]){
  const body={x,y:160,width:180,height:400},r=layout(body,area,{expanded});
  const gap=r.side==='left'?body.x-r.badge.x-r.badge.width:r.badge.x-body.x-body.width;
  assert.equal(gap,4);assert.equal(overlap(r.badge,body),false);
 }
});
test('outward arc stays wholly outside badge and character at screen edges and negative coordinates',()=>{
 for(const area of [{x:0,y:0,width:1920,height:1040},{x:-1280,y:-180,width:1280,height:900}])for(const edge of ['inside','left','right','bottom','top-left','bottom-right'])for(const side of ['left','right']){
  const body={x:area.x+(edge.includes('left')?0:edge.includes('right')?area.width-220:area.width/2-110),y:area.y+(edge.includes('top')?0:edge.includes('bottom')?area.height-400:120),width:220,height:400};
  const before=structuredClone(body),r=layout(body,area,{expanded:true,preference:{side,offsetX:side==='left'?-150:150,offsetY:0}});assert.equal(r.crowded,false);assert.deepEqual(body,before);
  assert.equal(r.buttons.length,4);assert.ok(r.buttons.every((button,index)=>!index||button.y>r.buttons[index-1].y));
  assert.ok(r.buttons.every(button=>button.width>=80));
  const rects=[r.badge,...r.buttons];for(const p of rects){assert.ok(p.x>=area.x+8&&p.y>=area.y+8&&p.x+p.width<=area.x+area.width-8&&p.y+p.height<=area.y+area.height-8);assert.equal(overlap(p,body),false);}
  for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++)assert.equal(overlap(rects[i],rects[j]),false);
  assert.ok(r.buttons.every(p=>r.side==='left'?p.x+p.width<r.badge.x:p.x>r.badge.x+r.badge.width));
 }
});
test('narrow display gives all four actions complete hit rectangles',()=>{
 const area={x:0,y:0,width:166,height:500},body={x:32,y:80,width:100,height:250},r=layout(body,area,{expanded:true});
 assert.ok(r.crowded);assert.equal(r.buttons.length,4);
 for(const button of r.buttons)assert.ok(button.x>=r.bounds.x&&button.y>=r.bounds.y&&button.x+button.width<=r.bounds.x+r.bounds.width&&button.y+button.height<=r.bounds.y+r.bounds.height);
});
test('compact preferred side precedes opposite side; temporary fallback never changes saved preference',()=>{
 const a={x:0,y:0,width:1000,height:800},b={x:160,y:80,width:240,height:500},p={side:'left',offsetX:-160,offsetY:0},r=layout(b,a,{expanded:true,preference:p});assert.equal(r.side,'left');assert.equal(r.compact,true);assert.deepEqual(p,{side:'left',offsetX:-160,offsetY:0});
 const moved=layout({...b,x:0},a,{expanded:true,preference:p});assert.equal(moved.side,'right');assert.equal(p.side,'left');
});
test('separate edge regions and exact character badge mappings',()=>{
 const a={x:-1000,y:-200,width:1000,height:800};assert.equal(regionFor({x:-1000,y:0,width:200,height:300},a),'left');assert.equal(regionFor({x:-500,y:300,width:200,height:300},a),'bottom');assert.equal(regionFor({x:-500,y:0,width:200,height:300},a),'inside');
});
test('role-specific layout saves survive restart and backup; corrupt files are preserved',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-toolbar-'));try{
  const s=new Store(root,'example-work.bunji'),p={side:'left',offsetX:-200,offsetY:22};s.save('inside',p);s.save('bottom',{...p,side:'right'});const fresh=new Store(root,'example-work.bunji');assert.deepEqual(fresh.value.layouts.inside,p);assert.equal(fresh.value.layouts.bottom.side,'right');fresh.save('inside',null);assert.equal(new Store(root,'example-work.bunji').value.layouts.inside,undefined);
  const backup=require('../dist/runtime/data-backup.cjs'),archive=backup.inspect(backup.create(root,['state'],{characterId:'example-work.bunji'}));assert.equal(archive.files[0].path,'toolbar-layout.json');assert.throws(()=>validate(JSON.parse(Buffer.from(archive.files[0].data,'base64')),'example-work.tojiro'));
  fs.writeFileSync(s.file,'broken');const bad=new Store(root,'example-work.bunji');assert.throws(()=>bad.save('inside',p));assert.equal(fs.readFileSync(s.file,'utf8'),'broken');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('obstacles are avoided and malformed or enormous offsets cannot enter a profile',()=>{
 const body={x:600,y:100,width:200,height:400},area={x:0,y:0,width:1600,height:900},obstacle={x:820,y:10,width:300,height:850};const r=layout(body,area,{expanded:true,preference:{side:'right',offsetX:150,offsetY:0},obstacles:[obstacle]});assert.equal(r.side,'left');assert.ok([r.badge,...r.buttons].every(p=>!overlap(p,obstacle)));
 for(const value of [Infinity,NaN,10001])assert.throws(()=>validate({format:'pet-toolbar-layouts',version:1,characterId:'a',layouts:{inside:{side:'left',offsetX:value,offsetY:0}}},'a'));
});
test('runtime ignores legacy positions and rejects editing without reading or writing private files',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-toolbar-auto-'));try{
  const file=path.join(root,'toolbar-layout.json'),saved=JSON.stringify({format:'pet-toolbar-layouts',version:1,characterId:'future',layouts:{inside:{side:'left',offsetX:-999,offsetY:999}}});fs.writeFileSync(file,saved);
  const {Runtime}=require('../dist/runtime/toolbar-layout.cjs'),r=new Runtime({root,id:'future',screen:{},refresh(){}}),body={x:450,y:250,width:180,height:280},area={x:0,y:0,width:1600,height:900};
  r.command('toggle');assert.deepEqual(r.compute(body,area,[],'inside'),layout(body,area,{expanded:true}).bounds);
  for(const command of ['edit','finish','reset','drag-start','drag-end',null])assert.ok(r.command(command).error);
  assert.equal(r.expanded,true);assert.equal(r.store,undefined);assert.equal(fs.readFileSync(file,'utf8'),saved);r.cancel(false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('toolbar keeps the badge and native window stationary while toggling actions',()=>{
 const {Runtime}=require('../dist/runtime/toolbar-layout.cjs');
 const runtime=new Runtime({screen:{},refresh(){}});
 const body={x:450,y:250,width:180,height:280},area={x:0,y:0,width:1600,height:900};
 const obstacle={x:690,y:260,width:80,height:255};
 const bounds=runtime.compute(body,area,[obstacle]),badge=runtime.geometry.badge;
 for(const command of ['toggle','collapse','toggle','toggle']){
  runtime.command(command);
  assert.deepEqual(runtime.compute(body,area,[obstacle]),bounds);
  assert.deepEqual(runtime.geometry.badge,badge);
 }
});
test('closing action rectangles stop intercepting native clicks while badge remains usable',()=>{
 const {Runtime}=require('../dist/runtime/toolbar-layout.cjs');let cursor={x:110,y:10},ignored;const r=new Runtime({id:'future',screen:{getCursorScreenPoint:()=>cursor},refresh(){}});r.window={isDestroyed:()=>false,isVisible:()=>true,getBounds:()=>({x:0,y:0}),setIgnoreMouseEvents:value=>ignored=value};r.packet={expanded:true,badge:{x:0,y:0,width:52,height:52},buttons:[{x:100,y:0,width:64,height:36}]};r.tick();assert.equal(ignored,false);r.packet.expanded=false;r.tick();assert.equal(ignored,true);cursor={x:10,y:10};r.tick();assert.equal(ignored,false);
});
