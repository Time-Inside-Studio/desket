'use strict';

function fault(code:string,cause?:unknown){return Object.assign(new Error(code,cause?{cause}:undefined),{code});}
function need(ok:unknown,code='update-contract'){if(!ok)throw fault(code);}

module.exports={fault,need};
