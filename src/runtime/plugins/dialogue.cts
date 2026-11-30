module.exports={id:'business.dialogue',name:'角色对话与模型路由',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['character.dialogue','ui.contributions'],
  ui:[{id:'dialogue-chat',kind:'settings',scope:'role',section:'models',block:'chat',label:'文字聊天'},{id:'dialogue-presentation',kind:'settings',scope:'role',section:'models',block:'presentationModel',label:'角色表现模型'}],
  description:'按角色人设与用途连接生成对话及表现。停用取消聊天、表现和后台台词生成，暂停新的主动关心；保留聊天记录、连接、记忆和提醒。',
  create({signal,registerDialogue}){let service;return {
    start(){service=require('./dialogue-runtime.cjs').createDialogueRuntime({signal});registerDialogue(service);},
    stop:()=>service?.close(),dispose(){service=null;}
  };}
};
