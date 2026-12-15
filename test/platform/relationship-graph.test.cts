// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {RelationshipGraph,validate,LIMITS}=require('../../dist/runtime/platform/relationship-graph.cjs');
const {createGraphService}=require('../../dist/runtime/plugins/relationship-graph-runtime.cjs');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
function fixture(){
 const items=[{characterId:'test.one',name:'同名',version:'1.0.0',packageVersion:'1.0.0'},{characterId:'test.two',name:'同名',version:'1.0.0',packageVersion:'1.0.0'}];
 const profiles={'test.one':{identity:{summary:'第一作品的角色',sourceIds:['one']},traits:['安静'],relationships:[{id:'friend',name:'未安装人物',role:'旧识',attitude:'仅此条声明',sourceIds:['friend'],requiresGroups:['route-a']}],canonFacts:[{id:'past',subject:'friend',text:'既有经历',sourceIds:['fact']}],worldview:[{id:'city',topic:'港城',fact:'已收录的城市设定'}]},'test.two':{identity:{summary:'第二作品的角色'},relationships:[]}};
 const library={view:()=>({items,activeId:null}),resolve(id){return {manifest:{presentation:{}},read(key){return key==='profile'?profiles[id]:key==='facts'?{evidence:{one:{actor:'角色',zhHans:'第一份证据原文'}}}:key==='dialogue'?{lines:[]}:undefined;}};}};
 const content={groups:()=>({groups:[{id:'g1',name:'第一作品'},{id:'g2',name:'第二作品'},{id:'empty',name:'空分类'}]}),groupFor:id=>id==='test.two'?'g2':'g1'};
 return {items,profiles,library,content,repo:new RelationshipGraph({library,content,readAvatar:()=>null})};
}
test('classification contains uninstalled people, preserves conditions and isolates equal names',()=>{
 const f=fixture(),a=f.repo.snapshot('g1').graph,b=f.repo.snapshot('g2').graph;
 assert.equal(a.nodes.length,2);assert.equal(a.nodes[1].installed,false);assert.deepEqual(a.edges[0].conditions,['route-a']);assert.equal(b.nodes.length,1);assert.notEqual(a.nodes[0].id,b.nodes[0].id);assert.equal(b.edges.length,0);assert.equal(f.repo.snapshot('empty').graph.nodes.length,0);
});
test('collection and character claims merge by entity while preserving each authored direction',()=>{
 const f=fixture();
 f.profiles['test.one'].relationships[0].entityId='test.friend';
 f.library.collectionRelations=()=>({hash:'collection-v1',name:'第一作品',version:'1',members:[],
  nodes:[{id:'role',entityId:'test.one',name:'集合中的角色'},{id:'friend',entityId:'test.friend',name:'未安装人物'}],
  edges:[{id:'intro',source:'friend',target:'role',label:'同行',text:'一起出发'}],sources:{}});
 const graph=f.repo.snapshot('g1').graph;
 assert.equal(graph.nodes.length,2);
 assert.equal(graph.edges.length,1);
 assert.equal(graph.edges[0].claims.length,2);
 assert.equal(graph.edges[0].attitudes['entity:g1:test.one'],'仅此条声明');
 assert.equal(graph.edges[0].attitudes['entity:g1:test.friend'],'一起出发');
});
test('installed character display names are projected separately from graph identity and original text',()=>{
 const f=fixture(),resolve=f.library.resolve;f.library.resolve=id=>{const pack=resolve(id);if(id==='test.one')pack.manifest.presentation.localized={en:{name:'Companion'},'zh-TW':{name:'夥伴'}};return pack;};
 const graph=f.repo.snapshot('g1').graph,node=graph.nodes.find(item=>item.characterId==='test.one');
 assert.equal(node.name,'同名');assert.deepEqual(node.localizedNames,{en:'Companion','zh-TW':'夥伴'});assert.equal(node.original.name,'同名');
 assert.ok(graph.edges.some(edge=>edge.source===node.id));assert.equal(f.items[0].name,'同名');
});
test('a missing original corpus keeps package people and spoiler filtering available',t=>{
 const canon=require('../../dist/runtime/platform/series-canon.cjs');
 t.mock.method(canon,'project',()=>{throw Object.assign(Error('missing corpus'),{code:'ENOENT'});});
 const {library,content}=fixture();
 content.groups=()=>({groups:[{id:'example-work',name:'示例作品'}]});
 content.groupFor=()=>'example-work';
 const repo=new RelationshipGraph({library,content,readAvatar:()=>null});
 const safe=repo.snapshot('example-work',{canon:true,spoilers:false}).graph;
 const full=repo.snapshot('example-work',{canon:true,spoilers:true}).graph;
 assert.equal(safe.nodes.length,2);
 assert.ok(safe.nodes.every(node=>node.installed&&node.details.length===0));
 assert.ok(safe.nodes.every(node=>node.roleUiKey==='已安装角色'));
 assert.ok(full.nodes.some(node=>node.details.length>0));
 assert.ok(full.nodes.every(node=>node.roleUiKey===undefined));
 assert.match(safe.warnings[0],/角色包内/);
});
test('same-name references within one pack remain separate; stable projection does not write settings',()=>{
 const f=fixture();f.profiles['test.one'].relationships.push({id:'second',name:'未安装人物',role:'另一人'});const a=f.repo.snapshot('g1').graph,b=f.repo.snapshot('g1').graph;
 assert.equal(a.nodes.length,3);assert.notEqual(a.nodes[1].id,a.nodes[2].id);assert.equal(a.revision,b.revision);f.profiles['test.one'].traits.push('新资料');assert.notEqual(a.revision,f.repo.snapshot('g1').graph.revision);
});
test('sources expose existing excerpts and explicitly identify missing originals or package-only claims',()=>{
 const {repo}=fixture(),snap=repo.snapshot('g1'),refs=snap.graph.nodes[0].details;
 assert.equal(snap.evidence(refs[0].sources[0]).text,'第一份证据原文');assert.match(snap.evidence(refs[1].sources[0]).text,/未声明逐条原文/);assert.match(snap.evidence(snap.graph.edges[0].sources[0]).text,/未收录/);assert.throws(()=>snap.evidence('foreign-source'),/不属于/);
});
test('explicit foreign identities and duplicate reference IDs are rejected',()=>{
 const f=fixture();f.profiles['test.one'].relationships[0].characterId='test.two';assert.throws(()=>f.repo.snapshot('g1'),/跨作品/);delete f.profiles['test.one'].relationships[0].characterId;f.profiles['test.one'].relationships.push({...f.profiles['test.one'].relationships[0]});assert.throws(()=>f.repo.snapshot('g1'),/重复/);
});
test('deterministic version selection honors the active version; versions do not silently merge',()=>{
 const f=fixture();f.items.push({...f.items[0],version:'2.0.0',packageVersion:'2.0.0'});assert.equal(f.repo.snapshot('g1').graph.nodes[0].version,'2.0.0');f.library.view=()=>({items:f.items,activeId:'test.one',activeVersion:'1.0.0'});assert.equal(f.repo.snapshot('g1').graph.nodes[0].version,'1.0.0');
});
test('reviewed ExampleCharacter lateral relation keeps uncertainty, and unrelated claims do not create links',()=>{
 const f=fixture();f.items[0].characterId='example-work.bunji';const p=f.profiles['test.one'];f.profiles['example-work.bunji']=p;p.relationships=[{id:'kumade',name:'示例角色C',role:'原有关系'},{id:'sasakichi',name:'笹吉',role:'原有关系'}];p.canonFacts=[{id:'sasakichi-history',subject:'sasakichi',text:'示例角色说他好像是亲方发小，不是示例角色发小。',sourceIds:['fact']}];
 const graph=f.repo.snapshot('g1').graph;assert.equal(graph.edges.length,3);assert.equal(graph.edges[2].uncertain,true);assert.match(graph.edges[2].label,/未确证/);p.canonFacts=[];assert.equal(f.repo.snapshot('g1').graph.edges.length,2);
});
test('failed pack read preserves its installed node without leaking exceptions or blocking other groups',()=>{
 const f=fixture();f.library.resolve=()=>{throw Error('private path must not be returned');};const g=f.repo.snapshot('g1').graph;assert.equal(g.nodes.length,1);assert.equal(g.warnings.length,1);assert.ok(!JSON.stringify(g).includes('private path'));assert.throws(()=>f.repo.snapshot('unknown'),/不存在/);
});
test('normalized contract rejects cross-group nodes, dangling edges, absent evidence and oversized maps',()=>{
 const f=fixture(),base=f.repo.snapshot('g1').graph;for(const change of [g=>g.formatVersion=2,g=>g.nodes[0].groupId='g2',g=>g.edges[0].target='missing',g=>g.edges[0].sources=['missing'],g=>g.nodes=Array(LIMITS.nodes+1).fill(g.nodes[0])]){const g=structuredClone(base);change(g);assert.throws(()=>validate(g));}
});
test('opening a new platform route invalidates the previous graph session',async()=>{
 const f=fixture(),service=createGraphService({repository:f.repo}),target={groupId:'g1',nodeId:'entity:g1:test.one'};
 const first=service.open(target);
 assert.deepEqual(first.target,target);
 assert.equal((await service.read('initialize',{session:first.session})).groups.length,3);
 await service.read('group',{session:first.session,groupId:'g1'});
 const second=service.open();
 assert.notEqual(second.session,first.session);
 await assert.rejects(service.read('initialize',{session:first.session}),/会话已改变/);
 assert.throws(()=>service.write({session:first.session,groupId:'g1',action:'view-save'}),/上下文已改变/);
 assert.equal((await service.read('group',{session:second.session,groupId:'g1'})).nodes.length,2);
 service.close();
 await assert.rejects(service.read('initialize',{session:second.session}),/停用/);
});
test('out-of-order group reads cannot replace the newer selection',async()=>{
 const f=fixture();let release;const repository={groups:()=>f.repo.groups(),snapshot:id=>id==='g1'?new Promise(r=>release=()=>r(f.repo.snapshot(id))):f.repo.snapshot(id)};
 const service=createGraphService({repository});const {session}=service.open(),slow=service.read('group',{session,groupId:'g1'});const fast=await service.read('group',{session,groupId:'g2'});release();await assert.rejects(slow,/选择已改变/);assert.equal(fast.groupId,'g2');await service.close();
});
test('profile write requires the current session, classification and revision',async()=>{
 const f=fixture(),writes=[],repository={groups:()=>f.repo.groups(),snapshot:g=>f.repo.snapshot(g),save:input=>{writes.push(input);return {ok:true};}},service=createGraphService({repository});
 const {session}=service.open(),g=await service.read('group',{session,groupId:'g1'}),input={session,groupId:'g1',revision:g.revision,action:'save',nodeId:g.nodes[0].id};
 for(const change of [{session:'old'},{groupId:'g2'},{revision:'old'}])assert.throws(()=>service.write({...input,...change}),/改变/);
 await assert.rejects(service.read('save',input),/不支持/);
 assert.deepEqual(service.write(input),{ok:true});assert.equal(writes.length,1);
 service.close();assert.throws(()=>service.write(input),/停用/);
});
test('pending source read cannot deliver after plugin close',async()=>{
 const f=fixture();let release;const snap=f.repo.snapshot('g1');const repository={groups:()=>[],snapshot:()=>({graph:snap.graph,evidence:()=>new Promise(r=>release=r)})};
 const service=createGraphService({repository});const {session}=service.open();await service.read('group',{session,groupId:'g1'});const pending=service.read('evidence',{session,groupId:'g1',revision:snap.graph.revision,id:'any'});await new Promise(r=>setImmediate(r));await service.close();release({text:'late'});await assert.rejects(pending,/停用|改变/);
});
test('the platform can commit the active view before revoking the plugin',async()=>{
 const f=fixture(),abort=new AbortController(),saved=[];
 const view={groupId:'g1',positions:{},viewport:null,spatial:null,selected:null,flat:false,spoilers:false};
 const repository={groups:()=>f.repo.groups(),snapshot:id=>f.repo.snapshot(id),saveView:(id,value)=>saved.push({id,value})};
 const service=createGraphService({repository,signal:abort.signal});const {session}=service.open();
 await service.read('group',{session,groupId:'g1'});
 service.write({session,action:'view-save',groupId:'g1',value:view});
 abort.abort();service.close();
 assert.deepEqual(saved,[{id:'g1',value:view}]);
 assert.throws(()=>service.write({session,action:'view-save',groupId:'g1',value:view}),/停用/);
});
test('trusted plugin owns graph capability and navigation, disable revokes access and reenable replaces owner',async()=>{
 const f=fixture();let data={},revision=0;const repository={core:()=>({data:structuredClone(data),revision}),writeCore(next,r){assert.equal(r,revision);data=next;revision++;}};
 const base={id:'base.library',name:'lib',version:'1.0.0',apiVersion:1,scope:'platform',capabilities:['library.service'],create:({registerLibrary})=>({start(){registerLibrary({library:f.library,content:f.content,view:()=>({items:f.items}),resolve:()=>({})});},stop(){},dispose(){}})};
 const plugin=require('../../dist/runtime/plugins/relationship-graph.cjs')(),host=new PluginHost({repository,plugins:[base,plugin]});await host.ready;const original=host.get('graph.readonly','graph');assert.ok(original);assert.ok(host.ui().items.some(i=>i.page==='graph'));await original.open();
 const ui=host.ui();await host.toggle(plugin.id,false,host.view().revision);assert.equal(host.get('graph.readonly','graph'),null);assert.deepEqual(host.ui().items,[]);assert.throws(()=>original.open(),/停用/);
 await host.toggle(plugin.id,true,host.view().revision);assert.notEqual(host.get('graph.readonly','graph'),original);assert.throws(()=>require('../../dist/runtime/platform/ui-contributions.cjs').assertRevision(host.ui(),ui.revision),/改变/);await host.dispose();
});

test('selection in flight blocks old sources, pages and edits and restores access after failure',async()=>{
 const f=fixture(),snap=f.repo.snapshot('g1');let calls=0,releaseSource,rejectGroup;
 const repository={groups:()=>[],snapshot:()=>{calls++;if(calls===2)return new Promise(r=>releaseSource=()=>r(snap));if(calls===3)return new Promise((r,j)=>rejectGroup=j);return snap;},save:()=>true,saveView:()=>true};
 const service=createGraphService({repository});const {session}=service.open(),g=await service.read('group',{session,groupId:'g1',spoilers:true});const input={session,groupId:'g1',revision:g.revision,id:Object.keys(g.sources)[0]};
 const source=service.read('evidence',input),switching=service.read('group',{session,groupId:'g2'});await assert.rejects(service.read('evidence',input),/改变/);await assert.rejects(service.read('canon-page',{...input,entityId:'x'}),/改变|剧透/);assert.throws(()=>service.write({...input,action:'save'}),/改变/);releaseSource();await assert.rejects(source,/改变/);rejectGroup(Error('load failed'));await assert.rejects(switching,/load failed/);assert.ok(await service.read('evidence',input));await service.close();
});
test('source result cannot arrive after selection changes during evidence resolution',async()=>{
 const f=fixture(),snap=f.repo.snapshot('g1');let release;const repository={groups:()=>[],snapshot:id=>id==='g1'?{graph:snap.graph,evidence:()=>new Promise(r=>release=r)}:f.repo.snapshot(id)};
 const service=createGraphService({repository});const {session}=service.open(),g=await service.read('group',{session,groupId:'g1',spoilers:true});const pending=service.read('evidence',{session,groupId:'g1',revision:g.revision,id:'any'});await new Promise(r=>setImmediate(r));await service.read('group',{session,groupId:'g2'});release({text:'late'});await assert.rejects(pending,/改变/);await service.close();
});
test('older selection completion cannot unblock a newer pending selection',async()=>{
 const f=fixture();let releases=[];const repository={groups:()=>[],snapshot:id=>id==='g1'?f.repo.snapshot(id):new Promise(r=>releases.push(()=>r(f.repo.snapshot(id))))};const service=createGraphService({repository});const {session}=service.open(),g=await service.read('group',{session,groupId:'g1'});const a=service.read('group',{session,groupId:'g2'}),b=service.read('group',{session,groupId:'g2'});releases[0]();await assert.rejects(a,/改变/);await assert.rejects(service.read('evidence',{session,groupId:'g1',revision:g.revision,id:'any'}),/改变/);releases[1]();await b;await service.close();
});

test('spoiler page is unavailable while disabling spoilers is pending',async t=>{
 const page=t.mock.method(require('../../dist/runtime/platform/series-canon.cjs'),'page',()=>({items:[]}));
 let release;const snap={graph:{groupId:'example-work',revision:'r',canon:{spoilers:true},nodes:[{entityId:'example-work.bunji'}]},evidence:()=>({})};let count=0;const repository={groups:()=>[],snapshot:()=>++count===1?snap:new Promise(r=>release=()=>r(snap))};const service=createGraphService({repository});const {session}=service.open();await service.read('group',{session,groupId:'example-work',spoilers:true});const input={session,groupId:'example-work',revision:'r',entityId:'example-work.bunji',offset:0};assert.deepEqual(await service.read('canon-page',input),{items:[]});const switching=service.read('group',{session,groupId:'example-work',spoilers:false});await assert.rejects(service.read('canon-page',input),/剧透/);release();await switching;await assert.rejects(service.read('canon-page',input),/剧透/);assert.equal(page.mock.callCount(),1);await service.close();
});
