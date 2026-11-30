// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../../dist/runtime/platform/graph-relation-overrides.cjs'),P=require('../../dist/runtime/platform/graph-profile-overrides.cjs'),V=require('../../dist/runtime/platform/graph-views.cjs'),I=require('../../dist/runtime/platform/series-identities.cjs');
const node=(id,entityId=id)=>({id,entityId,groupId:'qa',name:id,aliases:[],details:[],traits:[],associations:[]});
const graph=()=>({groupId:'qa',nodes:[node('a'),node('b'),node('c')],edges:[{id:'original',source:'a',target:'b',label:'original',sources:['evidence'],claims:[{source:'a',target:'b',text:'A original view'}]}]});
function fixture(){let data={untouched:7},rev=0;return {core:()=>({data:structuredClone(data),revision:rev}),writeCore:(next,old)=>{assert.equal(old,rev);R.validate(next.graphRelations);data=structuredClone(next);rev++;}};}
const input=(action='relation-save',a='a',b='b')=>({action,a,b,patch:{label:'同事',attitudes:['A trusts B','B avoids A'],notes:'local',spoiler:false}});
test('directional local attitudes survive reversed endpoints, reload and reset; originals remain',()=>{
 const s=fixture();R.save(s,graph(),input());assert.equal(s.core().data.untouched,7);const out=R.apply(graph(),s.core().data.graphRelations);
 assert.equal(out.edges[0].attitudes.a,'A trusts B');assert.equal(out.edges[0].attitudes.b,'B avoids A');assert.equal(out.edges[0].claims[0].text,'A original view');assert.deepEqual(out.edges[0].sources,['evidence']);
 const reverse=input('relation-save','b','a');reverse.patch.attitudes=['A updated','B updated'];R.save(s,graph(),reverse);assert.deepEqual(s.core().data.graphRelations.entries[0].attitudes,['A updated','B updated']);
 R.save(s,graph(),input('relation-reset'));assert.equal(R.apply(graph(),s.core().data.graphRelations).edges[0].label,'original');
});
test('pair without authored edge can be created and removed without adding people',()=>{
 const s=fixture();R.save(s,graph(),input('relation-save','a','c'));const out=R.apply(graph(),s.core().data.graphRelations);assert.equal(out.nodes.length,3);assert.equal(out.edges.length,2);assert.equal(out.edges[1].localOnly,true);assert.deepEqual(out.edges[1].sources,[]);
 R.save(s,graph(),input('relation-reset','a','c'));assert.equal(R.apply(graph(),s.core().data.graphRelations).edges.length,1);
});
test('missing direction remains empty, never inferred from opposite view',()=>{
 const s=fixture(),i=input();i.patch.attitudes=['Trust',''];R.save(s,graph(),i);assert.equal(R.apply(graph(),s.core().data.graphRelations).edges[0].attitudes.b,'');
});
test('hidden local data cannot be read, overwritten or reset without spoiler consent',()=>{
 const s=fixture(),i=input();i.patch.spoiler=true;R.save(s,graph(),i);const out=R.apply(graph(),s.core().data.graphRelations,{spoilers:false});assert.equal(out.hiddenLocalRelations,1);assert.equal(out.edges[0].hiddenLocal,true);assert.ok(!JSON.stringify(out).includes('B avoids A'));
 assert.throws(()=>R.save(s,graph(),input(),{spoilers:false}),/剧透/);assert.throws(()=>R.save(s,graph(),input('relation-reset'),{spoilers:false}),/剧透/);assert.equal(s.core().data.graphRelations.entries[0].attitudes[1],'B avoids A');
});
test('self, foreign person, spoofed sources and invalid fields are rejected',()=>{
 const s=fixture();for(const i of [input('relation-save','a','a'),input('relation-save','a','other')])assert.throws(()=>R.save(s,graph(),i));
 for(const patch of [{...input().patch,sources:['spoof']},{...input().patch,label:''},{...input().patch,attitudes:['x']},{...input().patch,label:'x'.repeat(121)}])assert.throws(()=>R.save(s,graph(),{...input(),patch}));
 const i=input();i.patch.spoiler=true;assert.throws(()=>R.save(s,graph(),i,{spoilers:false}));
});
test('changed unknown identity keeps old entries for review instead of silently reusing them',()=>{
 const s=fixture(),g=graph();g.nodes[0].entityId=null;g.nodes[0].associations=[{characterId:'qa',relationId:'a',sourceHash:'old'}];R.save(s,g,input());const changed=graph();changed.nodes[0].entityId=null;changed.nodes[0].associations=[{characterId:'qa',relationId:'a',sourceHash:'new'}];const out=R.apply(changed,s.core().data.graphRelations);assert.equal(out.relationReview.length,1);assert.equal(out.edges[0].label,'original');assert.throws(()=>R.save(s,changed,input()),/身份/);
});
test('quarantined relation is recoverable and explicit cleanup checks anchors and spoiler consent',()=>{
 const s=fixture(),g=graph();g.nodes[0].entityId=null;g.nodes[0].associations=[{sourceHash:'old'}];R.save(s,g,input());const changed=graph();changed.nodes.shift();const out=R.apply(changed,s.core().data.graphRelations),r=out.relationReview[0];assert.equal(r.entry.attitudes[1],'B avoids A');assert.equal(R.apply(graph(),s.core().data.graphRelations,{spoilers:false}).relationReview.length,0);
 const cleanup={action:'relation-discard-review',a:r.a,b:r.b,anchors:r.entry.anchors};assert.throws(()=>R.save(s,changed,cleanup,{spoilers:false}));assert.throws(()=>R.save(s,changed,{...cleanup,anchors:[]}));R.save(s,changed,cleanup);assert.equal(s.core().data.graphRelations.entries.length,0);
});
test('repository rejects stale pair edits and resets after another writer; disk reload keeps both directions',t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs'),{RelationshipGraph}=require('../../dist/runtime/platform/relationship-graph.cjs');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-relations-'));t.after(()=>{const resolved=fs.realpathSync(root);assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('graph-relations-'));fs.rmSync(resolved,{recursive:true,force:true});});
 const library={view:()=>({items:[{characterId:'qa.a',name:'A',version:'1.0.0'}]}),resolve:()=>({manifest:{presentation:{}},read:k=>k==='profile'?{identity:{entityId:'qa.a'},relationships:[{id:'b',entityId:'qa.b',name:'B',role:'original'}]}:{}})};
 const settings=new SettingsRepository(root),content={settings,groups:()=>({groups:[{id:'qa',name:'QA'}]}),groupFor:()=> 'qa'},repo=new RelationshipGraph({library,content,readAvatar:()=>null}),g=repo.snapshot('qa').graph,[a,b]=g.nodes.map(n=>n.id).sort(),save={...input('relation-save',a,b),groupId:'qa',revision:g.revision};repo.save(save);assert.throws(()=>repo.save(save),/改变/);assert.throws(()=>repo.save({...save,action:'relation-reset'}),/改变/);
 const disk=new SettingsRepository(root);assert.deepEqual(disk.core().data.graphRelations.entries[0].attitudes,save.patch.attitudes);assert.equal(repo.snapshot('qa').graph.edges[0].label,'同事');
});
test('display names never determine identity or cross-group pair key',()=>{
 const s=fixture(),g=graph();R.save(s,g,input());g.nodes.forEach(n=>n.name='same');assert.equal(R.apply(g,s.core().data.graphRelations).edges[0].userEdited,true);assert.notEqual(R.key('one','a','b'),R.key('two','a','b'));
});
test('president aliases refer to one person and Buchi stays separate in real corpus',()=>{
 assert.equal(I.canonical('example-work.shishido'),'example-work.president');assert.equal(I.name('example-work.shishido'),'狮子堂（社长）');assert.equal(I.name('example-work.buchi'),'斑');assert.ok(I.aliases('example-work.president').includes('社长'));
 const canon=require('../../assets/series-canon/example-work/index.json');assert.ok(!canon.people.some(p=>p.id==='example-work.shishido'));assert.equal(canon.people.find(p=>p.id==='example-work.president').aliases[0],'シシドウ');assert.equal(canon.people.find(p=>p.id==='example-work.buchi').aliases[0],'ブチ');
});
test('legacy annotations migrate exact anchor only and preserve collisions',()=>{
 const old='entity:example-work:example-work.shishido',next='entity:example-work:example-work.president';
 const row={groupId:'example-work',nodeId:old,anchor:I.hash(['entity','example-work','example-work.shishido']),fields:{role:'personal'},additions:[],changes:[],updatedAt:1};const value={format:P.FORMAT,version:1,entries:[row]};
 assert.equal(P.validate(value).entries[0].nodeId,next);assert.equal(value.entries[0].nodeId,old);assert.equal(P.validate({...value,entries:[row,{...row,nodeId:next,anchor:I.hash(['entity','example-work','example-work.president'])}]}).entries[0].nodeId,old);
});
test('legacy view migrates selection and coordinates, retaining conflicting coordinates',()=>{
 const old='entity:example-work:example-work.shishido',next='entity:example-work:example-work.president';const v={groupId:'example-work',selected:old,positions:{[old]:{point:[1,2],fixed:true}},spatial:{positions:{[old]:[3,4,5]}}};
 V.migrate(v);assert.equal(v.selected,next);assert.deepEqual(v.positions[next].point,[1,2]);assert.deepEqual(v.spatial.positions[next],[3,4,5]);
 v.positions[old]={point:[8,9],fixed:false};V.migrate(v);assert.deepEqual(v.positions[old].point,[8,9]);assert.deepEqual(v.positions[next].point,[1,2]);assert.equal(V.warnings(v).length,1);
});
