const defaults=Object.freeze({version:1,maxInstances:4,autoRestore:false,roster:[]});
function validate(value){
  if(value===undefined)return {...defaults,roster:[]};
  if(!value||value.version!==1||!Number.isInteger(value.maxInstances)||value.maxInstances<1||value.maxInstances>8||typeof value.autoRestore!=='boolean'||!Array.isArray(value.roster)||value.roster.length>1000)throw Error('多角色设置无效，原资料已保留');
  const seen=new Set();const roster=value.roster.map(row=>{
    if(!row||typeof row.characterId!=='string'||!row.characterId||row.characterId.length>160||typeof row.version!=='string'||!row.version||row.version.length>160||seen.has(row.characterId))throw Error('上次阵容记录无效，原资料已保留');
    seen.add(row.characterId);return {characterId:row.characterId,version:row.version};
  });return {version:1,maxInstances:value.maxInstances,autoRestore:value.autoRestore,roster};
}
module.exports={defaults,validate};
