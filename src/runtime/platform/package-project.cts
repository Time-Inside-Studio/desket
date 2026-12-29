// Shared GUI/CLI author project. Key material is never part of this document.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),Author=require('./package-author.cjs');
function project(file){
 file=path.resolve(file);const value=C.parse(P.read(file));
 C.need(value.format==='pet-package-manager-project'&&value.version===1&&typeof value.source==='string'&&value.source.length>0&&value.manifest&&Object.keys(value).every(k=>['format','version','source','manifest'].includes(k)),'pkg-project');
 const source=path.resolve(path.dirname(file),value.source);P.safe(source,{directory:true});return {file,source,manifest:value.manifest};
}
function signing(file, keyId, source, unlockFile?: string) {
  if (!file) return undefined;
  C.need(typeof keyId === 'string', 'pkg-signing');
  const keyPath = path.resolve(file);
  const unlockPath = unlockFile && path.resolve(unlockFile);
  for (const target of [keyPath, unlockPath]) {
    if (target) C.need(!P.contained(source, target) && source !== target, 'pkg-signing-inside-payload');
  }
  const bytes = P.read(keyPath, 4096);
  let passphrase: Buffer | undefined;
  try {
    if (unlockPath) {
      passphrase = P.read(unlockPath, 512);
      C.need(passphrase.length > 0, 'pkg-signing');
    }
    const format = bytes[0] === 0x30 ? 'der' : 'pem';
    const privateKey = crypto.createPrivateKey({ key: bytes, format, type: 'pkcs8', passphrase });
    C.need(privateKey.asymmetricKeyType === 'ed25519', 'pkg-signing');
    return { keyId, privateKey };
  } catch {
    throw C.fault('pkg-signing');
  } finally {
    passphrase?.fill(0);
    bytes.fill(0);
  }
}
async function check(value){const result=await Author.plan(value);return {manifest:result.manifest,index:result.index,files:result.files,bytes:result.bytes};}
type PackOptions = {
  output?: string;
  preset?: string;
  keyFile?: string;
  keyId?: string;
  keyUnlockFile?: string;
  validateContent?: (source: string, manifest: object, index: object) => void;
};
async function pack(value,{output,keyFile,keyId,keyUnlockFile,validateContent,preset}:PackOptions={}){
 const character=value.manifest.packageType==='character';
 preset ??= character?'balanced':'original';
 C.need(preset==='original'||character&&['lossless','balanced'].includes(preset),'pkg-cli-arguments',{option:'preset'});
 const options={...value,output,validateContent,signing:signing(keyFile,keyId,value.source,keyUnlockFile)};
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
