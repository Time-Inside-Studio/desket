// One service per enabled plugin; one explicit context per borrowed character.
// Importing this file does not initialize a character or resolve an active pack.
function packagePresets(pack, appearance, composition) {
  const presets = require('../resource-presets-factory.cjs').createPresets(pack);
  const { assets, poses } = appearance.composition;
  const { validate } = require('../workshop-model.js');
  const restrictedBodies = new Set(Object.values(poses).flatMap((pose: any) =>
    Object.entries(pose.bodies).filter(([outfit]) => composition.restricted({ outfit }))
      .flatMap(([, body]: [string, any]) => [body.default, body.shoes].filter(Boolean)),
  ));
  const entries = {};
  for (const [id, recipe] of Object.entries(presets.entries)) {
    const [pose, outfit] = id.split(':');
    const layout = poses[pose];
    if (!Object.hasOwn(composition.outfitNames, outfit) || !Object.hasOwn(composition.poseNames, pose) ||
      !layout?.bodies[outfit]) continue;
    try {
      const project = validate(recipe, asset => Object.hasOwn(assets, asset));
      if (project.states.length !== 1 || project.width !== layout.width || project.height !== layout.height) continue;
      const { layers } = project.states[0];
      const slots = layers.filter(layer => layer.slot).map(layer => layer.slot);
      if (new Set(slots).size !== slots.length || layout.back && slots.some(slot => ['eyes', 'mouth', 'blush'].includes(slot)) ||
        layers.reduce((count, layer) => count + layer.frames.length, 0) > 64 || !layers.some(layer => layer.visible)) continue;
      project.restricted ||= composition.restricted({ outfit }) || layers.some(layer => layer.frames.some(asset =>
        restrictedBodies.has(asset) || assets[asset].restricted || presets.assetPrivacy[asset],
      ));
      entries[id] = project;
    } catch {
      // A broken recipe leaves the normal package layers available.
    }
  }
  return { ...presets, entries };
}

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
      const presets=packagePresets(pack,appearance,composition);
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
