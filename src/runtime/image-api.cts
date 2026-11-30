const Probe=require('./ai-diagnostics.cjs');
function prepare(input,saved: { baseUrl?: string } = {},savedKey=''){
  const baseUrl=String(input.baseUrl??saved.baseUrl??'').trim();
  const prepared=Probe.prepare({...input,baseUrl},saved,input.clearKey?'':savedKey);
  const url=new URL(prepared.baseUrl);
  url.pathname=url.pathname.replace(/\/+$/,'').replace(/\/(?:chat\/completions|models|images\/(?:generations|edits))$/,'').replace(/\/+$/,'');
  return {config:{baseUrl:url.href.replace(/\/$/,''),model:prepared.model},key:prepared.key};
}
function candidate(id){return /(?:gpt-image|dall[-_]?e|flux|stable[-_ ]?diffusion|sdxl|imagen|ideogram|recraft|seedream|kolors|wanx|cogview|qwen[-_]?image|image|图像|生图)/i.test(id);}
async function list(prepared,signal){
  try{
    const result=await Probe.listModels({...prepared.config,key:prepared.key,signal});
    return {...result,candidates:result.models.filter(candidate),verified:false};
  }catch(error){
    if([401,403].includes(error.status))throw new Error('模型列表访问被拒绝（'+error.status+'）。可能是密钥权限、列表限制或网关拦截，不代表密钥一定无效。可核对服务文档后手动填写模型 ID。');
    if(error.message.includes('再测试接口'))throw new Error(error.message.replace('，再测试接口','；此处不会提交生图测试'));
    throw error;
  }
}
async function command(companion,name,input){
  if(name==='image:cancel'){companion.cancel('image');return companion.view();}
  if(!['image:save','image:models'].includes(name))throw new Error('未知生图设置操作');
  const oldKey=companion.secrets.get('image'),prepared=prepare(input,companion.store.data.image,oldKey);
  if(name==='image:save'){
    companion.cancel('image');companion.secrets.set('image',prepared.key);
    try{companion.change(d=>d.image=prepared.config);}catch(error){companion.secrets.set('image',oldKey);throw error;}
    return companion.view();
  }
  if(companion.jobs.has('image'))throw new Error('模型检索尚未结束，请先取消或等待');
  return companion.job('image',signal=>list(prepared,signal));
}
module.exports={prepare,candidate,list,command};
