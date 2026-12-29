const path = require('node:path');
const crypto = require('node:crypto');
const yazl = require('yazl');
const {pipeline} = require('node:stream/promises');
const C = require('./package-contract.cjs');
const P = require('./package-files.cjs');
const A = require('./package-archive.cjs');
const DATE = new Date('2000-01-01T00:00:00.000Z');
function assertPublic(name, data, _manifest) {
  const policy = require('./package-privacy.cjs');
  const reviewed=policy.BUILTIN_ROLE_ASSETS.get('assets/'+name);if(reviewed){C.need(C.digest(data)===reviewed,'pkg-builtin-art-integrity');C.need(policy.findings('assets/'+name,data).length===0,'pkg-private-content');return;}
  C.need(!policy.isPrivate(name), 'pkg-private-file');
  C.need(policy.findings('payload/' + name, data).length === 0, 'pkg-private-content');
}
async function plan({source, manifest, signal}) {
  const rows = await P.inventory(source, {type: manifest.packageType, signal});
  const packageFormatVersion = manifest.packageFormatVersion ?? 4;
  const rawIndex = C.bytes(rows), m = C.manifest({...manifest, packageFormatVersion, fileIndex: {path: 'files.json', sha256: C.digest(rawIndex)}});
  for (const row of rows) {
    const relative = row.path.slice(8), data = P.read(path.join(source, relative), C.LIMITS[m.packageType].file);
    C.need(data.length === row.bytes && C.digest(data) === row.sha256, 'pkg-source-changed'); assertPublic(relative, data, m);
    if (m.packageType !== 'function-plugin') C.need(!/\.(?:js|cjs|mjs|exe|dll|node|cmd|bat|ps1|wasm)$/i.test(relative), 'pkg-content-code');
  }
  return {manifest: m, index: rows, raw: {'manifest.json': C.bytes(m), 'files.json': rawIndex}, ...C.index(rows, m.packageType)};
}
function checkOutput(source, output) {
  source = path.resolve(source); output = path.resolve(output);
  C.need(!P.contained(source, output) && source !== output && output.toLowerCase().endsWith('.petpkg'), 'pkg-output');
  P.safe(output, {missing: true}); C.need(!P.fs.existsSync(output), 'pkg-output-exists');
}
async function pack({source, manifest, output, signing, signal, validateContent}) {
  source = path.resolve(source); output = path.resolve(output);
  checkOutput(source, output);
  const prepared = await plan({source, manifest, signal}), raw = prepared.raw;
  validateContent?.(source, prepared.manifest, prepared.index);
  const trustedKeys = new Map();
  if (signing) {
    C.need(typeof signing.keyId === 'string' && signing.privateKey, 'pkg-signing');
    const privateKey = signing.privateKey instanceof crypto.KeyObject
      ? signing.privateKey : crypto.createPrivateKey(signing.privateKey);
    const publicKey = crypto.createPublicKey(privateKey);
    raw['signature.json'] = C.bytes({schemaVersion: 1, algorithm: 'ed25519', keyId: signing.keyId,
      publicKey: C.publisherKey(publicKey).publicKey,
      signature: crypto.sign(null, C.signedBytes(raw), privateKey).toString('base64')});
    trustedKeys.set(signing.keyId, {publisherId: prepared.manifest.publisherId, publicKey});
  }
  C.metadata(raw, {trustedKeys}); P.directory(path.dirname(output));
  const temporary = output + '.partial-' + crypto.randomUUID();
  let owned=false,fd;
  try {
    const zip = new yazl.ZipFile(), add = require('./package-zip.cjs').attach(zip);fd=P.fs.openSync(temporary,'wx');owned=true;const dest = P.fs.createWriteStream(temporary, {fd});fd=undefined;
    const done = pipeline(zip.outputStream, dest); done.catch(() => {});
    try {
      for (const name of Object.keys(raw).sort()) zip.addBuffer(raw[name], name, {mtime: DATE, mode: 0o100644, forceDosTimestamp: true, compress: true});
      for (const row of prepared.index) add(source, row, {mtime: DATE, mode: 0o100644, forceDosTimestamp: true, compress: true});
      zip.end(); await done;
    } catch (error) { dest.destroy(); zip.outputStream.destroy(); await done.catch(() => {}); throw error; }
    P.cancelled(signal); const checked = await A.verify(temporary, {trustedKeys, signal});
    C.need(checked.contentHash === C.digest(C.signedBytes(raw)), 'pkg-build-changed');
    // Final namespace is immutable: link is exclusive and cannot overwrite an
    // existing destination if another producer won after the initial check.
    P.safe(output, {missing: true}); P.fs.linkSync(temporary, output); P.fs.unlinkSync(temporary);owned=false;
    P.writeNew(output + '.sha256', Buffer.from(checked.archiveHash + '  ' + path.basename(output) + '\n'));
    return {packageType: checked.manifest.packageType, packageId: checked.manifest.packageId,
      version: checked.manifest.version, contentHash: checked.contentHash, archiveHash: checked.archiveHash, files: checked.files, bytes: checked.bytes,
      archiveBytes: P.fs.statSync(output).size};
  } finally { if (fd!==undefined) P.fs.closeSync(fd); if (owned && P.fs.existsSync(temporary)) P.fs.unlinkSync(temporary); }
}
module.exports = {plan, pack, assertPublic, checkOutput};
