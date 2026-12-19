'use strict';

const {rendererPage}=require('./renderer-page.cjs');
const {BrowserWindow,dialog,screen,shell}=require('desket-host');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const {availableFile,isLocal,searchFiles}=require('./file-search.cjs');

function createFileSearchWindow({reveal=file=>shell.showItemInFolder(file),text=(selector,values={})=>require('./platform/native-dialog-i18n.cjs').text('zh-CN',selector,values)}={}){
  let panel,executable,folder,running;
  const results=new Map();
  const options=()=>({executable,folder});
  function handle(window,channel,handler){
    window.webContents.ipc.handle(`file-search:${channel}`,async(event,payload)=>{
      if(window!==panel || event.senderFrame!==window.webContents.mainFrame) return {error:text(($) => $['native-invalid-request-source'])};
      try{return await handler(payload);}
      catch{return {error:text(($) => $['native-operation-failed-try-again'])};}
    });
  }
  function attach(window){
    handle(window,'options',options);
    handle(window,'pick',async kind=>{
      if(running || !['executable','folder'].includes(kind)) return options();
      const isExecutable=kind==='executable';
      const selected=await dialog.showOpenDialog(window,isExecutable?{
        title:text(($) => $['native-choose-official-voidtools-es-exe']),properties:['openFile'],filters:[{name:text(($) => $['native-everything-command-line']),extensions:['exe']}]
      }:{title:text(($) => $['native-choose-search-folder']),properties:['openDirectory']});
      if(window!==panel || selected.canceled) return options();
      const location=await fs.realpath(selected.filePaths[0]);
      if(window!==panel) return options();
      if(!isLocal(location)) return {error:text(($) => $['native-choose-location-local-disk'])};
      if(isExecutable && path.basename(location).toLowerCase()!=='es.exe') return {error:text(($) => $['native-choose-es-exe-extracted-from-official-archive'])};
      if(isExecutable) executable=location; else folder=location;
      results.clear();
      return options();
    });
    handle(window,'search',async request=>{
      if(running) return {error:text(($) => $['native-search-already-running'])};
      results.clear();
      if(!executable) return {error:text(($) => $['native-choose-official-es-exe'])};
      if(!request || typeof request.keyword!=='string' || typeof request.global!=='boolean') return {error:text(($) => $['native-invalid-search-parameters'])};
      if(!request.global && !folder) return {error:text(($) => $['native-search-folder-required'])};
      const directory=request.global?null:folder;
      const controller=new AbortController();
      running=controller;
      try{
        const {files,limited}=await searchFiles(executable,request.keyword,directory,{signal:controller.signal});
        if(controller.signal.aborted) return {error:text(($) => $['native-search-canceled'])};
        const items=files.map(file=>{
          const id=randomUUID();
          results.set(id,{file,directory});
          return {id,name:path.basename(file),file};
        });
        return {items,limited};
      }catch(error){return {error:error.message};}
      finally{if(running===controller) running=null;}
    });
    handle(window,'reveal',async id=>{
      const item=results.get(id);
      if(!item || !await availableFile(item.file,item.directory) || results.get(id)!==item) return {error:text(($) => $['native-search-result-expired'])};
      reveal(item.file);
      return {ok:true};
    });
  }
  return {
    window:()=>panel,
    close:()=>panel?.destroy(),
    setLanguage:()=>{if(panel&&!panel.isDestroyed())panel.setTitle(text(($) => $['native-companion-find-files']));},
    async open(anchor){
      if(panel){
        if(panel.isMinimized()) panel.restore();
        if(!panel.webContents.isLoadingMainFrame()) panel.show();
        panel.focus();
        return;
      }
      const area=screen.getDisplayMatching(anchor).workArea;
      const width=Math.min(630,area.width),height=Math.min(540,area.height);
      const x=Math.max(area.x,Math.min(anchor.x+anchor.width+12,area.x+area.width-width));
      const y=Math.max(area.y,Math.min(anchor.y,area.y+area.height-height));
      const window=new BrowserWindow({title:text(($) => $['native-companion-find-files']),width,height,minWidth:Math.min(470,width),minHeight:Math.min(380,height),x,y,
        ...(process.platform==='darwin'?{titleBarStyle:'hidden',titleBarOverlay:{height:46}}:{}),
        show:false,backgroundColor:'#f4f4f6',webPreferences:{preload:path.join(__dirname,'../host/file-search-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false}});
      panel=window;
      window.removeMenu();
      window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      window.webContents.on('will-navigate',event=>event.preventDefault());
      attach(window);
      window.once('ready-to-show',()=>{if(window===panel) window.show();});
      window.once('closed',()=>{running?.abort();running=null;results.clear();panel=null;});
      try{await window.loadFile(rendererPage('file-search.html'));}
      catch(error){if(!window.isDestroyed()) window.destroy();throw error;}
    }
  };
}

module.exports={createFileSearchWindow};
