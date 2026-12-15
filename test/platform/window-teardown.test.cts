// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');

test('production window callbacks tolerate media events after BrowserWindow destruction',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../src/runtime/desktop.cts'),'utf8').replace(/\r/g,'\n');
  const start=source.indexOf('function secureWindow(w){'),end=source.indexOf('function refreshDisplays()',start);
  assert.ok(start>0&&end>start);
  let destroyed=false;const calls=[],contents=new EventEmitter(),window=new EventEmitter();
  Object.assign(contents,{id:17,isDestroyed:()=>destroyed,getURL(){assert.equal(destroyed,false);return 'desket-asset://character/current/pet.html';},setWindowOpenHandler(){},session:{setPermissionRequestHandler(){}}});
  Object.defineProperty(window,'webContents',{get(){if(destroyed)throw new TypeError('Object has been destroyed');return contents;}});
  const context={owned:null,roleRoutes:{window(){},muteExcept:id=>calls.push(['start',id]),audioEnded:id=>calls.push(['end',id])},platformHosted:false,quitting:false,setRenderActivity(){}};
  vm.createContext(context);vm.runInContext(source.slice(start,end),context);context.secureWindow(window);
  contents.emit('media-started-playing');assert.deepEqual(calls,[['start',17]]);
  destroyed=true;
  assert.doesNotThrow(()=>{contents.emit('media-paused');contents.emit('media-started-playing');});
  assert.deepEqual(calls,[['start',17],['end',17]]);
});

test('stale tray stop and blocked save return to management without an unhandled rejection',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/platform-shell.cjs'),'utf8').replace(/\r/g,'\n');
  const start=source.search(/  function buildTrayTemplate\(\)\s*\{/),end=source.indexOf('  function stopInstance(',start);
  assert.ok(start>0&&end>start);
  for(const blocked of [false,true]){
    let template,shown=0,updates=0;
    const Native=require('../../dist/runtime/platform/native-dialog-i18n.cjs');
    const context={tray:{isDestroyed:()=>false,setContextMenu(){updates++;}},Menu:{buildFromTemplate(value){template=value;return value;}},controller:{view:()=>({canManage:true,instances:[{instanceId:'stale',characterId:'qa',phase:'running',leaseHeld:true}],items:[]}),async stop(){if(blocked)return {error:'资料保存失败'};throw Error('运行角色不存在，请刷新阵容');}},Language:{DEFAULT:'en',nativeText:Native.text},currentLanguage:()=> 'en',nativeUi:selector=>Native.text('en',selector),runtimeServices:{windowsHidden:()=>false,quiet:()=>false},require:id=>require('../../dist/runtime/'+id.slice(2)),show(){shown++;},navigate(){},app:{quit(){}}};
    vm.createContext(context);vm.runInContext(source.slice(start,end)+';updateTray()',context);
    template.find(item=>item.submenu?.some(child=>child.id==='role:stale:stop')).submenu.find(item=>item.id==='role:stale:stop').click();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(shown,1);assert.equal(updates,2);
  }
});

test('tray groups every active role in a submenu and routes its actions to that role',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/platform-shell.cjs'),'utf8').replace(/\r/g,'\n');
  const start=source.search(/  function buildTrayTemplate\(\)\s*\{/),end=source.indexOf('  function stopInstance(',start);
  assert.ok(start>0&&end>start);
  const Native=require('../../dist/runtime/platform/native-dialog-i18n.cjs');
  for(const count of [1,2]){
    const calls=[],instances=Array.from({length:count},(_,index)=>({instanceId:'role-'+index,characterId:'character-'+index,version:'1',phase:'running',leaseHeld:true,visible:true,...(index===0?{error:'role error'}:{})}));
    const context={controller:{view:()=>({canManage:true,instances,items:[]}),async command(input){calls.push(input);}},Language:{DEFAULT:'en',nativeText:Native.text},currentLanguage:()=> 'en',nativeUi:selector=>Native.text('en',selector),runtimeServices:{windowsHidden:()=>false,quiet:()=>false},require:id=>require('../../dist/runtime/'+id.slice(2)),show(){},navigate(){},app:{quit(){}}};
    vm.createContext(context);vm.runInContext(source.slice(start,end),context);
    const template=context.buildTrayTemplate(),menus=template.filter(item=>item.submenu?.some(child=>child.id?.startsWith('role:')));
    assert.equal(menus.length,count);assert.equal(template.some(item=>item.id?.startsWith('role:')),false);
    for(const row of instances){
      const menu=menus.find(item=>item.submenu.some(child=>child.id==='role:'+row.instanceId+':locate'));
      assert.ok(menu);if(row.error)assert.ok(menu.submenu.some(item=>item.label===row.error&&item.enabled===false));
      menu.submenu.find(item=>item.id==='role:'+row.instanceId+':locate').click();
    }
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls.map(call=>[call.instanceId,call.command]),instances.map(row=>[row.instanceId,'locate']));
  }
});

test('renderer-gone and window-close stop requests during shared shutdown have an observed rejection',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/platform-shell.cjs'),'utf8');
  const start=source.search(/  function stopInstance\(id\)\s*\{/),end=source.indexOf('\n  return {',start);
  assert.ok(start>0&&end>start);let shown=0;
  const Native=require('../../dist/runtime/platform/native-dialog-i18n.cjs');
  const context={controller:{async stop(){throw Error('平台正在整体停止，请等待结果');}},show(){shown++;},nativeUi:selector=>Native.text('zh-CN',selector),require:()=>Native};
  vm.createContext(context);vm.runInContext(source.slice(start,end),context);
  const result=await context.stopInstance('closing-role');assert.match(result.error,/整体停止/);assert.equal(shown,1);
});
