// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {rendererPage}=require('./renderer-page.cjs');
const {BrowserWindow,ipcMain,dialog}=require('electron'),path=require('node:path'),fs=require('node:fs');
module.exports=function({app,characterLibrary,smoke,QA,ROOT}){
  if(!smoke){
    return require('./platform-shell.cjs')({app,characterLibrary,smoke,QA,ROOT});
  }
  if(smoke&&!app.isReady?.())app.disableHardwareAcceleration();
  let window;const errors=[];
  const trusted=event=>event.sender===window?.webContents&&event.senderFrame===window.webContents.mainFrame;
  ipcMain.handle('character:library',async(event,command,input={})=>{
    if(!trusted(event))return {error:'请从资源库窗口管理角色。'};
    try{
      if(command==='view')return {...characterLibrary.view(),loadedId:null,loadedVersion:null};
      if(command==='preview'){
        const testFolder=smoke&&process.argv.find(arg=>arg.startsWith('--character-import-root='))?.slice(24);
        if(testFolder)return characterLibrary.preview(testFolder);
        const chosen=await dialog.showOpenDialog(window,{title:'选择角色资源包文件夹',properties:['openDirectory']});
        return chosen.canceled?{cancelled:true}:characterLibrary.preview(chosen.filePaths[0]);
      }
      if(command==='install')return characterLibrary.install(input.token);
      if(command==='select'){
        characterLibrary.select(input.characterId,input.version);
        if(smoke)return {ok:true,restartRequired:true};
        app.relaunch();app.quit();return {ok:true,restarting:true};
      }
      return {error:'请先安装并选择一个可用角色。'};
    }catch(error){return {error:error.message};}
  });
  ipcMain.handle('ui:confirm',()=>false);
  app.on('second-instance',()=>{window?.show();window?.focus();});
  app.on('window-all-closed',()=>app.quit());
  app.whenReady().then(async()=>{
    window=new BrowserWindow({title:'桌宠资源库',width:860,height:650,minWidth:620,minHeight:460,show:false,backgroundColor:'#f4f4f6',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'../electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false,offscreen:smoke}});
    if(smoke)window.webContents.on('console-message',(_event,details)=>{if(details.level>=3)errors.push(details.message);});
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',event=>event.preventDefault());
    await window.loadFile(rendererPage('empty-library.html'));
    window.showInactive();
    if(smoke&&process.argv.includes('--independent-step=empty')){
      fs.mkdirSync(QA,{recursive:true});require(path.join(ROOT,'tools/empty-library-smoke.cts'))({app,characterLibrary,QA,errors,panel:()=>window,globalDir:app.getPath('userData')});
    }
  }).catch(error=>{dialog.showErrorBox('资源库未能打开',error.message);app.quit();});
};
