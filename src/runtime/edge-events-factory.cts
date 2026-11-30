function createEdgeEvents({behavior}: { behavior?: { edge?: Record<string, string> } } = {}){
  if(!behavior||typeof behavior!=='object'||Array.isArray(behavior))throw new TypeError('边缘回应缺少显式行为资料');
  if(behavior.edge&&(typeof behavior.edge!=='object'||Array.isArray(behavior.edge)))throw new TypeError('边缘回应台词映射无效');
  const labels={
    'edge-sit':'底部下压坐下',
    'edge-lift':'向上提起起身',
    'edge-bottom':'坐下后继续下压',
    'edge-top':'顶边受挤',
    'edge-left':'左边受挤',
    'edge-right':'右边受挤'
  };
  const local=behavior.edge?structuredClone(behavior.edge):Object.fromEntries(Object.keys(labels).map(key=>[key,'到屏幕边缘了。']));
  const isEdge=id=>Object.hasOwn(labels,id);
  const targets=pose=>Object.keys(labels).filter(id=>pose.endsWith('sitting')?id!=='edge-lift':!['edge-sit','edge-bottom'].includes(id));
  return {labels,local,isEdge,targets};
}
module.exports={createEdgeEvents};
