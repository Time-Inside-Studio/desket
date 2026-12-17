// Read foreground geometry for full-screen visibility recovery.
let binding;
function windowsBinding() {
  if (binding !== undefined) return binding;
  binding = null;
  if (process.platform === 'win32') {
    try {
      const ffi = require('koffi');
      const user32 = ffi.load('user32.dll');
      const _rect = ffi.struct('DesketWindowRect', {left:'int32_t',top:'int32_t',right:'int32_t',bottom:'int32_t'});
      binding = {
        foreground: user32.func('uintptr_t __stdcall GetForegroundWindow()'),
        rect: user32.func('int __stdcall GetWindowRect(uintptr_t, _Out_ DesketWindowRect *)'),
      };
    } catch {}
  }
  return binding;
}
function foregroundFullscreen(screen,displays,api=windowsBinding()){
  if(!api?.foreground||!api.rect)return null;
  try{
    const handle=api.foreground(),_rect={left:0,top:0,right:0,bottom:0};
    if(!handle||!api.rect(handle,_rect))return null;
    const bounds=screen.screenToDipRect(null,{x:_rect.left,y:_rect.top,width:_rect.right-_rect.left,height:_rect.bottom-_rect.top});
    return displays.some(({bounds:area})=>bounds.x<=area.x+1&&bounds.y<=area.y+1&&bounds.x+bounds.width>=area.x+area.width-1&&bounds.y+bounds.height>=area.y+area.height-1);
  }catch{return null;}
}
module.exports={foregroundFullscreen};
