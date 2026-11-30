// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Standalone UI verifiers use the same pack bridge as the application.
const {app,ipcMain,protocol}=require('electron');
const path=require('node:path'),Packs=require('../dist/runtime/character-pack.cjs');
function install({ownProtocol=false}={}){
  const root=path.resolve(process.argv.find(arg=>arg.startsWith('--root='))?.slice(7)||path.join(__dirname,'..'));
  const pack=new Packs.CharacterPack(path.join(root,'assets'));pack.validate();
  ipcMain.handle('character:pack',()=>pack.summary());
  ipcMain.handle('character:resource',(_event,name)=>{
    if(!['appearance','layerCatalog'].includes(name))throw Error('Unknown renderer character resource');
    return {pack:pack.summary(),data:name==='appearance'?{...pack.read(name),characterRules:{appearance:pack.read('appearanceRules'),interactions:pack.read('interactionRules')}}:pack.catalog()};
  });
  ipcMain.handle('character:library',(_event,command)=>command==='view'?{activeId:pack.manifest.characterId,activeVersion:'bundled',loadedId:pack.manifest.characterId,loadedVersion:pack.manifest.packageVersion,items:[{...pack.summary(),version:'bundled',builtin:true}],extensions:[],errors:[]}:({error:'验收模式不安装资源。'}));
  if(!ownProtocol){
    protocol.registerSchemesAsPrivileged([{scheme:'desket-asset',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
    app.whenReady().then(()=>protocol.handle('desket-asset',request=>Packs.mediaResponse(request.url,pack)));
  }
  return pack;
}
module.exports={install};
