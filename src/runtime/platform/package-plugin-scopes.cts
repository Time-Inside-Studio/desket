// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Scope handles are capabilities minted only from the trusted host's current
// catalogue and a separate, explicit storage-target grant. This module does not
// read plugin data and does not itself confer storage.read or storage.write.
const {randomUUID}=require('node:crypto');
const C=require('./package-contract.cjs');
const UUID='[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const targetPattern=new RegExp('^(?:platform|character:[a-zA-Z0-9_.-]{1,140}|profile:'+UUID+'|world:'+UUID+')$');
function catalogue(read){
 const rows=read();C.need(Array.isArray(rows)&&rows.length<=256,'pkg-storage-scope-catalogue');const seen=new Set();
 for(const row of rows){C.need(row&&typeof row.target==='string'&&targetPattern.test(row.target)&&typeof row.label==='string'&&row.label.length>0&&row.label.length<=200&&typeof row.generation==='string'&&row.generation.length>0&&row.generation.length<=200&&!seen.has(row.target),'pkg-storage-scope-catalogue');seen.add(row.target);}
 return rows;
}
class ScopeHandles{
 constructor(read){this.read=read;this.tokens=new Map();this.closed=false;}
 list(grant){
  C.need(!this.closed&&Array.isArray(grant),'pkg-storage-scope-denied');
  const rows=catalogue(this.read).filter(row=>grant.includes(row.target));
  // Listing invalidates previous capabilities, bounding memory and limiting the
  // lifetime of stale handles. Callers must not invoke list on every read.
  this.tokens.clear();
  return rows.map(row=>{const handle=randomUUID();this.tokens.set(handle,{target:row.target,generation:row.generation});return {handle,kind:row.target.split(':')[0],label:row.label};});
 }
 resolve(handle,grant){
  C.need(!this.closed&&typeof handle==='string'&&Array.isArray(grant),'pkg-storage-scope-denied');
  const record=this.tokens.get(handle);C.need(record,'pkg-storage-scope-denied');
  try{C.need(grant.includes(record.target),'pkg-storage-scope-denied');const row=catalogue(this.read).find(item=>item.target===record.target);
   C.need(row&&row.generation===record.generation,'pkg-storage-scope-denied');return record.target;
  }catch(error){this.tokens.delete(handle);throw error;}
 }
 close(){this.closed=true;this.tokens.clear();}
}
module.exports={ScopeHandles,targetPattern};
