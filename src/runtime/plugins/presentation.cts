module.exports={id:'base.presentation',name:'角色表现',version:'1.0.0',apiVersion:1,scope:'platform',ui:[{id:'appearance',kind:'settings',scope:'role',section:'character',block:'appearance',label:'外观与表现'}],capabilities:['ui.contributions','character.presentation'],
  dependencies:{'base.library':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'}},
  description:'提供独立角色的换衣、姿态、表情、身体子状态和外观菜单。桌面陪伴与场景需要此插件；先保存并停用依赖功能才能停用。',
  create({registerPresentation,dependency}){let feature,release;return {
    start(){dependency('library.service','library');feature=require('./presentation-runtime.cjs').createPresentationRuntime();release=registerPresentation(feature);},
    stop(){feature?.close();release?.();release=null;},dispose(){feature=null;}
  };}
};
