// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Pack data is copied before exposing any mutable tables or returning lines.
function createDaily({behavior,canon}){
  if(!behavior?.actions||!Array.isArray(behavior.home)||typeof canon?.annotateLocal!=='function')throw new TypeError('日常行为上下文缺少资料或注解服务');
  behavior=structuredClone(behavior);
  const annotate=(line,context)=>canon.annotateLocal(structuredClone(line),context);
const evidence=behavior.daily?.evidence||{},actions=behavior.daily?.actions||Object.fromEntries(Object.entries(behavior.actions).map(([key,lines])=>[key,lines.map(line=>typeof line==='string'?[line,'neutral']:[line.text,line.emotion||'neutral'])])),cooldowns={bath:600000,...behavior.daily?.cooldowns},bathSteps=behavior.daily?.bathSteps?.length?behavior.daily.bathSteps:['准备洗澡。','正在搓洗。','冲洗干净。','洗澡结束。'];
actions.bath||=[['洗澡结束，先擦干身体。','neutral']];
function bathLine(s,step){return annotate({text:bathSteps[step]||bathSteps[0],emotion:'neutral',kind:'adaptation',sourceIds:evidence.bath},{settings:s.settings,story:s.story,scene:'bath'});}
function reaction(s,key){const lines=actions[key]||actions.bath;const i=(s.dialogueCursor?.['daily:'+key]||0)%lines.length;s.dialogueCursor??={};s.dialogueCursor['daily:'+key]=(i+1)%lines.length;return annotate({text:lines[i][0],emotion:lines[i][1],kind:'adaptation',sourceIds:evidence[key]||evidence.bath},{settings:s.settings,story:s.story});}
const pairs=behavior.home;
function chooseHome(s,previous='',random=Math.random,now=Date.now()){
  const h=new Date(now).getHours();let tag=s.careEnabled!==false&&s.cleanliness<45?'dirty':s.careEnabled!==false&&s.hunger<45?'hungry':s.careEnabled!==false&&s.energy<40?'tired':s.sceneLocation==='festival'?'festival':['sitting','back-sitting'].includes(s.settings.pose)?'sitting':h>=22||h<5?'night':h<10?'morning':s.activity?.kind==='work'&&s.activity.until>now?(s.settings.helmet?'work':'break'):'home';
  let candidates=pairs.filter(p=>p.tag===tag&&p.id!==previous);if(!candidates.length)candidates=pairs.filter(p=>p.tag==='general'&&p.id!==previous);if(!candidates.length)candidates=pairs.filter(p=>p.id!==previous);if(!candidates.length)candidates=pairs;const result=candidates[Math.min(candidates.length-1,Math.floor(random()*candidates.length))];return annotate({...result,kind:'adaptation'},{settings:s.settings,story:s.story});
}
return {actions,evidence,cooldowns,reaction,pairs,chooseHome,bathSteps,bathLine};
}
module.exports={createDaily};
