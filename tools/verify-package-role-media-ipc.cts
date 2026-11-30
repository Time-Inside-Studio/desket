// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
exports.prepare=async function({fixture,out}){
 const parent=path.dirname(fixture.role),image=path.join(__dirname,'../assets/icon.png'),role=path.join(parent,'legacy-role'),source=path.join(parent,'legacy-role-media');
 require('./create-character-pack.cts').createStaticPack({root:role,image,characterId:'qa.legacy',name:'旧角色'});const old=new(require('../dist/runtime/character-library.cjs').CharacterLibrary)(path.join(out,'smoke-data'),{builtinRoot:null});old.install(old.preview(role).token);
 fs.mkdirSync(source);fs.copyFileSync(image,path.join(source,'scene.png'));const manifest={packageType:'asset-extension',packageId:'qa.legacy',publisherId:'local.content',version:'1.0.0',name:'同名素材',host:'*',license:'MIT',dependencies:[],contentKind:'media',target:{characterId:'qa.legacy'}};
 fixture.roleMediaArchive=path.join(parent,'legacy-role-media.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:fixture.roleMediaArchive});
};
exports.verify=async function({fixture,call,check}){
 await call('install',{token:(await call('preview',{paths:[fixture.roleMediaArchive]})).token});let view=await call('view');check('IPC: legacy role remains listed after same-ID media installation',view.targets.includes('character:qa.legacy')&&view.legacy.some(r=>r.packageId==='qa.legacy'&&!r.migrated));
 const result=await call('migrate',{packageId:'qa.legacy',version:'1.0.0'});view=await call('view');check('IPC: legacy role migrates with original retained',result.originalRetained===true&&view.legacy.some(r=>r.packageId==='qa.legacy'&&r.migrated));
 check('IPC: migrated role and media remain registered',view.targets.includes('character:qa.legacy')&&view.records.some(r=>r.manifest.packageType==='character'&&r.manifest.packageId==='qa.legacy')&&view.records.some(r=>r.manifest.contentKind==='media'&&r.manifest.packageId==='qa.legacy'));
};
