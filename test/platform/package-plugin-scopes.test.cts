// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');const assert=require('node:assert/strict');const {ScopeHandles}=require('../../dist/runtime/platform/package-plugin-scopes.cjs');
const profile='profile:11111111-1111-4111-8111-111111111111',world='world:22222222-2222-4222-8222-222222222222';
test('scope handles come only from the host catalogue and explicit storage grants',()=>{
 const rows=[{target:'platform',label:'平台',generation:'run'},...['a','b','c','d'].map(x=>({target:'character:'+x,label:x,generation:'instance-'+x})),{target:profile,label:'档案',generation:'profile-run'},{target:world,label:'世界',generation:'world-run'}];
 const a=new ScopeHandles(()=>rows),b=new ScopeHandles(()=>rows),grant=rows.map(r=>r.target),list=a.list(grant);
 assert.equal(list.length,7);assert.deepEqual(list.map(x=>x.kind),['platform','character','character','character','character','profile','world']);
 for(let i=0;i<rows.length;i++)assert.equal(a.resolve(list[i].handle,grant),rows[i].target);
 assert.throws(()=>b.resolve(list[0].handle,grant));assert.throws(()=>a.resolve('platform',grant));
 assert.equal(b.list(['character:a']).length,1);assert.throws(()=>a.resolve(list[1].handle,['platform']));
});
test('scope changes, removal, relisting and closure invalidate old handles',()=>{
 let rows=[{target:'character:a',label:'a',generation:'one'}];const scopes=new ScopeHandles(()=>rows),grant=['character:a'];let h=scopes.list(grant)[0].handle;
 rows=[{...rows[0],generation:'two'}];assert.throws(()=>scopes.resolve(h,grant));h=scopes.list(grant)[0].handle;rows=[];assert.throws(()=>scopes.resolve(h,grant));
 rows=[{target:'character:a',label:'a',generation:'three'}];h=scopes.list(grant)[0].handle;scopes.list(grant);assert.throws(()=>scopes.resolve(h,grant));h=scopes.list(grant)[0].handle;scopes.close();assert.throws(()=>scopes.resolve(h,grant));
});
test('ambiguous or malformed trusted catalogues fail closed',()=>{
 const row={target:'platform',label:'p',generation:'one'};assert.throws(()=>new ScopeHandles(()=>[row,row]).list(['platform']));assert.throws(()=>new ScopeHandles(()=>[{...row,target:'profile:forged'}]).list(['profile:forged']));
});
test('an observed invalid handle cannot revive when a grant or catalogue reverts',()=>{
 const original={target:'character:a',label:'a',generation:'one'},other={target:'platform',label:'p',generation:'run'};let rows=[original,other];const scopes=new ScopeHandles(()=>rows),grant=['character:a','platform'];
 for(const invalidate of [()=>{rows=[{...original,generation:'two'},other];},()=>{rows=[other];},()=>{rows=[original,original,other];},()=>{}]){
  rows=[original,other];const [handle,unaffected]=scopes.list(grant);invalidate();assert.throws(()=>scopes.resolve(handle.handle,rows[0]===original&&rows.length===2?['platform']:grant));
  rows=[original,other];assert.throws(()=>scopes.resolve(handle.handle,grant));assert.equal(scopes.resolve(unaffected.handle,grant),'platform');
 }
 const fresh=scopes.list(grant)[0].handle;assert.equal(scopes.resolve(fresh,grant),'character:a');
});
