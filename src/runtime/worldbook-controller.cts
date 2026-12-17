const fs=require('node:fs'),path=require('node:path');
const Worldbook=require('./worldbook.cjs');
const {translateKnownMessage}=require('./platform/native-dialog-i18n.cjs');
function create({store,dialog,getPanel,documents,characterName,text=(selector,values=undefined)=>require('./platform/native-dialog-i18n.cjs').text('zh-CN',selector,values)}){
  let pending=null;
  return async function command(event,action,input:{book?:unknown;revision?:number;token?:string;text?:string}={}){
    const panel=getPanel();if(!panel||event.sender!==panel.webContents)return {error:'请在偏好设置中管理世界书'};
    try{
      if(action==='get')return store.read();
      if(action==='save')return store.save(input.book,input.revision);
      if(action==='preview')return Worldbook.select(Worldbook.validate(input.book,store.characterId),String(input.text||''));
      if(action==='export'){
        const {book}=store.read(),chosen=await dialog.showSaveDialog(panel,{title:text(($) => $['native-export-worldbook']),defaultPath:path.join(documents,characterName+'-世界书.json'),filters:[{name:text(($) => $['native-worldbook-json']),extensions:['json']}]});
        if(chosen.canceled)return {cancelled:true};
        const target=path.resolve(chosen.filePath),root=path.resolve(store.root);
        if(target.toLowerCase()===root.toLowerCase()||target.toLowerCase().startsWith((root+path.sep).toLowerCase()))throw Error('请选择角色资料目录以外的位置导出');
        fs.writeFileSync(target,JSON.stringify(book,null,2)+'\n');return {ok:true};
      }
      if(action==='import-preview'){
        pending=null;const chosen=await dialog.showOpenDialog(panel,{title:text(($) => $['native-import-worldbook-json']),properties:['openFile'],filters:[{name:text(($) => $['native-worldbook-json']),extensions:['json']}]});
        if(chosen.canceled)return {cancelled:true};
        const file=chosen.filePaths[0];if(fs.statSync(file).size>Worldbook.MAX_BYTES)throw Error('世界书文件超过1 MB');
        const raw=JSON.parse(fs.readFileSync(file,'utf8')),{revision}=store.read();
        const book=Worldbook.validate(raw,store.characterId,{rebind:true}),token=require('node:crypto').randomUUID();
        pending={token,book,revision};return {token,book,sourceCharacterId:raw.characterId};
      }
      if(action==='import-apply'){
        if(!pending||pending.token!==input.token)throw Error('请先选择并预览要导入的世界书');
        const result=store.save(pending.book,pending.revision);pending=null;return result;
      }
      throw Error('未知世界书操作');
    }catch(error){return {error:error instanceof SyntaxError?'世界书 JSON 格式无效':translateKnownMessage(error.message,text)};}
  };
}
module.exports={create};
