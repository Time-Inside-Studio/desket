const fs=require('node:fs');

// Rewrite each regular backup in place; never create a new copy of deleted text.
function scrubJSON(file,fields){
  let value;
  try{value=JSON.parse(fs.readFileSync(file,'utf8'));}catch(error){if(error.code==='ENOENT')return;throw error;}
  for(const field of fields)value[field]=[];
  const temp=file+'.cleaning';
  // Keep read/modify/replace synchronous to avoid overwriting concurrent settings saves.
  try{fs.writeFileSync(temp,JSON.stringify(value,null,2),'utf8');fs.renameSync(temp,file);}
  finally{fs.rmSync(temp,{force:true});}
}
async function scrubBackups(stateFile,companionFile){
  for(const file of [stateFile,stateFile+'.bak'])await scrubJSON(file,['history']);
  for(const file of [companionFile,companionFile+'.bak'])await scrubJSON(file,['pending']);
}
module.exports={scrubJSON,scrubBackups};
