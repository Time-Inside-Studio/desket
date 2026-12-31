const test=require('node:test'),assert=require('node:assert/strict');
const {createRoleWindowVisibility}=require('../dist/runtime/role-window-visibility.cjs');

function window(visible,minimized=false){
  return {visible,minimized,destroyed:false,isVisible(){return this.visible;},isMinimized(){return this.minimized;},isDestroyed(){return this.destroyed;},hide(){this.visible=false;},showInactive(){this.visible=true;this.minimized=false;},showMinimizedInactive(){this.visible=true;this.minimized=true;}};
}

test('only a minimized show is allowed after hiding an iconic chat, even after a deferred reveal',()=>{
  const batch=createRoleWindowVisibility(),chat=window(true,true),calls=[];
  for(const method of ['hide','showInactive','showMinimizedInactive','minimize','focus','restore']){
    chat[method]=()=>calls.push(method);
  }
  assert.deepEqual(batch.hide([chat,chat]),[]);
  assert.deepEqual(calls,['hide']);
  batch.deferShow(chat);
  assert.deepEqual(batch.restore(),[]);
  assert.deepEqual(calls,['hide','showMinimizedInactive']);
});

test('a hidden minimized chat and one closed while hidden both stay hidden',()=>{
  const batch=createRoleWindowVisibility(),hidden=window(false,true),closed=window(true,true);
  batch.hide([hidden,closed]);batch.forget(closed);batch.restore();
  assert.equal(hidden.visible,false);assert.equal(closed.visible,false);
});

test('closing from the chat cancels both a late page load and a pending batch restore',async()=>{
  const {EventEmitter}=require('node:events');
  const {createChat}=require('../dist/runtime/role-chat.cjs');
  const {registerWindowCommands}=require('../dist/runtime/role-window-commands.cjs');
  const batch=createRoleWindowVisibility(),live={chatSession:[],longChat:null},listeners=new Map();
  let loaded,failed,shows=0,notices=0;
  class ChatWindow extends EventEmitter {
    constructor(){super();Object.assign(this,window(false),{webContents:{executeJavaScript:async()=>false}});}
    loadFile(){return new Promise((resolve,reject)=>{loaded=resolve;failed=reject;});}
    close(){this.emit('close',{preventDefault(){}});}
    destroy(){this.emit('closed');}
  }
  const {openLongChat}=createChat({live,roleWindowVisibility:batch,BrowserWindow:ChatWindow,
    notify:()=>notices++,nativeUi:()=>'',
    revealPanel:w=>{shows++;w.visible=true;},roleTitle:()=>'',ROOT:'.',prefs:()=>({}),
    secureWindow(){},applyWindowAppearance(){},rendererPage:name=>name});
  registerWindowCommands({live,listen:(name,fn)=>listeners.set(name,fn),handle(){},registerSessions(){}});
  openLongChat();openLongChat();assert.equal(shows,0);
  failed(Error('unavailable'));await Promise.resolve();assert.equal(notices,1);assert.equal(live.longChat,null);
  openLongChat();const chat=live.longChat;
  const close=()=>listeners.get('long-chat:close')({sender:chat.webContents});
  close();loaded();await Promise.resolve();assert.equal(shows,0);
  openLongChat();assert.equal(shows,1);assert.equal(chat.visible,true);
  batch.hide([chat]);close();batch.restore();assert.equal(chat.visible,false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(live.longChat,chat);
  const check=Promise.withResolvers();
  chat.webContents.executeJavaScript=()=>check.promise;
  openLongChat();close();openLongChat();
  check.resolve(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(live.longChat,chat);
  assert.equal(chat.visible,true);
  close();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(live.longChat,null);
});

test('a close after the first show prevents the delayed retry from reopening a chat',async()=>{
  const {createPanels}=require('../dist/runtime/role-panels.cjs');
  let wanted=true,shows=0,focuses=0;
  const chat={...window(false),show:()=>shows++,focus:()=>focuses++};
  const {revealPanel}=createPanels({live:{},runtimeServices:{windowsHidden:()=>false}});
  revealPanel(chat,()=>wanted);wanted=false;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(shows,1);assert.equal(focuses,1);
});

test('a visibility batch restores only the original surviving windows',()=>{
  const visibility=createRoleWindowVisibility(),pet=window(true),chat=window(true,true),hidden=window(false),closed=window(true);
  visibility.hide([pet,chat,hidden,closed]);visibility.hide([pet,chat,hidden,closed]);
  assert.equal(pet.visible,false);assert.equal(chat.visible,false);closed.destroyed=true;
  visibility.restore();
  assert.equal(pet.visible,true);assert.equal(chat.visible,true);assert.equal(chat.minimized,true);assert.equal(hidden.visible,false);assert.equal(closed.visible,false);
  assert.equal(visibility.active(),false);
});

test('a new role can defer its first display until the batch is restored',()=>{
  const visibility=createRoleWindowVisibility(),pet=window(false);
  visibility.hide([pet]);visibility.deferShow(pet);assert.equal(pet.visible,false);
  visibility.restore();assert.equal(pet.visible,true);
});

test('a transient window that finished while hidden stays closed on restore',()=>{
  let wanted=true;const pet=window(true),speech=window(true);
  const visibility=createRoleWindowVisibility({restoreAllowed:value=>value!==speech||wanted});
  visibility.hide([pet,speech]);wanted=false;visibility.restore();
  assert.equal(pet.visible,true);assert.equal(speech.visible,false);
});

test('one failed window restoration does not prevent other windows from returning',()=>{
  const visibility=createRoleWindowVisibility(),first=window(true),second=window(true);
  visibility.hide([first,second]);first.showInactive=()=>{throw Error('closed');};
  assert.equal(visibility.restore().length,1);assert.equal(second.visible,true);
});

test('one failed window hide does not leave the other windows visible',()=>{
  const visibility=createRoleWindowVisibility(),first=window(true),second=window(true);
  first.hide=()=>{throw Error('unavailable');};
  assert.equal(visibility.hide([first,second]).length,1);assert.equal(second.visible,false);
  assert.equal(visibility.restore().length,0);assert.equal(second.visible,true);
});

test('a window destroyed while checking restore permission does not block other windows',()=>{
  const first=window(true),second=window(true),visibility=createRoleWindowVisibility({restoreAllowed:value=>{if(value===first)throw Error('destroyed');return true;}});
  visibility.hide([first,second]);assert.equal(visibility.restore().length,1);assert.equal(second.visible,true);
});
