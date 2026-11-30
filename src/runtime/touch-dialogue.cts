const {createTouchDialogue}=require('./touch-dialogue-factory.cjs');
let legacy;
const current=()=>legacy||(legacy=createTouchDialogue({pack:require('./character-pack.cjs').active(),interaction:require('./interaction.js')}));
module.exports={createTouchDialogue};
for(const key of ['labels','canonicalTouch','buildPrompt','normalizeResponse'])Object.defineProperty(module.exports,key,{enumerable:true,get:()=>current()[key]});
