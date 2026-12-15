module.exports=function scenePlugin({root,sourceDir}){
  return {id:'base.scene',name:'场景与音乐',version:'1.0.0',apiVersion:1,scope:'platform',ui:[{id:'scene',kind:'settings',scope:'role',section:'content',block:'scene',label:'场景与音乐'},{id:'scene-sound-defaults',kind:'settings',scope:'platform',section:'sound',block:'sound',label:'场景声音默认'},{id:'scene-sound-role',kind:'settings',scope:'role',section:'desktop',block:'sound',label:'桌面与声音'}],capabilities:['ui.contributions','scene.runtime'],
    dependencies:{'base.library':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'},'base.presentation':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'}},
    description:'提供情景窗口、场景表现与音乐播放。停用时关闭场景并恢复桌面角色，保留背景和音乐选择。',
    create({registerScene,dependency}){let feature,release,closed=false;
      const close=()=>{closed=true;return feature?.close();};
      const open=(...args)=>{if(closed)return {error:'场景插件正在停止'};if(!feature){const {BrowserWindow,screen}=require('desket-host');feature=require('./scene-runtime.cjs').createSceneRuntime({BrowserWindow,screen,root,sourceDir});}return feature.open(...args);};
      return {
      start(){dependency('library.service','library');dependency('character.presentation','presentation');release=registerScene({open,close});},
      async stop(){await close();release?.();release=null;},dispose(){feature=null;}
    };}
  };
};
