const {createTouchLibrary}=require('./touch-library-factory.cjs');
let legacy;
const current=()=>legacy||(legacy=createTouchLibrary({pack:require('./character-pack.cjs').active(),canon:require('./canon.cjs'),dialogue:require('./dialogue.cjs'),composition:require('./composition.js'),interaction:require('./interaction.js'),substates:require('./substate-catalog.cjs'),presets:require('./resource-presets.cjs')}));
module.exports={createTouchLibrary};
for(const key of ['TouchLibrary','LibraryGenerator','contextFor','edgeContext','EDGE_ID','dayOf','catalog','validateSettings','defaultSettings','batchPrompt','parseBatch','makePlan','DAILY_LIMIT','PROMPT_REVISION','textId','labels'])Object.defineProperty(module.exports,key,{enumerable:true,get:()=>current()[key]});
