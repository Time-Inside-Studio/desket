const {createAI,endpoint,outputLimit,outputBudget}=require('./ai-factory.cjs');
let legacy;
const current=()=>legacy||(legacy=createAI({pack:require('./character-pack.cjs').active(),canon:require('./canon.cjs'),touchDialogue:require('./touch-dialogue.cjs'),mood:require('./mood-plan.cjs')}));
module.exports={createAI,endpoint,outputLimit,outputBudget};
for(const key of ['reply','replyTurn','validateCanonResponse'])module.exports[key]=(...args)=>current()[key](...args);
