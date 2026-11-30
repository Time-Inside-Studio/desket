const {createCanon}=require('./canon-factory.cjs');
let legacy;
const current=()=>legacy||(legacy=createCanon({pack:require('./character-pack.cjs').active()}));
module.exports={createCanon};
for(const key of ['VERSION','profile','corpus','rows','byId','tokens','normalizeStory','companionStory','normalizeContext','allowed','retrieve','evidence','profileSummary','buildContext','validateResponse','annotateLocal','fallbackText','fallback','Facts','fingerprint','sceneTerms'])Object.defineProperty(module.exports,key,{enumerable:true,get:()=>current()[key]});
