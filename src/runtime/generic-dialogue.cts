function create(pack,Canon,{interaction}:{interaction?:{partForPose(part:string,pose:string):string;availableParts(pose:string):string[]}}={}){
  const behavior=structuredClone(pack.read('behavior')),persona=structuredClone(pack.read('persona')),rules=structuredClone(pack.read('canonRules'));
  const I=interaction===undefined?require('./interaction.js'):interaction;
  if(typeof Canon?.annotateLocal!=='function'||typeof I?.partForPose!=='function'||typeof I?.availableParts!=='function')throw new TypeError('对白上下文缺少注解或触摸服务');
  function choose(state,key,lines){
    const values=Array.isArray(lines)&&lines.length?lines:[{text:persona.fallbackText||'我在这里。',emotion:'neutral'}];
    state.dialogueCursor||={};const at=(state.dialogueCursor[key]||0)%values.length;state.dialogueCursor[key]=at+1;
    const raw=values[at],line=structuredClone(typeof raw==='string'?{text:raw}:raw);return Canon.annotateLocal({...line,emotion:line.emotion||'neutral'});
  }
  const sceneFor=state=>state.sceneLocation||rules.outfitScene[state.settings.outfit]||'home';
  const action=(state,key)=>choose(state,'action:'+key,behavior.actions[key]||behavior.actions.hello);
  function partBank(state,part,pose=state.settings.pose){part=I.partForPose(part,pose);if(!I.availableParts(pose).includes(part))throw Error('当前角色没有这个触摸部位。');return {lines:behavior.touch[part]||behavior.touch.default,key:'touch:'+part,evidence:'home',scene:sceneFor(state),part,outfit:state.settings.outfit,helmet:false,pose};}
  const part=(state,p,pose)=>{const {lines,key,...context}=partBank(state,p,pose);return {...choose(state,key,lines),...context};};
  const context=(state,key,base={})=>({...base,...choose(state,'context:'+key,behavior.contexts[key]||behavior.actions.hello)});
  return {part,partBank:(...args:Parameters<typeof partBank>)=>structuredClone(partBank(...args)),action,context,sceneFor};
}
module.exports={create};
