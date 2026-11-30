const data=require('./character-pack.cjs').active().read('relationship');
module.exports=Object.freeze({...data,groups:Object.freeze([...data.groups])});
