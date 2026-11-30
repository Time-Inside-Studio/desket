// A small, reviewed, offline dialogue mapping. Full evidence stays in the
// authoring archive; no personal memory or model output enters this table.
const riding=Object.freeze({
  id:'example-work.tojiro-over-bunji',upper:'example-work.tojiro',lower:'example-work.bunji',
  source:'ExampleSource/data/Message.csv',group:'Message_16_3_0',
  lines:Object.freeze([
    Object.freeze({characterId:'example-work.bunji',text:'别乱骑。',sourceId:'Message_16_3_0_32',excerpt:true}),
    Object.freeze({characterId:'example-work.tojiro',text:'嘿！被我骑过的人没资格说！',sourceId:'Message_16_3_0_33',excerpt:false})
  ])
});
function contactContent(event,rows,knows){
  if(event!=='above-pressure'||rows.length!==2)return null;
  const [upper,lower]=rows;
  if(upper.characterId!==riding.upper||lower.characterId!==riding.lower||!knows(upper.id,[lower.characterId])||!knows(lower.id,[upper.characterId]))return null;
  return {id:riding.id,label:'原作“骑”对白彩蛋',source:riding.source,turns:riding.lines.map(line=>({id:rows.find(r=>r.characterId===line.characterId).id,text:line.text,source:'world-canon-contact',sourceId:line.sourceId,excerpt:line.excerpt})),notice:'使用原作对白片段；动作保持普通上下接触姿态。'};
}
module.exports={riding,contactContent};
