// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Profiles=require('../../dist/runtime/platform/graph-profile-overrides.cjs'),{RelationshipGraph}=require('../../dist/runtime/platform/relationship-graph.cjs');
function fixture(){
 const items=[{characterId:'qa.one',name:'甲',version:'1.0.0'},{characterId:'qa.two',name:'乙',version:'1.0.0'}],profiles={
  'qa.one':{identity:{entityId:'qa.one',summary:'甲的背景'},relationships:[{id:'npc',entityId:'qa.friend',name:'朋友',role:'旧识',attitude:'一起工作',requiresGroups:['route']},{id:'unknown',name:'朋友',role:'未知同名'}]},
  'qa.two':{identity:{entityId:'qa.two'},relationships:[{id:'npc',entityId:'qa.friend',name:'另一称呼',role:'朋友'}]}
 };
 const library={view:()=>({items}),resolve:id=>({manifest:{presentation:{}},read:k=>k==='profile'?profiles[id]:{}})};let data={unrelated:{retained:true}},revision=0;
 const settings={core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=structuredClone(next);revision++;}};
 const content={settings,groups:()=>({groups:[{id:'qa',name:'作品'},{id:'other',name:'其他'}]}),groupFor:()=> 'qa'},repo=new RelationshipGraph({library,content,readAvatar:()=>null});
 const graph=()=>repo.snapshot('qa').graph,find=(g,id='qa.friend')=>g.nodes.find(n=>n.entityId===id);
 const input=(g,n,patch={fields:{},additions:[],changes:[]})=>({action:'save',groupId:g.groupId,nodeId:n.id,anchor:n.editAnchor,revision:g.revision,patch});
 return {items,profiles,settings,library,content,repo,graph,find,input};
}
test('local shared-person edits preserve original packages, identity, conditions and original evidence',()=>{
 const f=fixture(),g=f.graph(),n=f.find(g),d=n.original.details[0],before=JSON.stringify(f.profiles),patch={fields:{name:'本地朋友',role:'自己的简介',aliases:['新别名']},additions:[{id:'note1',kind:'note',title:'笔记',text:'仅本地'}],changes:[{key:d.editKey,signature:d.editSignature,text:'自己的修订',original:{title:d.title,text:d.text}}]};
 f.repo.save(f.input(g,n,patch));const result=f.graph(),edited=f.find(result);assert.equal(edited.name,'本地朋友');assert.ok(edited.aliases.includes('另一称呼'));assert.ok(edited.aliases.includes('新别名'));assert.equal(edited.id,n.id);assert.equal(result.nodes.length,g.nodes.length);assert.equal(result.declarationCount,g.declarationCount);assert.deepEqual(result.edges,g.edges);assert.deepEqual(edited.details[0].conditions,['route']);assert.equal(edited.details[0].text,'自己的修订');assert.deepEqual(edited.details[0].sources,[]);assert.equal(edited.details[0].original.text,d.text);assert.equal(JSON.stringify(f.profiles),before);assert.deepEqual(f.settings.core().data.unrelated,{retained:true});
});
test('hidden originals remain available and explicit reset restores all original details',()=>{
 const f=fixture(),g=f.graph(),n=f.find(g),d=n.original.details[0];f.repo.save(f.input(g,n,{fields:{},additions:[],changes:[{key:d.editKey,signature:d.editSignature,hidden:true,original:{title:d.title,text:d.text}}]}));const latest=f.graph(),hidden=f.find(latest);assert.equal(hidden.details.length,n.details.length-1);assert.equal(hidden.original.details.length,n.details.length);f.repo.save({...f.input(latest,hidden),action:'reset'});const restored=f.find(f.graph());assert.equal(restored.userEdited,undefined);assert.deepEqual(restored.details,n.details);
});
test('stale concurrent graph revisions cannot overwrite edits or reset them',()=>{
 const f=fixture(),g=f.graph(),n=f.find(g);f.repo.save(f.input(g,n,{fields:{name:'第一份'},additions:[],changes:[]}));assert.throws(()=>f.repo.save(f.input(g,n,{fields:{name:'旧草稿'},additions:[],changes:[]})),/其他位置/);assert.throws(()=>f.repo.save({...f.input(g,n),action:'reset'}),/其他位置/);assert.equal(f.find(f.graph()).name,'第一份');
});
test('stable entity annotations survive source -> installed upgrades, version changes and uninstall',()=>{
 const f=fixture(),g=f.graph(),n=f.find(g);f.repo.save(f.input(g,n,{fields:{name:'笔记中的朋友'},additions:[],changes:[]}));f.items.push({characterId:'qa.friend',name:'朋友桌宠',version:'1.0.0'});f.profiles['qa.friend']={identity:{entityId:'qa.friend'}};let node=f.find(f.graph());assert.equal(node.name,'笔记中的朋友');assert.equal(node.installed,true);f.items[2].version='2.0.0';assert.equal(f.find(f.graph()).name,'笔记中的朋友');f.items.pop();node=f.find(f.graph());assert.equal(node.installed,false);assert.equal(node.name,'笔记中的朋友');
});
test('unchanged original text survives version changes; changed text retains the old edit for review',()=>{
 const f=fixture(),g=f.graph(),n=f.find(g),d=n.original.details[0],c={key:d.editKey,signature:d.editSignature,text:'旧修订',original:{title:d.title,text:d.text}};f.repo.save(f.input(g,n,{fields:{},additions:[],changes:[c]}));f.items[0].version='2.0.0';assert.equal(f.find(f.graph()).details[0].text,'旧修订');f.profiles['qa.one'].relationships[0].attitude='新的包内说法';const fresh=f.graph(),now=f.find(fresh);assert.match(now.details[0].text,/新的包内说法/);assert.equal(fresh.profileReview.length,1);assert.equal(fresh.profileReview[0].entry.changes[0].text,'旧修订');assert.throws(()=>f.repo.save(f.input(fresh,now)),/显式清除/);
 const next=structuredClone(now.profileEdit);delete next.groupId;delete next.nodeId;delete next.anchor;delete next.updatedAt;const updated=now.original.details[0];next.changes.push({key:updated.editKey,signature:updated.editSignature,text:'核对后的修订',original:{title:updated.title,text:updated.text}});f.repo.save(f.input(fresh,now,next));assert.equal(f.find(f.graph()).details[0].text,'核对后的修订');assert.equal(f.graph().profileReview.length,1);
});
test('unknown references never migrate by name and source changes quarantine their annotations',()=>{
 const f=fixture(),g=f.graph(),n=g.nodes.find(n=>!n.entityId);f.repo.save(f.input(g,n,{fields:{name:'未确认者的笔记'},additions:[],changes:[]}));assert.equal(f.find(f.graph()).name,'朋友');f.profiles['qa.one'].identity.summary='来源发生变化';const fresh=f.graph();assert.equal(fresh.nodes.find(x=>x.id===n.id).name,'朋友');assert.equal(fresh.profileReview.length,1);assert.throws(()=>f.repo.save(f.input(fresh,fresh.nodes.find(x=>x.id===n.id))),/待复核/);f.profiles['qa.one'].relationships[1].entityId='qa.confirmed';assert.equal(f.graph().profileReview.length,1);assert.equal(f.graph().nodes.find(n=>n.entityId==='qa.confirmed').name,'朋友');
});
test('same entity across works is isolated; missing people retain recoverable edits and allow explicit cleanup',()=>{
 const f=fixture(),g=f.graph(),n=f.find(g);f.repo.save(f.input(g,n,{fields:{name:'本作品修订'},additions:[],changes:[]}));f.content.groupFor=()=> 'other';assert.ok(f.repo.snapshot('other').graph.nodes.every(n=>!n.userEdited));const missing=f.graph();assert.equal(missing.nodes.length,0);assert.equal(missing.profileReview.length,1);f.repo.save({action:'reset',groupId:'qa',nodeId:n.id,anchor:n.editAnchor,revision:missing.revision});assert.equal(f.graph().profileReview.length,0);
});
test('invalid, forged, oversized and future records cannot mutate settings',()=>{
 const f=fixture(),g=f.graph(),n=f.find(g),base=f.settings.core();for(const patch of [{fields:{name:''},additions:[],changes:[]},{fields:{entityId:'qa.forged'},additions:[],changes:[]},{fields:{aliases:['x','x']},additions:[],changes:[]},{fields:{},additions:[{id:'a',kind:'note',title:'',text:'x'.repeat(6001)}],changes:[]}])assert.throws(()=>f.repo.save(f.input(g,n,patch)));
 const d=n.original.details[0];assert.throws(()=>f.repo.save(f.input(g,n,{fields:{},additions:[],changes:[{key:d.editKey,signature:d.editSignature,text:'私写',original:{title:d.title,text:'伪造原文'}}]})),/原文/);assert.deepEqual(f.settings.core(),base);assert.throws(()=>Profiles.validate({format:Profiles.FORMAT,version:2,entries:[]}));assert.throws(()=>Profiles.validate({format:Profiles.FORMAT,version:1,entries:[null]}));
});
test('real platform settings persist atomically, reject stale writes and preserve invalid files',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-profiles-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs');let repo=new SettingsRepository(root),core=repo.core();core.data.graphProfiles=Profiles.validate();repo.writeCore(core.data,core.revision);repo=new SettingsRepository(root);assert.deepEqual(repo.core().data.graphProfiles,Profiles.validate());assert.throws(()=>repo.writeCore(core.data,core.revision),/其他位置/);const file=path.join(root,'platform-settings.json'),bad={...repo.core().data,graphProfiles:{format:Profiles.FORMAT,version:99,entries:[]}};fs.writeFileSync(file,JSON.stringify(bad));assert.throws(()=>repo.core(),/格式/);assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(bad));
});
