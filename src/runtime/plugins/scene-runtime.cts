const {rendererPage}=require('../renderer-page.cjs');
const path=require('node:path');
const {sceneWindowSize}=require('../scene-positions.cjs');

// Role state is supplied by the runtime adapter. This feature owns the scene
// windows and their restoration, while the host owns lifecycle admission.
function createSceneRuntime({BrowserWindow,screen,root}){
  const windows=new Set<any>();let accepting=true;
  function open(c,part){
    if(!accepting)return {error:'场景插件正在停止'};
    if(c.quitting)return;
    if(c.replyInteraction.blocked(c.chatController)||c.touchWaiter.pending)return {bodyInteractionBlocked:true};
    if(c.sceneWindow&&!c.sceneWindow.isDestroyed()){const result=c.beginTouch(part,{open:true});c.revealPanel(c.sceneWindow);return result;}
    c.cancelDesktopInteraction();
    const area=screen.getDisplayMatching(c.pet.getBounds()).workArea;
    const dark=c.panelAppearance?.()==='dark';
    const color=dark?'#18181c':'#f4f4f6';
    const size=sceneWindowSize(area,960,c.sceneCanvas?.(c.sceneStats().sceneLocation));
    const window=new BrowserWindow({title:c.roleTitle?.(($) => $['native-window-character-scene'])||c.characterPack.manifest.name+' · 情景互动',...size,minWidth:Math.min(520,size.width),minHeight:Math.min(340,size.height),show:false,autoHideMenuBar:true,backgroundColor:color,titleBarStyle:'hidden',titleBarOverlay:{color,symbolColor:dark?'#f0f0f4':'#18181b',height:46},icon:path.join(root,'assets/icon.png'),webPreferences:c.prefs()});
    window.setWindowButtonsTheme?.(dark?'dark':'light');
    windows.add(window);window.once('closed',()=>windows.delete(window));
    c.sceneRestore={visible:c.pet.isVisible(),composerWanted:c.composerWanted,wanted:true,pose:c.currentPose()};
    c.desktopSession?.invalidate();const entry=c.sceneStats();c.sceneSession=new c.CharacterSession(entry.settings,entry.sceneLocation,c.sceneRestore.pose);
    if(c.desktopSession){c.sceneSession.baselines=structuredClone(c.desktopSession.baselines);c.sceneSession.locks={...c.desktopSession.locks};}
    c.sceneWindow=window;c.secureWindow(window);
    if(c.drag)c.endDrag(true);
    clearTimeout(c.toolbarTimer);c.toolbarHovered=false;c.toolbarWanted=false;c.composerWanted=false;
    if(c.lastSpeech)c.pet.webContents.send('speech:page',{...c.lastSpeech,phase:'complete',page:0,offset:0});
    c.lastSpeech=null;c.speechWanted=false;c.speechHovered=false;c.visualEffects.clear();
    c.pet.hide();c.syncFloats();c.setRenderActivity();
    let confirming=false,confirmed=false;
    window.on('close',event=>{
      if(confirmed||!accepting||c.quitting||c.sceneWindow!==window)return;
      if(confirming){event.preventDefault();return;}
      const allowed=c.confirmSceneClose?.()??true;
      if(allowed===true)return;
      event.preventDefault();confirming=true;
      Promise.resolve(allowed).then(ok=>{
        if(ok&&c.sceneWindow===window&&!window.isDestroyed()){confirmed=true;window.close();}
      },()=>{}).finally(()=>{confirming=false;});
    });
    window.on('closed',()=>{
      if(c.sceneWindow!==window)return;
      if(c.quitting){c.sceneSession=null;c.sceneWindow=null;c.sceneContext=null;c.sceneRestore=null;return;}
      c.cancelSceneChat?.();
      c.replyInteraction.clear(window);
      const restore=c.sceneRestore,finished=c.sceneSession,exitPatch=finished?.exit();
      c.sceneSession=null;c.sceneWindow=null;c.sceneContext=null;c.sceneRestore=null;
      if(exitPatch){
        c.state.settings=c.S.validateSettings(exitPatch,c.state.settings);
        if(c.desktopSession){
          c.desktopSession.invalidate();
          c.desktopSession.settings=c.S.validateSettings(exitPatch,c.desktopSession.settings);
          c.desktopSession.locks={...finished.locks};
          c.desktopSession.body=structuredClone(finished.body);
          c.desktopSession.universal=finished.universal;c.desktopSession.bodyManual=finished.bodyManual;
          c.desktopSession.baselines=structuredClone(finished.baselines);
          c.desktopSession.versions={...finished.versions};
          c.desktopSession.poseOwned=finished.poseOwned;
          c.desktopSession.revision++;
          c.desktopSession.sync(c.state.settings,c.appearanceSnapshot().appearanceEdits);
        }
        c.persist();
      }
      if(c.quitting)return;
      c.composerWanted=!!restore?.composerWanted;c.broadcast();if(restore?.visible)c.showPet();c.setRenderActivity();
    });
    let result;
    if(c.chatController){const context=c.Dialogue.partBank(c.sceneStats(),part,c.currentPose());result=c.sceneContext={part:context.part,scene:context.scene,outfit:context.outfit,helmet:context.helmet,pose:context.pose,text:''};c.broadcast();}
    else result=c.beginTouch(part,{open:true});
    window.loadFile(rendererPage('scene.html')).then(()=>{if(accepting&&!c.quitting&&c.sceneWindow===window&&c.sceneRestore?.wanted)c.revealPanel(window);}).catch(()=>{if(!window.isDestroyed())window.close();});
    return result;
  }
  async function close(){
    accepting=false;
    await Promise.all([...windows].map(window=>window.isDestroyed()?Promise.resolve():new Promise(resolve=>{window.once('closed',resolve);window.close();})));
  }
  return Object.freeze({open,close});
}
module.exports={createSceneRuntime};
