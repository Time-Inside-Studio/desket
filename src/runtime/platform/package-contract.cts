// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Public v3 package contract. Existing signed update-v1/plugin-v2 formats keep
// their original validators; their bytes are never reserialized for signatures.
const crypto = require('node:crypto');
const Ajv = require('ajv');
const semver = require('semver');
const {strictJSON} = require('./update-contract.cjs');

const TYPES = Object.freeze(['character', 'collection', 'asset-extension', 'function-plugin', 'engine-update']);
const LIMITS = Object.freeze({metadata: 1024 * 1024, files: 10000, path: 240,
  dependencies: 64, candidates: 256, solverSteps: 20000,
  character: {archive: 1024 ** 3, payload: 1024 ** 3, file: 64 * 1024 ** 2},
  collection: {archive: 512 * 1024 ** 2, payload: 512 * 1024 ** 2, file: 32 * 1024 ** 2},
  'asset-extension': {archive: 512 * 1024 ** 2, payload: 512 * 1024 ** 2, file: 32 * 1024 ** 2},
  'function-plugin': {archive: 64 * 1024 ** 2, payload: 128 * 1024 ** 2, file: 16 * 1024 ** 2}});
const id = {type: 'string', maxLength: 100, pattern: '^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$'};
const text = maxLength => ({type: 'string', minLength: 1, maxLength});
const hash = {type: 'string', pattern: '^[a-f0-9]{64}$'};
const object = (properties, required = Object.keys(properties)) => ({type: 'object', properties, required, additionalProperties: false});
const dependency = object({packageType: {enum: TYPES}, packageId: id, publisherId: id,
  range: text(160), sha256: hash, optional: {type: 'boolean'}, allowPrerelease: {type: 'boolean'}},
['packageType', 'packageId', 'range', 'optional']);
const permission = object({id: {enum: ['state.read', 'storage.read', 'storage.write', 'ui.contribute', 'network.request', 'task.run','service.call','service.provide','interaction.handle']},
  purpose: text(300), required: {type: 'boolean'}, origins: {type: 'array', maxItems: 16, uniqueItems: true, items: text(200)}}, ['id', 'purpose', 'required']);
const settingField=object({key:{type:'string',pattern:'^[a-zA-Z][a-zA-Z0-9_-]{0,63}$'},title:text(80),type:{enum:['boolean','string','integer']},default:{anyOf:[{type:'boolean'},{type:'string'},{type:'integer'}]}});
const schemas = {
  manifest: object({packageFormatVersion: {enum: [3, 4]}, packageType: {enum: TYPES.slice(0, 4)}, packageId: id,
    publisherId: id, version: text(80), name: text(80), description: text(1000), license: text(200),
    host: text(160), sdk: text(160), platform: {const: 'win32'}, arch: {enum: ['any', 'x64', 'arm64']},
    fileIndex: object({path: {const: 'files.json'}, sha256: hash}),
    dependencies: {type: 'array', maxItems: LIMITS.dependencies, items: dependency},
    contentKind: {enum: ['character', 'collection', 'appearance', 'media', 'story', 'theme', 'animation', 'plugin']},
    contentManifest: text(240), entrypoint: text(240),
    target: object({characterId: id, groupId: {type:'string',maxLength:100,pattern:'^[a-z][a-z0-9.-]*$'}, compatibleMajor: {type: 'integer', minimum: 0}}, []),
    permissions: {type: 'array', maxItems: 16, items: permission},
    contributions: {type: 'array', maxItems: 64, items: object({id, kind: {enum: ['command', 'menu', 'settings', 'task','provider','interaction']}, title: text(80), command: id, intervalMs:{type:'integer',minimum:60000,maximum:86400000},schedule:{const:'persistent'},retry:object({maxAttempts:{type:'integer',minimum:2,maximum:4},delayMs:{type:'integer',minimum:1000,maximum:60000}},['maxAttempts','delayMs']),fields:{type:'array',minItems:1,maxItems:16,items:settingField}}, ['id', 'kind', 'title'])},
    data: object({readMin: {type: 'integer', minimum: 1}, readMax: {type: 'integer', minimum: 1}, write: {type: 'integer', minimum: 1}})},
  ['packageFormatVersion', 'packageType', 'packageId', 'publisherId', 'version', 'name', 'license', 'host', 'fileIndex', 'dependencies', 'contentKind']),
  index: {type: 'array', minItems: 1, maxItems: LIMITS.files,
    items: object({path: text(LIMITS.path), bytes: {type: 'integer', minimum: 0, maximum: 1024 ** 3}, sha256: hash})},
  signature: object({schemaVersion: {const: 1}, algorithm: {const: 'ed25519'}, keyId: id, signature: {type: 'string', pattern: '^[A-Za-z0-9+/]{86}==$'}})
};
const ajv = new Ajv({strict: true, ownProperties: true});
const validate = Object.fromEntries(Object.entries(schemas).map(([k, s]) => [k, ajv.compile(s)]));
function fault(code, details) { return Object.assign(new Error(code), {code, ...(details ? {details} : {})}); }
function need(value, code, details) { if (!value) throw fault(code, details); }
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  const encoded = JSON.stringify(value); need(encoded !== undefined, 'pkg-invalid-json'); return encoded;
}
function bytes(value) { return Buffer.from(canonical(value) + '\n'); }
function parse(raw) {
  need(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= LIMITS.metadata, 'pkg-metadata-size');
  try { return strictJSON(raw); } catch { throw fault('pkg-invalid-json'); }
}
function relative(name, {payload = true, directory = false} = {}) {
  need(typeof name === 'string' && name.length > 0 && name.length <= LIMITS.path && name === name.normalize('NFC'), 'pkg-path');
  const parts = (directory && name.endsWith('/') ? name.slice(0, -1) : name).split('/');
  need((!payload || parts[0] === 'payload' && (directory || parts.length >= 2)) && parts.every(p =>
    p && p !== '.' && p !== '..' && !/[\\:<>"|?*\x00-\x1f]/.test(p) &&
    !/[ .]$/.test(p) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)), 'pkg-path');
  return name;
}
function key(value) { return value.packageType + ':' + value.packageId; }
function versionKey(value) { return key(value) + '@' + value.version; }
function settingValue(field,value){return field.type==='boolean'?typeof value==='boolean':field.type==='string'?typeof value==='string'&&value.length<=200:field.type==='integer'&&Number.isSafeInteger(value)&&Math.abs(value)<=1000000;}
function manifest(value) {
  need(validate.manifest(value), 'pkg-manifest');
  need(semver.valid(value.version) === value.version && !!semver.validRange(value.host), 'pkg-version');
  const seen = new Set();
  for (const dep of value.dependencies) {
    need(semver.validRange(dep.range) && !seen.has(key(dep)) && key(dep) !== key(value), 'pkg-dependency'); seen.add(key(dep));
  }
  for (const prop of ['entrypoint', 'contentManifest']) if (value[prop]) relative(value[prop]);
  if (value.packageType === 'character') need(value.contentKind === 'character' && !!value.contentManifest && !value.entrypoint && !value.permissions && !value.contributions && !value.target, 'pkg-character-contract');
  if (value.packageType === 'collection') {
    need(value.packageFormatVersion === 4 && value.contentKind === 'collection' && !!value.contentManifest && !value.entrypoint && !value.permissions && !value.contributions && !value.target, 'pkg-collection-contract');
  }
  if (value.packageType === 'asset-extension') {
    need(!['character', 'plugin'].includes(value.contentKind) && !value.entrypoint && !value.permissions && !value.contributions && !!value.target, 'pkg-asset-contract');
    need(!!value.target.characterId !== !!value.target.groupId, 'pkg-asset-target');
    if (value.contentKind === 'theme' && value.target.groupId) need(value.target.compatibleMajor === undefined, 'pkg-theme-target');
    if (['appearance', 'story', 'theme', 'animation'].includes(value.contentKind)) need(!!value.contentManifest, 'pkg-content-manifest');
  }
  if (value.packageType === 'function-plugin') {
    need(value.contentKind === 'plugin' && value.entrypoint?.endsWith('.js') && !!semver.validRange(value.sdk || '') && !!value.permissions && !!value.data && !value.target && !value.contentManifest, 'pkg-plugin-contract');
    need(value.data.readMin <= value.data.write && value.data.write <= value.data.readMax, 'pkg-plugin-data');
    const perms = new Set();
    for (const p of value.permissions) {
      need(!perms.has(p.id), 'pkg-permission'); perms.add(p.id);
      if (p.id === 'network.request') {
        need(p.origins?.length > 0, 'pkg-permission-origin');
        for (const origin of p.origins) { let u; try { u = new URL(origin); } catch { throw fault('pkg-permission-origin'); }
          need(u.protocol === 'https:' && u.origin === origin && !u.username && !u.password && !u.hostname.includes('*'), 'pkg-permission-origin'); }
      } else need(p.origins === undefined, 'pkg-permission-origin');
    }
    const entries = new Map();
    for (const c of value.contributions || []) {
      need(c.id.startsWith(value.packageId + '.') && !entries.has(c.id) && ((c.kind === 'menu') === !!c.command) && ((c.kind === 'task') === (c.intervalMs !== undefined)) && (c.schedule===undefined||c.kind==='task'&&semver.intersects(value.sdk,'>=0.7.0 <1.0.0',{includePrerelease:true})) && (c.retry===undefined||c.kind==='task'&&c.schedule==='persistent'&&semver.intersects(value.sdk,'>=0.9.0 <1.0.0',{includePrerelease:true})) && (c.fields===undefined||c.kind==='settings'), 'pkg-contribution'); entries.set(c.id, c);
    }
    for (const c of entries.values()) if (c.command) need(entries.get(c.command)?.kind === 'command', 'pkg-contribution');
    const tasks=[...entries.values()].filter(c=>c.kind==='task');
    need(tasks.length<=8&&(!tasks.length||perms.has('task.run')&&semver.intersects(value.sdk,'>=0.2.0 <1.0.0',{includePrerelease:true})),'pkg-contribution');
    const settings=[...entries.values()].filter(c=>c.kind==='settings'&&c.fields),keys=new Set();
    need(!settings.length||perms.has('storage.read')&&perms.has('storage.write')&&semver.intersects(value.sdk,'>=0.3.0 <1.0.0',{includePrerelease:true}),'pkg-contribution');
    for(const group of settings)for(const field of group.fields){need(!['__proto__','prototype','constructor'].includes(field.key)&&!keys.has(field.key)&&settingValue(field,field.default),'pkg-contribution');keys.add(field.key);}
    const providers=[...entries.values()].filter(c=>c.kind==='provider');
    need(providers.length<=8&&(!providers.length||perms.has('service.provide')&&semver.intersects(value.sdk,'>=0.4.0 <1.0.0',{includePrerelease:true})),'pkg-contribution');
    need(![...perms].some(p=>p==='service.call'||p==='service.provide')||semver.intersects(value.sdk,'>=0.4.0 <1.0.0',{includePrerelease:true}),'pkg-contribution');
    const interactions=[...entries.values()].filter(c=>c.kind==='interaction');
    need(interactions.length<=8&&(!interactions.length||perms.has('interaction.handle')&&semver.intersects(value.sdk,'>=0.5.0 <1.0.0',{includePrerelease:true})),'pkg-contribution');
    need(!perms.has('interaction.handle')||semver.intersects(value.sdk,'>=0.5.0 <1.0.0',{includePrerelease:true}),'pkg-contribution');
    need(![...entries.values()].some(c=>['command','menu','settings'].includes(c.kind)) || perms.has('ui.contribute'), 'pkg-permission');
  }
  return structuredClone(value);
}
function index(value, type) {
  need(validate.index(value) && !!LIMITS[type], 'pkg-index'); const seen = new Set(); let total = 0;
  for (const row of value) {
    relative(row.path); const k = row.path.toLowerCase(); need(!seen.has(k), 'pkg-duplicate'); seen.add(k);
    need(row.bytes <= LIMITS[type].file, 'pkg-file-size'); total += row.bytes;
    need(total <= LIMITS[type].payload, 'pkg-payload-size');
  }
  for (const name of seen) { const parts = name.split('/'); while (parts.length > 1) { parts.pop(); need(!seen.has(parts.join('/')), 'pkg-path-conflict'); } }
  return {files: value.length, bytes: total};
}
function signedBytes(raw) {
  const parts = [Buffer.from('pet-platform-package-v3\0')];
  for (const name of ['manifest.json', 'files.json']) { const data = raw[name], size = Buffer.alloc(8); need(Buffer.isBuffer(data), 'pkg-metadata'); size.writeBigUInt64BE(BigInt(data.length)); parts.push(size, data); }
  return Buffer.concat(parts);
}
function metadata(raw, {trustedKeys = new Map(), revokedKeyIds = new Set()} = {}) {
  const m = manifest(parse(raw['manifest.json'])), rows = parse(raw['files.json']), count = index(rows, m.packageType);
  need(digest(raw['files.json']) === m.fileIndex.sha256, 'pkg-index-hash');
  for (const name of ['entrypoint', 'contentManifest']) if (m[name]) need(rows.some(r => r.path === m[name]), 'pkg-entrypoint-missing');
  let trust = {status: 'local-unsigned', publisherId: m.publisherId};
  if (raw['signature.json']) {
    const sig = parse(raw['signature.json']); need(validate.signature(sig), 'pkg-signature');
    const trusted = trustedKeys.get(sig.keyId); need(trusted?.publisherId === m.publisherId && !revokedKeyIds.has(sig.keyId), 'pkg-untrusted-publisher');
    let ok = false; try { ok = crypto.verify(null, signedBytes(raw), trusted.publicKey, Buffer.from(sig.signature, 'base64')); } catch {}
    need(ok, 'pkg-signature'); trust = {status: 'trusted', publisherId: m.publisherId, keyId: sig.keyId};
  }
  need(m.packageType !== 'function-plugin' || trust.status === 'trusted', 'pkg-plugin-signature-required');
  return {manifest: m, index: rows, ...count, trust, contentHash: digest(signedBytes(raw))};
}
function compatible(m, {hostVersion, sdkVersion = ['0.1.0','0.2.0','0.3.0','0.4.0','0.5.0','0.6.0','0.7.0','0.8.0','0.9.0','0.10.0'], platform = process.platform, arch = process.arch}) {
  const matchesHost = version => semver.satisfies(version, m.host, {includePrerelease: true});
  // The Desket development version retains the preceding package host contract.
  const baseHost = hostVersion?.replace(/(-dev)-[a-f0-9]{7}$/, '$1');
  need(matchesHost(hostVersion) || (baseHost !== hostVersion && matchesHost(baseHost)) ||
    (baseHost === '0.1.0-dev' && matchesHost('0.3.0-preview.8')), 'pkg-host-incompatible');
  const supported=Array.isArray(sdkVersion)?sdkVersion:[sdkVersion];
  need(!m.sdk || supported.some(v=>semver.satisfies(v,m.sdk,{includePrerelease:true})), 'pkg-sdk-incompatible');
  if(m.contributions?.some(c=>c.kind==='task'))need(supported.some(v=>semver.gte(v,'0.2.0')&&semver.satisfies(v,m.sdk,{includePrerelease:true})),'pkg-sdk-incompatible');
  if(m.contributions?.some(c=>c.schedule==='persistent'))need(supported.some(v=>semver.gte(v,'0.7.0')&&semver.satisfies(v,m.sdk,{includePrerelease:true})),'pkg-sdk-incompatible');
  if(m.contributions?.some(c=>c.retry))need(supported.some(v=>semver.gte(v,'0.9.0')&&semver.satisfies(v,m.sdk,{includePrerelease:true})),'pkg-sdk-incompatible');
  if(m.contributions?.some(c=>c.kind==='settings'&&c.fields))need(supported.some(v=>semver.gte(v,'0.3.0')&&semver.satisfies(v,m.sdk,{includePrerelease:true})),'pkg-sdk-incompatible');
  if(m.contributions?.some(c=>c.kind==='provider')||m.permissions?.some(p=>p.id==='service.call'||p.id==='service.provide'))need(supported.some(v=>semver.gte(v,'0.4.0')&&semver.satisfies(v,m.sdk,{includePrerelease:true})),'pkg-sdk-incompatible');
  if(m.contributions?.some(c=>c.kind==='interaction')||m.permissions?.some(p=>p.id==='interaction.handle'))need(supported.some(v=>semver.gte(v,'0.5.0')&&semver.satisfies(v,m.sdk,{includePrerelease:true})),'pkg-sdk-incompatible');
  need((!m.platform || m.platform === platform) && (!m.arch || m.arch === 'any' || m.arch === arch), 'pkg-platform-incompatible');
}
module.exports = {TYPES, LIMITS, schemas, fault, need, digest, canonical, bytes, parse, relative, key, versionKey, settingValue, manifest, index, metadata, signedBytes, compatible};
