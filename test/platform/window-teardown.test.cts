// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');

test('production window callbacks tolerate media and console events after BrowserWindow destruction',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/main.cjs'),'utf8');
  const start=source.indexOf('function secureWindow(w){'),end=source.indexOf('\nfunction refreshDisplays()',start);
  assert.ok(start>0&&end>start);
  let destroyed=false;const calls=[],errors=[],contents=new EventEmitter(),window=new EventEmitter();
  Object.assign(contents,{id:17,isDestroyed:()=>destroyed,getURL(){assert.equal(destroyed,false);return 'desket-asset://character/current/pet.html';},setWindowOpenHandler(){},session:{setPermissionRequestHandler(){}}});
  Object.defineProperty(window,'webContents',{get(){if(destroyed)throw new TypeError('Object has been destroyed');return contents;}});
  const context={owned:null,roleRoutes:{window(){},muteExcept:id=>calls.push(['start',id]),audioEnded:id=>calls.push(['end',id])},smoke:true,smokeConsoleErrors:errors,platformHosted:false,quitting:false,setRenderActivity(){}};
  vm.createContext(context);vm.runInContext(source.slice(start,end),context);context.secureWindow(window);
  contents.emit('media-started-playing');assert.deepEqual(calls,[['start',17]]);
  destroyed=true;
  assert.doesNotThrow(()=>{contents.emit('media-paused');contents.emit('media-started-playing');contents.emit('console-message',{}, {level:3,message:'late console'});});
  assert.deepEqual(calls,[['start',17],['end',17]]);assert.deepEqual(errors,['late console [closed]']);
});

test('stale tray stop and blocked save return to management without an unhandled rejection',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/platform-shell.cjs'),'utf8');
  const start=source.indexOf('  function updateTray(){'),end=source.indexOf('\n  function stopInstance(',start);
  assert.ok(start>0&&end>start);
  for(const blocked of [false,true]){
    let template,shown=0,updates=0;
    const context={tray:{isDestroyed:()=>false,setContextMenu(){updates++;}},Menu:{buildFromTemplate(value){template=value;return value;}},controller:{view:()=>({instances:[{instanceId:'stale',characterId:'qa',leaseHeld:true}],items:[]}),async stop(){if(blocked)return {error:'资料保存失败'};throw Error('运行角色不存在，请刷新阵容');}},show(){shown++;},navigate(){},app:{quit(){}}};
    vm.createContext(context);vm.runInContext(source.slice(start,end)+';updateTray()',context);
    template.find(item=>item.submenu).submenu.at(-1).click();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(shown,1);assert.equal(updates,2);
  }
});

test('renderer-gone and window-close stop requests during shared shutdown have an observed rejection',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/platform-shell.cjs'),'utf8');
  const start=source.indexOf('  function stopInstance(id){'),end=source.indexOf('\n  return {show,navigate',start);
  assert.ok(start>0&&end>start);let shown=0;
  const context={controller:{async stop(){throw Error('平台正在整体停止，请等待结果');}},show(){shown++;}};
  vm.createContext(context);vm.runInContext(source.slice(start,end),context);
  const result=await context.stopInstance('closing-role');assert.match(result.error,/整体停止/);assert.equal(shown,1);
});
