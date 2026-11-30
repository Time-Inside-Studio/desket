// One service per enabled plugin; one explicit context per borrowed character.
// Importing this file does not initialize a character or resolve an active pack.
function createPresentationRuntime(){
  const contexts=new Set();let closed=false;
  function create({pack}){
    if(closed)throw Error('角色表现服务已停止');
    if(!pack?.manifest?.characterId||typeof pack.read!=='function'||typeof pack.catalog!=='function')throw TypeError('角色表现缺少显式角色包');
    const resources=[];let disposed=false,attached=null;
    const assertOpen=()=>{if(disposed)throw Error('角色表现上下文已释放');};
    const own=value=>{resources.push({value,done:false});return value;};
    function dispose(){
      if(disposed)return;
      for(const item of [...resources].reverse())if(!item.done){item.value.dispose();item.done=true;}
      effects?.clear();disposed=true;contexts.delete(context);
    }
    let effects,context;
    try{
      const rules=pack.read('appearanceRules'),appearance=pack.read('appearance');
      const expression=require('../expression.js');
      function createComposition(){assertOpen();return own(require('../composition.js').createComposition({expression,rules}));}
      const composition=createComposition();
      const substates=require('../substate-catalog-factory.cjs').createSubstateCatalog({pack,composition});
      const presets=require('../resource-presets-factory.cjs').createPresets(pack);
      effects=new expression.Effects();
      function attach(state){
        assertOpen();if(attached){if(attached.state!==state)throw Error('角色表现已绑定其他状态');return attached.services;}
        const characterState=require('../character-state-factory.cjs').createCharacterState({pack,state,composition,substates,presets});
        const feedback=require('../appearance-dialogue.cjs').createAppearanceDialogue({composition,substates});
        const menus=require('../appearance-menu.cjs').createAppearanceMenu({appearance,composition,rules,
          canExecute:characterState.capabilities?(settings,edits,patch)=>{
            const probe=new characterState.CharacterSession(settings,'home',settings.pose,'desktop');
            return !!probe.prepareManual('menu-probe',patch,edits);
          }:null});
        const services=Object.freeze({characterState,feedback,...menus});attached={state,services};return services;
      }
      context=Object.freeze({characterId:pack.manifest.characterId,appearance,composition,substates,presets,effects,attach,createComposition,dispose});
      contexts.add(context);return context;
    }catch(error){dispose();throw error;}
  }
  return Object.freeze({create,view:()=>({contexts:contexts.size,closed}),close(){
    if(contexts.size)throw Error('角色表现仍被角色使用，请先保存并停止角色');
    closed=true;
  }});
}
module.exports={createPresentationRuntime};
