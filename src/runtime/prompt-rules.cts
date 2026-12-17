const Prompts=require('./model-prompts.js');
const Mood=require('./mood-plan.cjs');
const Models=require('./model-routes.cjs');
type PreviewOptions = { config?: {provider?:string}; labels?:unknown; appearance?:boolean };
function describeWith(Mood,routes,role:string,{config={},labels,appearance=true}:PreviewOptions={}){
  const heading='以下为当前固定输出与校验规则；当轮事实、场景及可用状态候选随实际请求补充。\n';
  if(role==='memory')return heading+Prompts.boundary+'\n'+Prompts.memoryRules;
  if(role==='dialogue')return heading+Prompts.boundary+'\n'+Prompts.dialogueRules+'\n'+Mood.structuredInstruction+'\n可选ID及约束：'+JSON.stringify(Mood.table())+'\n'+require('./chat-input-core.js').instruction+'\n表现同步：仅围绕本地已批准的events回应，changed=false不能声称完成变化；appearanceSegments按events顺序绑定完成行动后的片段，不编造阶段。';
  if(role!=='presentation')throw new Error('提示词职责无效');
  const body=routes.moodBody({...config,prompt:''},appearance?{appearanceContext:{candidates:{},wearCandidates:{},substateCandidates:[]}}:{},labels);
  const rules=config.provider==='jev'?body.state.rules:body.messages[0].content;
  return heading+rules.slice(rules.indexOf(Prompts.boundary))+(config.provider==='jev'?'\n表情规则表：'+JSON.stringify(body.state.expressionRules)+'\nChoice问题与合法选择：'+JSON.stringify(body.questions):'');
}
function createPromptRules({mood,characterState}){
  if(!mood||typeof mood.structuredInstruction!=='string'||!characterState)throw new TypeError('规则预览缺少显式角色服务');
  const routes=Models.createMoodRoutes({mood,characterState});
  return Object.freeze({describe:(role:string,options?:PreviewOptions)=>describeWith(mood,routes,role,options)});
}
function describe(role:string,options?:PreviewOptions){return describeWith(Mood,Models,role,options);}
module.exports={createPromptRules,describe};
