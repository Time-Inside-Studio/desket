// Only visible text is eligible as output. Reasoning fields are never read.
function inspect(data){
  const choice=data?.choices?.[0],message=choice?.message,content=message?.content;
  const parts=Array.isArray(content)&&content.every(p=>p&&['text','output_text'].includes(p.type)&&typeof p.text==='string');
  const raw=typeof content==='string'?content:parts?content.map(p=>p.text).join(''):'';
  const result={shape:typeof content==='string'?'string':parts?'text-parts':'missing',chars:raw.length,finish:['stop','length','content_filter'].includes(choice?.finish_reason)?choice.finish_reason:'other',text:'',error:null};
  if(choice?.finish_reason==='content_filter'||message?.refusal){result.error='refused';return result;}
  const clean=raw.replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi,'').trim();
  if(/<\/?think\b/i.test(clean)){result.error=result.finish==='length'?'truncated':'unfinished-wrapper';return result;}
  if(!clean){result.error=result.finish==='length'?'truncated':raw.trim()?'reasoning-only':result.shape==='missing'?'missing':'empty';return result;}
  result.text=clean;return result;
}
function diagnostic(result){const {text: _text,...meta}=result;return meta;}
function text(data,label='模型'){
  const result=inspect(data);
  if(result.error)throw Object.assign(new Error(result.error==='truncated'?label+'达到输出上限，未返回可用正文；本次未自动重试。':label+'未返回文字正文（空白、思考内容或不兼容格式）；本次未自动重试。'),{code:result.error});
  return result.text;
}
module.exports={inspect,diagnostic,text};
