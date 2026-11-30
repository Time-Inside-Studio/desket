function createConfirmation(dialog,text=(selector,values={})=>require('./platform/native-dialog-i18n.cjs').text('zh-CN',selector,values)){
  const pending=new WeakSet();
  return async function confirm(owner,options){
    if(!owner||owner.isDestroyed()||pending.has(owner))return false;
    pending.add(owner);
    try{
      const {response}=await dialog.showMessageBox(owner,{type:'question',buttons:[text(($) => $['native-cancel']),text(($) => $['native-continue'])],defaultId:0,cancelId:0,noLink:true,...options});
      return response===1&&!owner.isDestroyed();
    }finally{
      pending.delete(owner);
      // Avoid Chromium's synchronous confirm path; restore both native and renderer focus.
      if(!owner.isDestroyed()&&owner.isVisible()&&!owner.webContents.isDestroyed()){
        owner.focus();owner.webContents.focus();
      }
    }
  };
}
module.exports={createConfirmation};
