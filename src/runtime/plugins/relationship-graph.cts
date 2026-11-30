module.exports=function(){return {
 id:'business.relationship-graph',name:'人物交集关系网',version:'1.3.1',apiVersion:1,scope:'platform',
 description:'在空间内浏览人物关系与来源，悬停查看双向态度，可编辑本地人物资料与关系并恢复原文。',
 capabilities:['graph.readonly','graph.profiles','ui.contributions'],dependencies:{'base.library':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'}},
 ui:[{id:'relationship-graph',kind:'navigation',scope:'platform',page:'graph',label:'人物关系网'}],
 create({dependency,registerGraph,registerGraphProfiles,signal}){let service,release,releaseProfiles;return {
  start(){const library=dependency('library.service','library');service=require('./relationship-graph-runtime.cjs').createGraphService({library:library.library,content:library.content,signal});release=registerGraph({open:service.open,read:service.read,close:service.close});releaseProfiles=registerGraphProfiles({write:service.write});},
  async stop(){await service?.close();release?.();releaseProfiles?.();release=null;releaseProfiles=null;},
  async dispose(){await service?.close();service=null;}
 };}
};};
