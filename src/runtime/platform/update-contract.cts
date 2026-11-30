// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Offline engine update format v1. This contract never activates a version.
const crypto=require('node:crypto');
const C=require('./contracts.cjs');
const LIMITS=Object.freeze({archive:2*1024**3,payload:4*1024**3,file:1024**3,files:10000,metadata:4*1024**2,path:240});
const PRODUCT='pet-platform.engine',CHANNEL='dev-offline';
const METADATA=Object.freeze(['manifest.json','files.json','engine-update.json','signature.json']);
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function fault(code,cause){return Object.assign(new Error(code,cause?{cause}:undefined),{code});}
function need(ok,code='update-contract'){if(!ok)throw fault(code);}
function exact(value,keys){need(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(','));}
function hex(value){return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);}
function strictJSON(bytes){
  need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=LIMITS.metadata,'update-metadata-size');
  need(!(bytes[0]===239&&bytes[1]===187&&bytes[2]===191),'update-json');
  let text,value;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);value=JSON.parse(text);}catch{throw fault('update-json');}
  // Native JSON.parse accepts duplicate keys. Walk its already-valid grammar to
  // reject duplicates, including escaped aliases such as "key" and "\u006bey".
  let at=0;const ws=()=>{while(/\s/.test(text[at]||'')&&at<text.length)at++;};
  function string(){const start=at++;while(at<text.length){const char=text[at++];if(char==='\\'){at++;continue;}if(char==='"')return JSON.parse(text.slice(start,at));}throw fault('update-json');}
  function walk(depth){need(depth<=64,'update-json-depth');ws();const char=text[at];
    if(char==='"'){string();return;}
    if(char==='{'||char==='['){const object=char==='{',end=object?'}':']',seen=new Set();at++;ws();if(text[at]===end){at++;return;}
      while(at<text.length){if(object){ws();const key=string();need(!seen.has(key),'update-json-duplicate');seen.add(key);ws();at++;}walk(depth+1);ws();if(text[at++]===end)return;}
    }else{while(at<text.length&&!/[\s,\]}]/.test(text[at]))at++;}
  }
  walk(0);return value;
}
function signedBytes(raw){const chunks=[Buffer.from('PET-PLATFORM-ENGINE-UPDATE-V1\n','ascii')];for(const name of METADATA.slice(0,3)){const b=raw[name];need(Buffer.isBuffer(b),'update-contract');const n=Buffer.alloc(8);n.writeBigUInt64BE(BigInt(b.length));chunks.push(n,b);}return Buffer.concat(chunks);}
function sourceReceipt(source){exact(source,['format','schemaVersion','productId','channel','platform','arch','version','buildId','dataReadVersion','dataWriteVersion']);need(source.format==='pet-platform-update-source'&&source.schemaVersion===1&&source.productId===PRODUCT&&source.channel===CHANNEL&&source.platform==='win32'&&source.arch==='x64'&&C.is('version',source.version)&&hex(source.buildId)&&source.dataReadVersion===1&&source.dataWriteVersion===1,'update-source');return source;}
function validate(raw,source,trust){
  sourceReceipt(source);
  const signature=strictJSON(raw['signature.json']);need(C.is('signature',signature),'update-signature');
  const key=Object.hasOwn(trust,signature.keyId)?trust[signature.keyId]:null;need(key&&key.channel===CHANNEL,'update-trust');
  const decoded=Buffer.from(signature.signature,'base64');need(decoded.length===64&&decoded.toString('base64')===signature.signature,'update-signature');
  let valid=false;try{valid=crypto.verify(null,signedBytes(raw),crypto.createPublicKey({key:Buffer.from(key.spki,'base64'),format:'der',type:'spki'}),decoded);}catch{/* All verifier failures share a safe code. */}need(valid,'update-signature');
  const manifest=strictJSON(raw['manifest.json']),index=strictJSON(raw['files.json']),engine=strictJSON(raw['engine-update.json']);
  need(C.is('manifest',manifest)&&manifest.packageType==='engine-update'&&manifest.packageId===PRODUCT&&manifest.platform==='win32'&&manifest.arch==='x64','update-manifest');
  exact(engine,['formatVersion','productId','channel','platform','arch','targetVersion','targetBuildId','sourceBuildIds','entrypoint','dataReadVersion','dataWriteVersion','requiresMigration','mode','manifestSha256','filesSha256']);
  need(engine.formatVersion===1&&engine.productId===PRODUCT&&engine.channel===CHANNEL&&engine.platform==='win32'&&engine.arch==='x64'&&engine.mode==='full','update-target');
  const filesHash=digest(raw['files.json']);need(hex(engine.targetBuildId)&&engine.targetBuildId===filesHash&&engine.filesSha256===filesHash&&manifest.fileIndex.sha256===filesHash&&engine.manifestSha256===digest(raw['manifest.json']),'update-metadata-hash');
  need(C.is('version',engine.targetVersion)&&engine.targetVersion===manifest.version,'update-target');
  need(Array.isArray(engine.sourceBuildIds)&&engine.sourceBuildIds.length>0&&engine.sourceBuildIds.length<=100&&engine.sourceBuildIds.every(hex)&&new Set(engine.sourceBuildIds).size===engine.sourceBuildIds.length&&engine.sourceBuildIds.includes(source.buildId),'update-source-build');
  need(engine.requiresMigration===false&&engine.dataReadVersion===source.dataReadVersion&&engine.dataWriteVersion===source.dataWriteVersion,'update-data-incompatible');
  need(C.compatibility(manifest,{engineVersion:source.version,platform:'win32',arch:'x64'}).status==='accepted','update-source-version');
  let result;try{result=C.validateIndex(index,{maxBytes:LIMITS.payload});}catch{throw fault('update-index');}need(result.status==='accepted','update-index-path');
  const names=new Map();for(const row of index){need(row.bytes<=LIMITS.file&&row.path.length<=LIMITS.path&&row.path===row.path.normalize('NFC'),'update-index-size');names.set(row.path.toLowerCase(),row);}
  for(const name of names.keys()){const parts=name.split('/');while(parts.length>1){parts.pop();need(!names.has(parts.join('/')),'update-index-conflict');}}
  need(typeof engine.entrypoint==='string'&&engine.entrypoint.startsWith('payload/')&&engine.entrypoint.toLowerCase().endsWith('.exe')&&names.has(engine.entrypoint.toLowerCase())&&names.get(engine.entrypoint.toLowerCase()).path===engine.entrypoint,'update-entrypoint');
  return {manifest,index,engine,bytes:result.bytes,signatureKeyId:signature.keyId};
}
module.exports={LIMITS,PRODUCT,CHANNEL,METADATA,digest,fault,need,exact,strictJSON,signedBytes,sourceReceipt,validate};
