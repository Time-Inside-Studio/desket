// The ONLY public installation recipe. No user-bound update records are public.
const C=require('./update-contract.cjs');
function validate(value){
  C.exact(value,['format','schemaVersion','platform','build','launcherSha256','updaterSha256']);C.need(value.format==='pet-platform-engine-distribution'&&value.schemaVersion===1&&value.platform==='win32-x64'&&/^[a-f0-9]{64}$/.test(value.launcherSha256)&&/^[a-f0-9]{64}$/.test(value.updaterSha256),'update-distribution');
  const b=value.build;C.exact(b,['source','entrypoint','indexBase64']);C.exact(b.source,['productId','channel','platform','arch','version','buildId','dataReadVersion','dataWriteVersion']);C.sourceReceipt({format:'pet-platform-update-source',schemaVersion:1,...b.source});
  C.need(typeof b.indexBase64==='string'&&b.indexBase64.length<=C.LIMITS.metadata*2,'update-distribution');const raw=Buffer.from(b.indexBase64,'base64');C.need(raw.toString('base64')===b.indexBase64&&C.digest(raw)===b.source.buildId,'update-distribution');
  const index=C.strictJSON(raw),checked=require('./contracts.cjs').validateIndex(index,{maxBytes:C.LIMITS.payload});C.need(checked.status==='accepted'&&index.length>0&&index.every(r=>r.path.startsWith('payload/'))&&typeof b.entrypoint==='string'&&b.entrypoint.endsWith('.exe')&&index.some(r=>r.path==='payload/'+b.entrypoint),'update-distribution');return {raw,index,source:b.source};
}
module.exports={validate};
