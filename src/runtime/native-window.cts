// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Move a Windows HWND without asking Electron to round and reapply its size.
// Electron setPosition/setBounds can resize by a pixel at fractional display DPI.
let binding;
const {displayForBounds}=require('./geometry.cjs');
function windowsBinding(){
  if(binding!==undefined)return binding;
  binding=null;if(process.platform!=='win32')return null;
  try{
    const ffi=require('koffi'),user32=ffi.load('user32.dll'),winmm=ffi.load('winmm.dll');
    const Rect=ffi.struct('DesketWindowRect',{left:'int32_t',top:'int32_t',right:'int32_t',bottom:'int32_t'});
    binding={
      readMoving:param=>ffi.decode(ffi.decode(param,'uintptr_t'),Rect),
      writeMoving:(param,rect)=>ffi.encode(ffi.decode(param,'uintptr_t'),Rect,rect),
      move:user32.func('int __stdcall SetWindowPos(uintptr_t, uintptr_t, int, int, int, int, uint32_t)'),
      rect:user32.func('int __stdcall GetWindowRect(uintptr_t, _Out_ DesketWindowRect *)'),
      foreground:user32.func('uintptr_t __stdcall GetForegroundWindow()'),
      key:user32.func('int16_t __stdcall GetAsyncKeyState(int)'),
      release:user32.func('int __stdcall ReleaseCapture()'),
      post:user32.func('int __stdcall PostMessageW(uintptr_t, uint32_t, uintptr_t, intptr_t)'),
      begin:winmm.func('uint32_t __stdcall timeBeginPeriod(uint32_t)'),
      end:winmm.func('uint32_t __stdcall timeEndPeriod(uint32_t)')
    };
  }catch{}
  return binding;
}
function create(window,screen,displays=[],api=windowsBinding()){
  let handle=null,timing=false,transforms=[],systemDrag=null,systemStarts=0,systemExits=0;
  if(api)try{const raw=window.getNativeWindowHandle();handle=raw.length===8?raw.readBigUInt64LE():raw.readUInt32LE();}catch{}
  function refresh(items){transforms=items.map(d=>{const p={x:d.bounds.x+Math.floor(d.bounds.width/2),y:d.bounds.y+Math.floor(d.bounds.height/2)},physical=screen.dipToScreenPoint(p);return {...d,reference:p,physical};});}
  function physicalOrigin(bounds){
    // Electron converts window bounds using the display containing most of the
    // rectangle, not its top-left point (which may be transparent/off-screen).
    const d=displayForBounds(transforms,bounds);
    if(d)return {x:Math.round(d.physical.x+(bounds.x-d.reference.x)*d.scaleFactor),y:Math.round(d.physical.y+(bounds.y-d.reference.y)*d.scaleFactor)};
    return screen.dipToScreenRect(null,bounds);
  }
  if(handle)refresh(displays);
  if(handle){
    window.hookWindowMessage(0x231,()=>{if(systemDrag){systemDrag.entered=true;systemStarts++;}});
    window.hookWindowMessage(0x216,(_w,param)=>{
      if(!systemDrag?.constrain||!api.readMoving||!api.writeMoving)return;
      try{
        const r=api.readMoving(param),physical={x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top};
        const dip=screen.screenToDipRect(null,physical),next=systemDrag.constrain(dip);
        if(!next)return;
        const point=physicalOrigin({...dip,x:Math.round(next.x),y:Math.round(next.y)});
        // Only replace the origin; keep Windows' exact physical dimensions at mixed DPI.
        api.writeMoving(param,{left:point.x,top:point.y,right:point.x+physical.width,bottom:point.y+physical.height});
      }catch(error){api.onConstraintError?.(error);}
    });
    window.hookWindowMessage(0x1f,()=>{if(systemDrag)systemDrag.cancelled=true;});
    window.hookWindowMessage(0x100,w=>{if(systemDrag&&w.readUInt32LE()===27)systemDrag.cancelled=true;});
    window.hookWindowMessage(0x232,()=>{const pending=systemDrag;systemDrag=null;if(pending){systemExits++;setImmediate(()=>pending.done({cancelled:!!pending.cancelled}));}});
  }
  return {
    get available(){return !!handle;},get timing(){return timing;},
    get systemDragging(){return !!systemDrag;},
    get systemEntered(){return !!systemDrag?.entered;},
    get systemSessions(){return {started:systemStarts,finished:systemExits};},
    leftDown(){return !!handle&&!!(api.key(1)&0x8000);},
    startSystemDrag(done,constrain){
      if(!handle||systemDrag||window.isDestroyed()||!(api.key(1)&0x8000))return false;
      // SC_MOVE | HTCAPTION: let Windows own the mouse capture and movement loop.
      // Post rather than Send so this call cannot block Electron's JavaScript stack.
      systemDrag={done,constrain,entered:false};api.release();
      if(api.post(handle,0x112,0xF012,0))return true;
      systemDrag=null;return false;
    },
    cancelSystemDrag(){if(systemDrag){systemDrag=null;if(!window.isDestroyed())api.post(handle,0x1f,0,0);}},
    refresh,
    begin(){if(handle&&!timing)timing=api.begin(1)===0;},
    end(){if(timing){api.end(1);timing=false;}},
    move(x,y){
      if(!handle||window.isDestroyed())return false;
      try{const point=physicalOrigin({...window.getBounds(),x:Math.round(x),y:Math.round(y)});
        // SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE: preserve size, focus and Z order.
        return !!api.move(handle,0,point.x,point.y,0,0,0x15);
      }catch{return false;}
    },
    physicalBounds(){if(!handle||window.isDestroyed())return null;const r={};if(!api.rect(handle,r))return null;return {x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top};}
  };
}
// Read geometry only; no foreground titles, application data or focus changes.
function foregroundFullscreen(screen,displays,api=windowsBinding()){
  if(!api?.foreground||!api.rect)return null;
  try{
    const handle=api.foreground(),rect={};
    if(!handle||!api.rect(handle,rect))return null;
    const bounds=screen.screenToDipRect(null,{x:rect.left,y:rect.top,width:rect.right-rect.left,height:rect.bottom-rect.top});
    return displays.some(({bounds:area})=>bounds.x<=area.x+1&&bounds.y<=area.y+1&&bounds.x+bounds.width>=area.x+area.width-1&&bounds.y+bounds.height>=area.y+area.height-1);
  }catch{return null;}
}
module.exports={create,foregroundFullscreen};
