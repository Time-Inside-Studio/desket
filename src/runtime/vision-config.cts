const crypto=require('node:crypto');
const {endpoint}=require('./ai.cjs');
function identity(config,key=''){return crypto.createHash('sha256').update(JSON.stringify([config.baseUrl?endpoint(config.baseUrl):'',String(config.model||'').trim(),key])).digest('hex');}
function save(config,previous,input,key,proof){
  const target=identity(config,key),changed=previous.visionTarget!==target;
  const vision=input.vision??(changed?'unknown':previous.vision||'unknown');
  if(!['unknown','supported','unsupported'].includes(vision))throw Error('图片理解能力设置无效');
  const verified=vision==='supported'&&(proof?.id===input.visionProof&&proof?.target===target||!changed&&previous.visionVerified===true&&previous.vision===vision);
  return {...config,vision,visionVerified:!!verified,visionTarget:target};
}
module.exports={identity,save};
