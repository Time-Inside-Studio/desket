module.exports={id:'core.worldbook',name:'世界书',version:'1.0.0',apiVersion:1,scope:'platform',ui:[{id:'worldbook',kind:'settings',scope:'role',section:'content',block:'worldbook',label:'世界书'}],capabilities:['ui.contributions','prompt.context'],description:'为角色对话补充集合共享背景与角色个人世界书；两层共用本轮额度。平台控制插件启停。',
  create({registerContext}){
    let release=null;
    return {start(){if(!release)release=registerContext('core.worldbook',book=>book);},stop(){release?.();release=null;},dispose(){this.stop();}};
  }
};
