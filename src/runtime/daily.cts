// Compatibility context is created only when an old data or method is used.
const {createDaily}=require('./daily-factory.cjs');
let legacy;
const current=()=>legacy||(legacy=createDaily({behavior:require('./character-pack.cjs').active().read('behavior'),canon:require('./canon.cjs')}));
module.exports={createDaily};
for(const key of ['actions','evidence','cooldowns','reaction','pairs','chooseHome','bathSteps','bathLine'])Object.defineProperty(module.exports,key,{enumerable:true,get:()=>current()[key]});
