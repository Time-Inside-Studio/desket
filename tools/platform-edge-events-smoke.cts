// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const ids=['edge-sit','edge-lift','edge-bottom','edge-top','edge-left','edge-right'];
function observe({pack}){
  const factory=require('../dist/runtime/edge-events-factory.cjs'),create=factory.createEdgeEvents,Packs=require('../dist/runtime/character-pack.cjs');
  const stats={factoryCalls:0,activeReads:0,mainCalls:{},libraryCalls:{},sameBehavior:true},responses=[];
  factory.createEdgeEvents=options=>{
    const main=(new Error().stack.split('\n')[2]||'').includes(path.resolve(__dirname,'../dist/runtime/main.cjs'));
    stats.sameBehavior&&=options.behavior===pack.read('behavior');
    const calls=main?stats.mainCalls:stats.libraryCalls;
    function isolated(name,run){calls[name]=(calls[name]||0)+1;const active=Packs.active;Packs.active=()=>{stats.activeReads++;throw Error('edge-events-active-lookup');};try{return run();}finally{Packs.active=active;}}
    stats.factoryCalls++;const api=isolated('factory',()=>create(options));
    return {labels:api.labels,get local(){return isolated('local',()=>api.local);},isEdge:(...args)=>isolated('isEdge',()=>api.isEdge(...args)),targets:(...args)=>isolated('targets',()=>api.targets(...args))};
  };
  return {
    restore(){factory.createEdgeEvents=create;},
    async verify({pet,role,panel,check,wait,QA,previous}){
      const {screen,ipcMain}=require('electron'),{EdgeInteraction}=require('../dist/runtime/edge-interaction.cjs');
      const step=EdgeInteraction.prototype.step,getCursor=screen.getCursorScreenPoint;
      const before=await role('window.desket.get()'),bounds=pet.getBounds(),displays=screen.getAllDisplays(),area=screen.getDisplayMatching(bounds).workArea;
      const span=displays.reduce((n,d)=>n+Math.abs(d.bounds.x)+Math.abs(d.bounds.y)+d.bounds.width+d.bounds.height,1000);
      let cursor={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2},last,dragReceived=false,receipt;
      const onDrag=event=>{if(event.sender===pet.webContents)dragReceived=true;},onHit=(event,hit)=>{if(event.sender===pet.webContents)receipt=hit;};
      ipcMain.on('drag:start',onDrag);ipcMain.on('pet:hit',onHit);
      try{
        await role('window.__edgeReceived=[];window.__edgeUnsubscribe=window.desket.onSpeech(line=>{if(line?.event)window.__edgeReceived.push(line);});true;');
        screen.getCursorScreenPoint=()=>({...cursor});
        EdgeInteraction.prototype.step=function(input){const result=step.call(this,input);last={event:this.event,pose:this.pose};return result;};
        for(const id of ids){
          await role('window.desket.appearanceManual({unlock:"all"})');
          const seated=id==='edge-lift'||id==='edge-bottom',pose=seated?'sitting':'standing';
          // Prepare poses through the real focus setting so independent cases
          // do not accumulate the normal four-switch exclusive easter egg.
          await role('window.desket.settings('+JSON.stringify({pose,behaviorMode:'fixed',mode:'original',activityArea:'screen',focusMode:true,clickThrough:false,lockPosition:false,autoSleep:false})+')');
          await wait(()=>receipt?.pose===pose,'real silhouette before '+id);
          await role('window.desket.settings({focusMode:false})');
          const b=pet.getBounds();pet.setBounds({...b,x:Math.round(area.x+(area.width-b.width)/2),y:Math.round(area.y+(area.height-b.height)/2)});
          const start=pet.getBounds();cursor={x:start.x+start.width/2,y:start.y+start.height/2};last=null;dragReceived=false;
          await role('window.desket.dragStart('+JSON.stringify({pose,client:{x:start.width/2,y:start.height/2}})+')');
          await wait(()=>dragReceived,'main received drag start '+id);
          if(id==='edge-lift')cursor.y-=70;
          else if(id==='edge-sit'||id==='edge-bottom')cursor.y+=span;
          else if(id==='edge-top')cursor.y-=span;
          else cursor.x+=id==='edge-left'?-span:span;
          await wait(()=>last?.event===id,'real detector '+id);
          await role('window.desket.dragEnd()');
          const target=id==='edge-sit'?'sitting':id==='edge-lift'?'standing':pose;
          await wait(async()=>{const s=await role('window.desket.get()'),lines=await role('window.__edgeReceived');return lines.some(line=>line.event===id&&line.text===pack.read('behavior').edge[id])&&s.settings.pose===target;},'selected response '+id);
          const state=await role('window.desket.get()'),line=await role('window.__edgeReceived.find(line=>line.event==='+JSON.stringify(id)+')'),bank=await panel('window.desket.libraryLocalGet('+JSON.stringify({comboId:'screen-edges',part:id})+')');
          check((previous?'second':'first')+' real drag plays selected '+id+' and library preview agrees',line.source==='edge-local'&&bank.defaults[0]===line.text);
          responses.push({event:id,text:line.text,pose:state.settings.pose,preview:bank.defaults[0]});
          await new Promise(resolve=>setTimeout(resolve,340));
        }
        check((previous?'second':'first')+' main and library edge factories use selected behavior without active or legacy local',stats.factoryCalls===2&&stats.sameBehavior&&stats.mainCalls.local>=6&&stats.libraryCalls.local>=6&&stats.activeReads===0&&!require.cache[require.resolve('../dist/runtime/edge-events.cjs')]);
        fs.writeFileSync(path.join(QA,previous?'edge-events-second.json':'edge-events-first.json'),JSON.stringify({...stats,responses,realDetector:true,setupUsesFocusMode:true},null,2));
      }catch(error){
        fs.writeFileSync(path.join(QA,previous?'edge-events-second-failure.json':'edge-events-first-failure.json'),JSON.stringify({...stats,responses,last,receipt,received:await role('window.__edgeReceived'),error:String(error.stack),snapshot:await role('window.desket.get()')},null,2));throw error;
      }finally{
        ipcMain.removeListener('drag:start',onDrag);ipcMain.removeListener('pet:hit',onHit);
        await role('window.__edgeUnsubscribe?.();delete window.__edgeUnsubscribe;delete window.__edgeReceived;');
        EdgeInteraction.prototype.step=step;screen.getCursorScreenPoint=getCursor;
        await role('window.desket.dragEnd({cancel:true})');
        const keys=['pose','behaviorMode','mode','activityArea','focusMode','clickThrough','lockPosition','autoSleep'];
        await role('window.desket.settings('+JSON.stringify({...Object.fromEntries(keys.map(key=>[key,before.settings[key]])),focusMode:true})+')');
        await role('window.desket.settings('+JSON.stringify({focusMode:before.settings.focusMode})+')');pet.setBounds(bounds);
      }
    }
  };
}
module.exports={observe};
