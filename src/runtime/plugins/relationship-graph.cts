module.exports=function(){return {
 id:'business.relationship-graph',name:'人物交集关系网',version:'1.3.1',apiVersion:1,scope:'platform',
 description:'在空间内浏览人物关系与来源，悬停查看双向态度，可编辑本地人物资料与关系并恢复原文。',
 capabilities:['graph.readonly','graph.profiles','ui.contributions'],dependencies:{'base.library':{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'}},
 ui:[{id:'relationship-graph',kind:'navigation',scope:'platform',page:'graph',label:'人物关系网'}],
 create({dependency,registerGraph,registerGraphProfiles,signal}){let service,library,release,releaseProfiles,closed=false;
  const current=()=>{if(closed||signal?.aborted)throw Error('人物关系网插件已停用，请重新打开入口');return service||=require('./relationship-graph-runtime.cjs').createGraphService({library:library.library,content:library.content,signal});};
  const close=()=>{closed=true;return service?.close();};
  return {
  start(){library=dependency('library.service','library');release=registerGraph({open:(...args)=>current().open(...args),read:(...args)=>current().read(...args),close});releaseProfiles=registerGraphProfiles({write:(...args)=>current().write(...args)});},
  async stop(){await close();release?.();releaseProfiles?.();release=null;releaseProfiles=null;},
  async dispose(){await close();service=null;}
 };}
};};
