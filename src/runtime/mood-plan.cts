const {createMood}=require('./mood-plan-factory.cjs');
let legacy;
const current=()=>legacy||(legacy=createMood({pack:require('./character-pack.cjs').active(),canon:require('./canon.cjs')}));
module.exports={createMood};
for(const key of ['guardRules', 'dependencyChecks', 'precedence', 'structuredInstruction', 'checkPresentation', 'span', 'rules', 'intents', 'interests', 'engagements', 'style', 'planningPolicy', 'policy', 'table', 'validate', 'fallback', 'eventHint', 'touchHint', 'turnEvent', 'reconcile', 'complete', 'localPresentation', 'context', 'instruction', 'presentation'])Object.defineProperty(module.exports,key,{enumerable:true,get:()=>current()[key]});
