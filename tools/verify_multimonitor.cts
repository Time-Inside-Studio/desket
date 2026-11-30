// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Hidden native windows only: never moves the OS pointer or reads user data.
const {app,BrowserWindow,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const Native=require('../dist/runtime/native-window.cjs');
const out=path.resolve(__dirname,'../qa/multimonitor-report.json');
app.setPath('userData',path.resolve(__dirname,'../qa/multimonitor-profile'));
app.on('window-all-closed',()=>{});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
  const displays=screen.getAllDisplays(),report={displays,checks:[],samples:[],errors:[]};let w;
  try{
    const a=displays[0].workArea;
    w=new BrowserWindow({show:false,x:a.x+100,y:a.y+100,width:400,height:500,frame:false,transparent:true,resizable:false,skipTaskbar:true});
    const mover=Native.create(w,screen,displays);
    for(const d of [...displays,...displays.slice().reverse()]){
      for(const offset of [-300,-201,-200,-199,-100,-1,0,100,d.workArea.width-300]){
        const target={x:d.workArea.x+offset,y:d.workArea.y+100};
        const moved=mover.move(target.x,target.y);await delay(80);
        const actual=w.getBounds(),physical=mover.physicalBounds();
        const ok=moved&&Math.abs(actual.x-target.x)<=2&&Math.abs(actual.y-target.y)<=2;
        report.samples.push({target,actual,physical});report.checks.push({name:'native origin round trip '+d.id+' offset '+offset,ok});
      }
    }
  }catch(error){report.errors.push(error.stack);}
  finally{if(w&&!w.isDestroyed())w.destroy();}
  report.ok=!report.errors.length&&report.checks.every(c=>c.ok);
  fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2));
  app.exit(report.ok?0:1);
}).catch(error=>{console.error(error);app.exit(1);});
