// Transitional provider. The old runtime still contains business modules.
module.exports=function desktopCompanion({launch}){
  return {id:'base.desktop',name:'桌面陪伴',version:'1.0.0',apiVersion:1,scope:'platform',ui:[{id:'runtime',kind:'navigation',scope:'platform',page:'runtime',label:'运行状态'},{id:'launch',kind:'action',scope:'role',command:'launch',label:'启动角色'},{id:'desktop-defaults',kind:'settings',scope:'platform',section:'desktop',block:'desktop',label:'桌面默认'},{id:'desktop-role',kind:'settings',scope:'role',section:'desktop',block:'desktop',label:'桌面与声音'}],capabilities:['ui.contributions','character.runtime'],
    dependencies:{'base.library':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'},'base.presentation':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'}},
    description:'提供角色启动、显示和保存停止，借用角色表现服务。互动、场景和作息由对应插件提供；当前仍使用兼容运行适配器，养成、AI、QQ 等业务尚待继续拆分。',
    create({registerRuntime,dependency}){let release;return {
      start(){dependency('library.service','library');dependency('character.presentation','presentation');release=registerRuntime(launch);},
      stop(){release?.();release=null;},dispose(){this.stop();}
    };}
  };
};
