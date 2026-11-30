const {createSubstateCatalog}=require('./substate-catalog-factory.cjs');
let legacy;
const current=()=>legacy||(legacy=createSubstateCatalog({pack:require('./character-pack.cjs').active(),composition:require('./composition.js')}));
module.exports={createSubstateCatalog,initializeLegacy(options){return legacy=createSubstateCatalog(options);}};
for(const key of ['signature','cleanName','list','available','current','named','resolve','validate','preflight','actions','clothingRequest','visualRequest','report'])module.exports[key]=(...args)=>current()[key](...args);
