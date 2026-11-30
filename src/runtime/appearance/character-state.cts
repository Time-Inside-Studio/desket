const {createCharacterState,instruction,signature}=require('./character-state-factory.cjs');
let legacy;
function current(){
  if(!legacy){
    const pack=require('./character-pack.cjs').active();
    legacy=createCharacterState({pack,state:require('./state.cjs'),composition:require('./composition.js'),substates:require('./substate-catalog.cjs'),presets:require('./resource-presets.cjs')});
  }
  return legacy;
}
module.exports={createCharacterState,instruction,signature,decode:(...args)=>current().decode(...args)};
for(const key of ['CharacterSession','SceneSession','approved'])Object.defineProperty(module.exports,key,{enumerable:true,get:()=>current()[key]});
