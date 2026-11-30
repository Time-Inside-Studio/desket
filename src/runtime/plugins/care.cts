module.exports={id:'business.care',name:'养成与关系',version:'1.0.0',apiVersion:1,scope:'platform',
  description:'提供饱腹、精力、洁净度、养成强度和相处偏好。停用冻结数值并保留关系资料；重新启用不补扣停用期间的消耗。',
  capabilities:['character.care','ui.contributions'],ui:[
    {id:'care',kind:'settings',scope:'role',section:'behavior',block:'care',label:'养成状态与强度'},
    {id:'relationship',kind:'settings',scope:'role',section:'character',block:'relationship',label:'关系与相处偏好'}],
  create({registerCare}){let runtime,release;return {
    start(){runtime=require('./care-runtime.cjs').createCareRuntime();release=registerCare(runtime);},
    stop(){runtime?.close();release?.();release=null;},dispose(){runtime=null;}
  };}
};
