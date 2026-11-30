// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const C=require('../../dist/runtime/platform/update-contract.cjs');
const pair=crypto.generateKeyPairSync('ed25519'),keyId='test.offline',trust={[keyId]:{channel:C.CHANNEL,spki:pair.publicKey.export({format:'der',type:'spki'}).toString('base64')}};
const source={format:'pet-platform-update-source',schemaVersion:1,productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',version:'0.3.0-preview.6',buildId:C.digest(Buffer.from('owned-source-build')),dataReadVersion:1,dataWriteVersion:1};
function zip(entries){
  const local=[],central=[];let offset=0;
  for(const entry of entries){
    const name=Buffer.from(entry.name),data=Buffer.from(entry.bytes||''),packed=entry.deflate?zlib.deflateRawSync(data):data,crc=zlib.crc32(data),method=entry.deflate?8:0,flags=0x800|(entry.flags||0);
    const head=Buffer.alloc(30);head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(flags,6);head.writeUInt16LE(method,8);head.writeUInt32LE(crc,14);head.writeUInt32LE(packed.length,18);head.writeUInt32LE(entry.declaredBytes??data.length,22);head.writeUInt16LE(name.length,26);local.push(head,name,packed);
    const row=Buffer.alloc(46);row.writeUInt32LE(0x02014b50);row.writeUInt16LE(0x314,4);row.writeUInt16LE(20,6);row.writeUInt16LE(flags,8);row.writeUInt16LE(method,10);row.writeUInt32LE(crc,16);row.writeUInt32LE(packed.length,20);row.writeUInt32LE(entry.declaredBytes??data.length,24);row.writeUInt16LE(name.length,28);row.writeUInt32LE((entry.attributes??0x81a40000)>>>0,38);row.writeUInt32LE(offset,42);central.push(row,name);offset+=head.length+name.length+packed.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...local,directory,end]);
}
function packageBytes({files={'payload/pet.exe':Buffer.from('MZ owned fixture'), 'payload/resources/core.txt':Buffer.from('核心\n'),'payload/resources/app.asar':Buffer.from('opaque archive fixture')},index,engine={},manifest={},metadata,afterSign,entries}={}){
  index=index||Object.entries(files).map(([name,bytes])=>({path:name,bytes:bytes.length,sha256:C.digest(bytes)}));
  const raw={'files.json':Buffer.from(JSON.stringify(index))};
  const m={packageFormatVersion:1,packageType:'engine-update',packageId:C.PRODUCT,version:'0.3.0-preview.7',compatibility:{engine:{minVersion:'0.3.0-preview.6',maxExclusiveVersion:'0.4.0'}},fileIndex:{path:'files.json',sha256:C.digest(raw['files.json'])},platform:'win32',arch:'x64',...manifest};raw['manifest.json']=Buffer.from(JSON.stringify(m));
  const e={formatVersion:1,productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',targetVersion:m.version,targetBuildId:C.digest(raw['files.json']),sourceBuildIds:[source.buildId],entrypoint:'payload/pet.exe',dataReadVersion:1,dataWriteVersion:1,requiresMigration:false,mode:'full',manifestSha256:C.digest(raw['manifest.json']),filesSha256:C.digest(raw['files.json']),...engine};raw['engine-update.json']=Buffer.from(JSON.stringify(e));metadata?.(raw);
  raw['signature.json']=Buffer.from(JSON.stringify({schemaVersion:1,algorithm:'ed25519',keyId,signature:crypto.sign(null,C.signedBytes(raw),pair.privateKey).toString('base64')}));afterSign?.(raw);
  const rows=[...C.METADATA.map(name=>({name,bytes:raw[name]})),...Object.entries(files).map(([name,bytes])=>({name,bytes,deflate:true}))];return {bytes:zip(entries?entries(rows):rows),raw,index,engine:e};
}
function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'offline-update-'));
  t.after(()=>{const real=fs.realpathSync(base);if(path.dirname(real)!==fs.realpathSync(os.tmpdir())||!path.basename(real).startsWith('offline-update-'))throw Error('fixture cleanup boundary');fs.rmSync(real,{recursive:true,force:true,maxRetries:3});});
  let count=0;function write(options){const p=packageBytes(options),archive=path.join(base,'包 '+(++count)+'.zip');fs.writeFileSync(archive,p.bytes);return {...p,archive};}
  return {base,write,source:{...source},trust,paths(archive){const installRoot=path.join(base,'独立 安装 '+(++count)),profileRoot=path.join(base,'独立资料');return {archive,installRoot,profileRoot,source:{...source}};}};
}
module.exports={fixture,packageBytes,source,trust,zip};
