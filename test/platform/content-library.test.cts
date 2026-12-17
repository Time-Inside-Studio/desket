// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs'),{ContentLibrary}=require('../../dist/runtime/platform/content-library.cjs'),{CharacterPack}=require('../../dist/runtime/character-pack.cjs');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-content-'));t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(root).startsWith('platform-content-'));fs.rmSync(root,{recursive:true,force:true});});
  const source=path.join(root,'source');fs.mkdirSync(source);fs.writeFileSync(path.join(source,'scene.png'),Buffer.from('test-image'));fs.writeFileSync(path.join(source,'music.ogg'),Buffer.from('test-audio'));fs.writeFileSync(path.join(source,'ignored.js'),'never executed');
  const builtin=new CharacterPack(path.resolve(__dirname,'../../docs/package-examples/character/payload')),ids=['example-work.alpha','example-work.beta','test.other'];builtin.validate();
  const library={view:()=>({items:ids.map(characterId=>({characterId,name:characterId,version:'bundled'})),extensions:[]}),resolve(id){assert.ok(ids.includes(id));const pack=Object.create(builtin);pack.manifest={...builtin.manifest,characterId:id,name:id,runtime:{adapter:'layered-v1'}};return pack;}};
  const settings=new SettingsRepository(path.join(root,'profile'),{library}),content=new ContentLibrary({settings,library});settings.content=content;return {root,source,library,settings,content};
}
test('roles are grouped by franchise and can move into a user-created collection',t=>{
  const {content}=fixture(t);let view=content.decorate(content.library.view());assert.equal(view.items[0].groupName,'示例作品');assert.equal(view.items[2].groupName,'未分组');
  const g=content.saveGroup({name:'自创作品',revision:content.groups().revision}).groups.find(g=>g.name==='自创作品');
  content.assign({characterId:'test.other',version:'bundled',groupId:g.id,revision:content.groups().revision});assert.equal(content.decorate(content.library.view()).items[2].groupName,'自创作品');
});
test('group scenes and music are shared inside their collection while role assets remain bound',t=>{
  const {source,content}=fixture(t),p=content.preview(source,{scope:'group',groupId:'example-work',name:'示例作品共用场景音乐'}),installed=content.install(p.token).items.find(a=>a.name==='示例作品共用场景音乐');
  assert.equal(installed.files.length,2);assert.equal(installed.files.some(f=>f.path.endsWith('.js')),false);
  for(const id of ['example-work.alpha','example-work.beta'])assert.ok(content.available(id).some(a=>a.id===installed.id));assert.ok(!content.available('test.other').some(a=>a.id===installed.id));
  const image=content.choice('example-work.beta',installed.id+'|scene.png');assert.equal(image.kind,'image');assert.ok(fs.existsSync(content.file('example-work.beta',image.url)));assert.throws(()=>content.file('test.other',image.url),/不属于/);
  const r=content.preview(source,{scope:'role',characterId:'example-work.alpha',version:'bundled',name:'甲角色专属'}),asset=content.install(r.token).items.find(a=>a.name==='甲角色专属');assert.ok(!content.available('example-work.beta').some(a=>a.id===asset.id));
});
test('changed previews, stale classification writes and damaged imported media are rejected',t=>{
  const {source,content}=fixture(t),preview=content.preview(source,{scope:'group',groupId:'example-work',name:'场景'});fs.writeFileSync(path.join(source,'scene.png'),'changed');assert.throws(()=>content.install(preview.token),/已改变/);
  const again=content.preview(source,{scope:'group',groupId:'example-work',name:'新场景'}),asset=content.install(again.token).items.find(a=>a.name==='新场景'),ref=content.choice('example-work.alpha',asset.id+'|scene.png');const file=content.file('example-work.alpha',ref.url);fs.writeFileSync(file,'tampered');assert.throws(()=>content.file('example-work.alpha',ref.url),/完整性/);
  assert.throws(()=>content.assign({characterId:'example-work.alpha',version:'bundled',groupId:'ungrouped',revision:'stale'}),/改变/);
});
