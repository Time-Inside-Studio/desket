const crypto=require('node:crypto');
const {createModel}=require('./core-collection-worldbook-model.cjs');
module.exports=createModel({
  hash:value=>crypto.createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex'),
  byteLength:value=>Buffer.byteLength(value),
  randomUUID:()=>crypto.randomUUID(),
});
