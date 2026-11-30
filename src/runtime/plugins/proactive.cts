module.exports={id:'business.proactive',name:'主动关心',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['character.proactive','ui.contributions'],
  ui:[{id:'proactive-settings',kind:'settings',scope:'role',section:'proactive',block:'proactive',label:'主动关心'}],
  description:'提供桌面或已绑定 QQ 的文字主动关心、免打扰、未回复限制与任务状态。新角色默认关闭自动调用；停用保留偏好和记录，独立聊天与提醒继续可用。',
  create({registerProactive,signal}){let feature;return {start(){feature=require('./proactive-runtime.cjs').createProactiveRuntime({signal});registerProactive(feature);},async stop(){await feature?.close();},dispose(){feature=null;}};}
};
