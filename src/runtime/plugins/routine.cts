module.exports={id:'base.routine',name:'活动与作息',version:'1.0.0',apiVersion:1,scope:'platform',ui:[{id:'routine',kind:'settings',scope:'role',section:'behavior',block:'routine',label:'活动与作息'}],capabilities:['ui.contributions','character.routine'],
  description:'提供自由活动、闲时转向、自动睡眠和本地主动对白。停用后使用固定姿态，保留手动休息和作息偏好；重新启用后恢复，主动对白重新计时。养成数值单独保留。',
  create({registerRoutine}){let feature,release;return {
    start(){feature=require('./routine-runtime.cjs').createRoutineRuntime();release=registerRoutine(feature);},
    stop(){feature?.close();release?.();release=null;},dispose(){feature=null;}
  };}
};
