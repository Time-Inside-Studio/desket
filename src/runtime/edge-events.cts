const {createEdgeEvents}=require('./edge-events-factory.cjs');
const {labels,isEdge,targets}=createEdgeEvents({behavior:{}});
let legacy;
module.exports={createEdgeEvents,labels,isEdge,targets};
Object.defineProperty(module.exports,'local',{enumerable:true,get(){
  if(!legacy)legacy=createEdgeEvents({behavior:require('./character-pack.cjs').active().read('behavior')});
  return legacy.local;
}});
