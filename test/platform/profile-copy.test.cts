// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const copy=require('../../tools/migrate-daily-profile.cts');
test('offline profile copy preserves unknown committed data and encrypted context without carrying active session state',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-profile-copy-')),source=path.join(root,'source'),destination=path.join(root,'destination'),backup=path.join(root,'backup'),report=path.join(root,'private','migration.pet-profile-copy.json');
 t.after(()=>{assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('pet-profile-copy-'));fs.rmSync(root,{recursive:true});});
 fs.mkdirSync(path.join(source,'appdata','characters'),{recursive:true});fs.mkdirSync(path.join(source,'session'));fs.mkdirSync(destination);
 fs.writeFileSync(path.join(source,'appdata','characters','unknown.original'),'committed unknown data');
 const encryptedContext=Buffer.from('DPAPI synthetic wrapped context').toString('base64');
 fs.writeFileSync(path.join(source,'session','Cookies'),'synthetic session state');fs.writeFileSync(path.join(source,'session','Local State'),JSON.stringify({os_crypt:{encrypted_key:encryptedContext},unrelated:'browser preference'}));
 const before=copy.inventory(source),result=copy.run({source,destination,backup,report});
 assert.equal(result.ok,true);assert.deepEqual(copy.inventory(source),before);assert.deepEqual(copy.inventory(backup),before);
 assert.equal(fs.readFileSync(path.join(destination,'appdata','characters','unknown.original'),'utf8'),'committed unknown data');
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(destination,'session','Local State'))),{os_crypt:{encrypted_key:encryptedContext}});assert.equal(fs.existsSync(path.join(destination,'session','Cookies')),false);
 assert.throws(()=>copy.run({source,destination,backup,report}));
});
test('nonempty destination prevents backup and migration before copying any business data',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-profile-copy-')),source=path.join(root,'source'),destination=path.join(root,'destination'),backup=path.join(root,'backup'),report=path.join(root,'migration.pet-profile-copy.json');fs.mkdirSync(source);fs.mkdirSync(destination);
 t.after(()=>{assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('pet-profile-copy-'));fs.rmSync(root,{recursive:true});});
 fs.writeFileSync(path.join(destination,'original'),'keep');
 assert.throws(()=>copy.run({source,destination,backup,report}),/freshly bound/);assert.equal(fs.existsSync(backup),false);assert.equal(fs.readFileSync(path.join(destination,'original'),'utf8'),'keep');
});
