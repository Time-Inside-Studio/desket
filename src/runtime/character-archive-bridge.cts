const fs=require('node:fs');
const path=require('node:path');
let files;

function createArchive(options: Record<string, unknown> = {}){return require('./character-archive.cjs').createArchive({...options,pack:options.pack||require('./character-pack.cjs').active()});}

function panelOnly(getPanel,run){
  return (event,...args)=>{
    const panel=getPanel();
    if(!panel||panel.isDestroyed()||event.sender!==panel.webContents||event.senderFrame&&event.senderFrame!==panel.webContents.mainFrame)return {error:'仅可在所属角色档案面板中操作。'};
    return run(...args);
  };
}
module.exports={get files(){return files??=Object.freeze(require('./character-pack.cjs').active().read('archive').files);},createArchive,panelOnly};
