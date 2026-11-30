module.exports=options=>({id:'base.interaction',name:'本地互动',version:'1.0.0',apiVersion:1,scope:'platform',ui:[{id:'voice-defaults',kind:'settings',scope:'platform',section:'sound',block:'voice',label:'短语音默认'},{id:'voice-role',kind:'settings',scope:'role',section:'desktop',block:'voice',label:'桌面与声音'}],capabilities:['ui.contributions','character.interaction'],
  dependencies:{'base.presentation':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'}},
  description:'提供点击、触摸、日常动作、拥抱、短语音和洗澡。停用取消自身等待、自动调度与播放并关闭洗澡窗口，保留角色资料和语库；独立聊天及手动语库生成继续。',
  create({registerInteraction,dependency}){let feature,release;return {
    start(){dependency('character.presentation','presentation');feature=require('./interaction-runtime.cjs').createInteractionRuntime(options);release=registerInteraction(feature);},
    async stop(){await feature?.close();release?.();release=null;},dispose(){feature=null;}
  };}
});
