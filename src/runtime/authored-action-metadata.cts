'use strict';
const actions=new Set(['idle','walk','sit','sleep','drag']);
const expressions=new Set(['neutral','amused','puzzled','surprised']);
function validate(metadata,appearance){
 if(metadata?.format!=='pet-art-runtime-metadata'||!Array.isArray(metadata.states)||!metadata.states.some(s=>s&&Object.hasOwn(s,'frames')))return false;
 const fail=()=>{throw Error('Invalid authored character action metadata');};
 if(metadata.version!==1||!metadata.states.length||metadata.states.length>9990)fail();
 const assets=appearance?.composition?.assets,poses=appearance?.composition?.poses,ids=new Set(),bindings=new Set();let total=0;
 if(!assets||!poses)fail();
 for(const s of metadata.states){
  if(!s||typeof s.id!=='string'||!/^[a-f0-9-]{36}$/.test(s.id)||ids.has(s.id)||typeof s.pose!=='string'||typeof s.outfit!=='string'||!expressions.has(s.expression)||!actions.has(s.action||'idle')||typeof s.loop!=='boolean'||!Number.isInteger(s.fps)||s.fps<1||s.fps>24||!Array.isArray(s.frames)||s.frames.length<1||s.frames.length>64)fail();
  ids.add(s.id);const binding=JSON.stringify([s.pose,s.outfit,s.expression,s.action||'idle']);if(bindings.has(binding))fail();bindings.add(binding);
  if(!Object.hasOwn(poses,s.pose)||!Object.hasOwn(poses[s.pose].bodies||{},s.outfit))fail();
  const seen=new Set();for(const id of s.frames){if(typeof id!=='string'||seen.has(id)||!Object.hasOwn(assets,id))fail();seen.add(id);const asset=assets[id];if(!asset||asset.category!=='body'||asset.pose!==s.pose||asset.outfit!==s.outfit||typeof asset.file!=='string'||!asset.file.endsWith('.png'))fail();}
  total+=s.frames.length;if(total>9990)fail();
 }
 return true;
}
module.exports={validate};
