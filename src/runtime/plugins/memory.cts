module.exports={id:'business.memory',name:'长期记忆',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['character.memory','ui.contributions'],
  ui:[{id:'memory-models',kind:'settings',scope:'role',section:'models',block:'memory',label:'记忆总结模型'},{id:'memory-content',kind:'settings',scope:'role',section:'content',block:'memory',label:'长期记忆'}],
  description:'提供本地记忆、相关召回、自动或手动整理、编辑与遗忘。停用停止提取与召回，保留记忆、遗忘标记和待整理资料；独立聊天与已确认提醒继续可用。',
  create({registerMemory,signal}){let feature;return {
    start(){feature=require('./memory-runtime.cjs').createMemoryRuntime({signal});registerMemory(feature);},
    async stop(){await feature?.close();},dispose(){feature=null;}
  };}
};
