// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {randomUUID}=require('node:crypto');
const {RelationshipGraph}=require('../platform/relationship-graph.cjs');
function createGraphService({library,content,signal,repository=new RelationshipGraph({library,content})}){
 let closed=false,generation=0,session=null,current=null,target=null,selection=0,selectionPending=false,options={canon:true,spoilers:false};
 const alive=()=>{if(closed||signal?.aborted)throw Error('人物关系网插件已停用，请重新打开入口');};
 async function read(command,input={}){
  alive();const epoch=generation;
  if(!input||!session||input.session!==session)throw Error('图谱会话已改变，请重新载入');
  if(command==='initialize'){
   const groups=await repository.groups();
   alive();if(epoch!==generation)throw Error('图谱会话已改变');
   return {ok:true,groups};
  }
  let result;
  if(command==='group'){
   if(typeof input.groupId!=='string'||input.groupId.length>160)throw Error('分类标识无效');
   const nextOptions={canon:true,spoilers:input.spoilers===true,...(target?.groupId===input.groupId&&target.selection?{selection:target.selection}:{})},request=++selection;selectionPending=true;
   try{const loaded=await repository.snapshot(input.groupId,nextOptions);alive();if(epoch!==generation||request!==selection)throw Error('图谱会话或分类选择已改变');options=nextOptions;current=loaded;result=loaded.graph;}finally{if(epoch===generation&&request===selection)selectionPending=false;}
  }else if(command==='view'){
   if(!current||input.groupId!==current.graph.groupId)throw Error('视图分类已改变');result=repository.view?.(input.groupId)||null;
  }else if(command==='canon-page'){
   if(selectionPending||!options.spoilers||!current?.graph.canon?.spoilers||input.groupId!=='example-work'||input.groupId!==current.graph.groupId||input.revision!==current.graph.revision||!current.graph.nodes.some(n=>n.entityId===input.entityId))throw Error('请先开启当前分类的剧透资料');result=require('../platform/series-canon.cjs').page(input.entityId,input.offset);
  }else if(command==='evidence'){
   if(selectionPending||!current||input.revision!==current.graph.revision||input.groupId!==current.graph.groupId||typeof input.id!=='string'||input.id.length>600)throw Error('来源上下文已改变，请重新选择人物');
   const original=current,request=selection,fresh=await repository.snapshot(input.groupId,options);
   const check=()=>{alive();if(epoch!==generation||request!==selection||selectionPending||current!==original||fresh.graph.revision!==original.graph.revision)throw Error('分类资料已改变，请重新载入');};
   check();result=await fresh.evidence(input.id);check();
  }else throw Error('不支持的图谱操作');
  alive();if(epoch!==generation)throw Error('图谱会话已改变');return result;
 }
 function commit(input){
  if(selectionPending)throw Error('分类选择已改变，草稿已保留，请重新载入');
  if(input?.action==='view-save'||input?.action==='view-reset'){
   if(input.session!==session||!current||input.groupId!==current.graph.groupId)throw Error('视图保存上下文已改变');
   return repository.saveView(input.groupId,input.action==='view-reset'?null:input.value);
  }
  if(!current||input?.session!==session||input.groupId!==current.graph.groupId||input.revision!==current.graph.revision)throw Error('编辑上下文已改变，草稿已保留，请重新载入');
  if(typeof repository.save!=='function')throw Error('此资料库不支持编辑');
  return repository.save(input,options);
 }
 function write(input){alive();return commit(input);}
 function open(destination){
  alive();
  session=randomUUID();target=destination;current=null;selectionPending=false;generation++;
  return {ok:true,session,target};
 }

 function close(){
  closed=true;generation++;session=null;current=null;selectionPending=false;
 }
 return {open,read,write,close};
}
module.exports={createGraphService};
