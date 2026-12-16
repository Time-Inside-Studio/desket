// @ts-nocheck — Existing JavaScript contracts need explicit types.
const E=require('./expression.js');
const Mood=require('./mood-plan.cjs');
const Text=require('./reply-text.cjs');

function decode(content,{onFullText=()=>{},mood=Mood}={}){
  const packet=require('./dialogue-packet.cjs').decodePacket(content,{mood});if(packet){onFullText(packet.text);const end=[...E.boundaries(packet.text)].filter(n=>n<=Text.MAX_TEXT).at(-1);const text=packet.text.slice(0,end);return {...packet,text,diagnostic:{...packet.diagnostic,...Text.diagnostic(packet.text,text)}};}
  const clean=content.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');
  if(!/^[{\[]/.test(clean)){
    if(/```|"segments"\s*:/.test(clean))throw new Error('台词结构不完整，已使用本地回应。');
    onFullText(clean);
    const end=[...E.boundaries(clean)].filter(n=>n<=Text.MAX_TEXT).at(-1);
    return {text:clean.slice(0,end),presentation:null,diagnostic:{reason:'legacy-text',...Text.diagnostic(clean,clean.slice(0,end))}};
  }
  let value;try{value=JSON.parse(clean);}catch{throw new Error('台词结构不完整，已使用本地回应；本次未自动重试。');}
  require('./validation.cjs').assert('dialogue',value,'台词片段结构无效，已使用本地回应。');
  if(value.segments.some(s=>!s.text.trim()))throw new Error('台词片段结构无效，已使用本地回应。');
  const full=value.segments.map(s=>s.text).join('');onFullText(full);
  const end=[...E.boundaries(full)].filter(n=>n<=Text.MAX_TEXT).at(-1);
  const text=full.slice(0,end);if(!text.trim())throw new Error('台词片段没有正文。');
  let cursor=0,valid=true;const selectable=new Set(mood.table().map(row=>row.id));
  const presentation=value.segments.flatMap(s=>{
    const start=cursor;cursor+=s.text.length;
    if(start>=end)return [];
    if(!selectable.has(s.emotion)||!E.boundaries(full).has(cursor))valid=false;
    return [mood.span(start,Math.min(cursor,end),s.emotion)];
  });
  let appearanceOffset=null;
  if(Number.isInteger(value.appearanceSegment)&&value.appearanceSegment>=0&&value.appearanceSegment<value.segments.length){
    const offset=value.segments.slice(0,value.appearanceSegment).reduce((n,s)=>n+s.text.length,0);
    if(offset<end&&E.boundaries(full).has(offset))appearanceOffset=offset;
  }
  const appearanceOffsets=Array.isArray(value.appearanceSegments)&&value.appearanceSegments.length<=16?value.appearanceSegments.map(i=>{
    if(!Number.isInteger(i)||i<0||i>=value.segments.length)return null;
    const offset=value.segments.slice(0,i).reduce((n,s)=>n+s.text.length,0);return offset<end&&E.boundaries(full).has(offset)?offset:null;
  }):null;
  return {text,presentation:valid?presentation:null,appearanceOffset,appearanceOffsets,
    ...(typeof value.sceneMark==='string'?{sceneMark:value.sceneMark}:{}),
    diagnostic:{reason:valid?'structured':'invalid-expression',...Text.diagnostic(full,text)}};
}
module.exports={decode};
