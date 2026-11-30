module.exports={id:'business.reminders',name:'重要事件与提醒',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['character.reminders'],
  description:'提供本地备忘、生日与纪念日提醒、年度重复和可选祝福。停用停止提醒处理与生成，保留事件及投递记录；不停止独立聊天或其他业务。',
  create({registerReminders,signal}){let feature;return {
    start(){feature=require('./reminders-runtime.cjs').createReminderRuntime({signal});registerReminders(feature);},
    async stop(){await feature?.close();},dispose(){feature=null;}
  };}
};
