const {createDialogue}=require('./dialogue-factory.cjs');
let legacy;
function current(){return legacy||(legacy=createDialogue({pack:require('./character-pack.cjs').active(),canon:require('./canon.cjs'),composition:require('./composition.js'),interaction:require('./interaction.js')}));}
module.exports={createDialogue};
for(const key of ['part','partBank','action','context','sceneFor'])module.exports[key]=(...args)=>current()[key](...args);
