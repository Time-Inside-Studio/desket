function day(time){return new Date(time+8*3600000).toISOString().slice(0,10);}
function record(items,row){
  if(!['dialogue','presentation','memory','touch-library','probe'].includes(row.role)||row.countedUsage)return;
  row.countedUsage=true;
  if(Array.isArray(row.diagnostic?.routing?.attempts)&&row.diagnostic.routing.attempts.length){for(const attempt of row.diagnostic.routing.attempts)record(items,{time:row.time,role:row.role,model:attempt.model,service:attempt.service,status:attempt.status,diagnostic:{usage:attempt.usage}});return;}
  const date=day(row.time),model=String(row.model||'unknown').slice(0,500),service=String(row.service||'').slice(0,500);
  let item=items.find(x=>x.day===date&&x.role===row.role&&x.model===model&&x.service===service);
  if(!item){item={day:date,role:row.role,model,service,calls:0,failed:0,cancelled:0,input:0,output:0,unknown:0};items.push(item);}
  item.calls++;if(row.status==='cancelled')item.cancelled++;else if(row.status!=='success')item.failed++;
  const usage=row.diagnostic?.usage,input=usage?.prompt_tokens??usage?.input_tokens,output=usage?.completion_tokens??usage?.output_tokens;
  const knownInput=Number.isSafeInteger(input)&&input>=0,knownOutput=Number.isSafeInteger(output)&&output>=0;
  if(knownInput)item.input+=input;if(knownOutput)item.output+=output;if(!knownInput||!knownOutput)item.unknown++;
  const cutoff=day(Date.now()-30*86400000);items.splice(0,items.length,...items.filter(x=>x.day>=cutoff).slice(-3000));
}
function price(value){
  if(!value||typeof value.model!=='string'||!value.model.trim()||value.model.length>500||!Number.isFinite(value.input)||value.input<0||!Number.isFinite(value.output)||value.output<0||typeof value.currency!=='string'||!value.currency.trim()||value.currency.length>12)throw Error('请输入模型名、非负的每百万 token 单价和币种');
  return {model:value.model.trim(),input:value.input,output:value.output,currency:value.currency.trim()};
}
function valid(item){return item&&/^\d{4}-\d{2}-\d{2}$/.test(item.day)&&['dialogue','presentation','memory','touch-library','probe'].includes(item.role)&&typeof item.model==='string'&&item.model.length<=500&&typeof item.service==='string'&&item.service.length<=500&&['calls','failed','cancelled','input','output','unknown'].every(k=>Number.isSafeInteger(item[k])&&item[k]>=0);}
module.exports={day,record,price,valid};
