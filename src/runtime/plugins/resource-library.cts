module.exports=function resourceLibrary({root,empty=false,settings,packageService}){
  return {id:'base.library',name:'角色与素材库',version:'1.0.0',apiVersion:1,scope:'platform',ui:[{id:'library',kind:'action',scope:'role',command:'library',label:'互动台词'}],capabilities:['ui.contributions','library.service'],dependencies:{},
    description:'提供角色资源包、作品分组、角色素材和分组通用素材管理。停用后保留已安装内容与个人资料。',
    create({registerLibrary}){let release;return {
      start(){
        const {CharacterLibrary}=require('../character-library.cjs'),{ContentLibrary}=require('../platform/content-library.cjs');
        const library=packageService?packageService.library:new CharacterLibrary(root,empty?{builtinRoot:null}:undefined);
        const content=packageService?packageService.content:new ContentLibrary({settings,library});
        release=registerLibrary({view:()=>library.view(),resolve:(...args)=>library.resolve(...args),library,content});
      },stop(){release?.();release=null;},dispose(){this.stop();}
    };}
  };
};
