// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ProfileRepository}=require('../../dist/runtime/platform/profile-repository.cjs'),{fromRepositories}=require('../../dist/runtime/platform/package-plugin-backup-identities.cjs');
test('production restore identity lock excludes profile writes and preserves existing locks',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'plugin-profile-lock-'));t.after(()=>require('../../dist/runtime/platform/package-files.cjs').removeOwned(os.tmpdir(),root));
 const identities=fromRepositories({registry:{root:path.join(root,'package-manager')}}),profiles=new ProfileRepository(root),lock=path.join(root,'platform-profiles.json.lock'),release=identities.lockForPublication();
 assert.throws(()=>profiles.ensurePrimary('test.character'),/正被使用/);assert.throws(()=>identities.lockForPublication(),/未完成操作/);release();assert.equal(fs.existsSync(lock),false);assert.ok(profiles.ensurePrimary('test.character'));
 fs.writeFileSync(lock,'unknown owner');assert.throws(()=>identities.lockForPublication(),/未完成操作/);assert.equal(fs.readFileSync(lock,'utf8'),'unknown owner');
});
test('changed lock identity is not deleted by the recovery release',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'plugin-profile-lock-'));t.after(()=>require('../../dist/runtime/platform/package-files.cjs').removeOwned(os.tmpdir(),root));
 const identities=fromRepositories({registry:{root:path.join(root,'package-manager')}}),lock=path.join(root,'platform-profiles.json.lock'),release=identities.lockForPublication();
 const lstat=fs.lstatSync;fs.lstatSync=function(file,...args){const stat=lstat.call(this,file,...args);if(file===lock)return Object.assign(Object.create(Object.getPrototypeOf(stat)),stat,{ino:typeof stat.ino==='bigint'?stat.ino+1n:1});return stat;};
 try{assert.throws(()=>release.verify(),/锁已变化/);assert.throws(()=>release(),/锁已变化/);}finally{fs.lstatSync=lstat;}
 assert.equal(fs.existsSync(lock),true);
});
test('replaced lock path is preserved when the filesystem allows replacement',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'plugin-profile-lock-'));t.after(()=>require('../../dist/runtime/platform/package-files.cjs').removeOwned(os.tmpdir(),root));
 const identities=fromRepositories({registry:{root:path.join(root,'package-manager')}}),lock=path.join(root,'platform-profiles.json.lock'),old=lock+'.previous',release=identities.lockForPublication();
 try{fs.renameSync(lock,old);}catch(error){release();if(['EPERM','EACCES','EBUSY'].includes(error.code)){t.skip('filesystem does not allow renaming the open lock');return;}throw error;}
 fs.writeFileSync(lock,'replacement');assert.throws(()=>release.verify(),/锁已变化/);assert.throws(()=>release(),/锁已变化/);
 assert.equal(fs.readFileSync(lock,'utf8'),'replacement');assert.equal(fs.existsSync(old),true);
});
