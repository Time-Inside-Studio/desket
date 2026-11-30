// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({fixture,call,page,main,check}){
 const source=path.join(path.dirname(fixture.role),'same-id-extension');fs.mkdirSync(source);fs.copyFileSync(path.join(__dirname,'../assets/icon.png'),path.join(source,'coat.png'));
 fs.writeFileSync(path.join(source,'character-pack.json'),JSON.stringify({formatVersion:2,packageType:'extension',packageId:'qa.companion',targetCharacterId:'qa.companion',packageVersion:'1.0.0',compatibleMajor:1,name:'同名外套',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}}));
 fs.writeFileSync(path.join(source,'appearance.json'),JSON.stringify({composition:{assets:{coat:{file:'coat.png',x:0,y:0,width:512,height:512,order:10}},poses:{standing:{bodies:{coat:{default:'coat'}}}}}}));fs.writeFileSync(path.join(source,'rules.json'),JSON.stringify({outfitNames:{coat:'外套'}}));
 const before=await call('view');await main.js(`global.__packageDialogs.open.push([${JSON.stringify(source)}]);true`);const preview=await call('folder');const result=await page.js(`window.platform.packages('install',${JSON.stringify({token:preview.token})})`);const after=await call('view');
 check('same-ID appearance is rejected before installation',result.code==='pkg-type-conflict');check('conflict preserves package generation and records',after.generation===before.generation&&JSON.stringify(after.records)===JSON.stringify(before.records));
 check('role remains available after conflict',after.records.some(r=>r.manifest.packageType==='character'&&r.manifest.packageId==='qa.companion'));
};
