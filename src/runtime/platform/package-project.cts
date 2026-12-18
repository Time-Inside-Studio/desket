// Shared GUI/CLI author project. Key material is never part of this document.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),Author=require('./package-author.cjs');
function project(file){
 file=path.resolve(file);const value=C.parse(P.read(file));
 C.need(value.format==='pet-package-manager-project'&&value.version===1&&typeof value.source==='string'&&value.source.length>0&&value.manifest&&Object.keys(value).every(k=>['format','version','source','manifest'].includes(k)),'pkg-project');
 const source=path.resolve(path.dirname(file),value.source);P.safe(source,{directory:true});return {file,source,manifest:value.manifest};
}
function signing(file,keyId,source){
 if(!file)return undefined;
 file=path.resolve(file);C.need(!P.contained(source,file)&&source!==file,'pkg-signing-inside-payload');
 C.need(typeof keyId==='string','pkg-signing');const bytes=P.read(file,4096);
 const key=crypto.createPrivateKey(bytes[0]===0x30?{key:bytes,format:'der',type:'pkcs8'}:bytes);C.need(key.asymmetricKeyType==='ed25519','pkg-signing');
 return {keyId,privateKey:key.export({format:'pem',type:'pkcs8'})};
}
async function check(value){const result=await Author.plan(value);return {manifest:result.manifest,index:result.index,files:result.files,bytes:result.bytes};}
type PackOptions = {
  output?: string;
  preset?: string;
  keyFile?: string;
  keyId?: string;
  validateContent?: (source: string, manifest: object, index: object) => void;
};
async function pack(value,{output,keyFile,keyId,validateContent,preset}:PackOptions={}){
 const character=value.manifest.packageType==='character';
 preset ??= character?'balanced':'original';
 C.need(preset==='original'||character&&['lossless','balanced'].includes(preset),'pkg-cli-arguments',{option:'preset'});
 const options={...value,output,validateContent,signing:signing(keyFile,keyId,value.source)};
 if(preset==='original')return Author.pack(options);
 Author.checkOutput(value.source,output);
 const planned=await Author.plan(value);
 validateContent?.(value.source,planned.manifest,planned.index);
 return require('./package-artwork.cjs').publish(options,planned.index,preset);
}
function publicKey(file){
 const key=C.parse(P.read(file,16384));C.need(key&&typeof key.publicKey==='string'&&!key.publicKey.includes('PRIVATE KEY'),'pkg-public-key');
 const parsed=crypto.createPublicKey(key.publicKey);C.need(parsed.asymmetricKeyType==='ed25519','pkg-public-key');
 return {keyId:key.keyId,publisherId:key.publisherId,publicKey:parsed.export({format:'pem',type:'spki'}),fingerprint:C.digest(parsed.export({format:'der',type:'spki'}))};
}
module.exports={project,check,pack,signing,publicKey};
