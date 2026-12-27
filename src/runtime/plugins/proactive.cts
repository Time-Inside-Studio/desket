module.exports={id:'business.proactive',name:'主动消息发送',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['character.proactive','ui.contributions'],
  ui:[{id:'proactive-settings',kind:'settings',scope:'role',section:'proactive',block:'proactive',label:'主动消息发送'}],
  description:'支持桌面对话后的主动补充，以及通过桌面或已绑定 QQ 发送定时关心。可设置接收会话、免打扰时段和连续未回复上限',
  create({registerProactive,signal}){let feature;return {start(){feature=require('./proactive-runtime.cjs').createProactiveRuntime({signal});registerProactive(feature);},async stop(){await feature?.close();},dispose(){feature=null;}};}
};
