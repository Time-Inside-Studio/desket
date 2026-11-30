// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Real HWND/WM_MOVING round trip, without moving the OS cursor or taking mouse capture.
const {app,BrowserWindow,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),ffi=require('koffi');
const Native=require('../dist/runtime/native-window.cjs'),{EdgeInteraction}=require('../dist/runtime/edge-interaction.cjs');
const out=path.resolve(__dirname,'../qa/edge-native-report.json');
app.setPath('userData',path.resolve(__dirname,'../qa/edge-native-profile'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  const report={checks:[],errors:[],displays:[]};let w,pointer;
  const check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)report.errors.push(name);};
  try{
    const Rect=ffi.struct('EdgeProbeRect',{left:'int32_t',top:'int32_t',right:'int32_t',bottom:'int32_t'});
    const send=ffi.load('user32.dll').func('intptr_t __stdcall SendMessageW(uintptr_t, uint32_t, uintptr_t, intptr_t)');
    pointer=ffi.alloc(Rect,1);
    for(const display of screen.getAllDisplays()){
      const area=display.workArea;report.displays.push({id:display.id,scale:display.scaleFactor,area});
      w=new BrowserWindow({show:false,x:area.x+80,y:area.y+80,width:300,height:400,frame:false,resizable:false,skipTaskbar:true});
      const raw=w.getNativeWindowHandle(),handle=raw.length===8?raw.readBigUInt64LE():raw.readUInt32LE();
      const api={key:()=>0x8000,release:()=>1,post:()=>1,
        onConstraintError:error=>report.errors.push(error.stack),
        readMoving:param=>ffi.decode(ffi.decode(param,'uintptr_t'),Rect),
        writeMoving:(param,r)=>ffi.encode(ffi.decode(param,'uintptr_t'),Rect,r)};
      const mover=Native.create(w,screen,[],api),visible={x:20,y:30,width:200,height:300};
      let received=0,actualPose=null;
      check(display.id+' mock capture starts',mover.startSystemDrag(()=>{},bounds=>{
        received++;const edge=new EdgeInteraction('standing',{x:0,y:0});
        const result=edge.step({bounds,area,visible,cursor:{x:0,y:40}});actualPose=result.pose;return result.bounds;
      }));
      const dip={x:area.x-100,y:area.y+area.height-200,width:300,height:400};
      const physical=screen.dipToScreenRect(w,dip),before={left:physical.x,top:physical.y,right:physical.x+physical.width,bottom:physical.y+physical.height};
      ffi.encode(pointer,Rect,before);send(handle,0x216,0,ffi.address(pointer));
      for(let i=0;i<30&&!received;i++)await delay(20);
      const after=ffi.decode(pointer,Rect),expected=screen.dipToScreenRect(null,{...dip,x:area.x-visible.x,y:area.y+area.height-visible.y-visible.height});
      check(display.id+' actual native hook receives WM_MOVING',received===1);
      check(display.id+' visible bounds clamp before native commit',after.left===expected.x&&after.top===expected.y);
      check(display.id+' native callback detects bottom sit',actualPose==='sitting');
      check(display.id+' physical dimensions remain exact',after.right-after.left===before.right-before.left&&after.bottom-after.top===before.bottom-before.top);
      mover.cancelSystemDrag();w.destroy();w=null;
    }
  }catch(e){report.errors.push(e.stack);}
  finally{if(w&&!w.isDestroyed())w.destroy();if(pointer)ffi.free(pointer);}
  report.ok=!report.errors.length;fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2));app.exit(report.ok?0:1);
});
