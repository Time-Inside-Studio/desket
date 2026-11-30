// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createArchive,createLibraryArchive,createProjection}=require('../dist/runtime/character-archive.cjs');
const {CharacterPack}=require('../dist/runtime/character-pack.cjs');
const {RelationshipGraph}=require('../dist/runtime/platform/relationship-graph.cjs');
const shell={openPath:async()=>'',showItemInFolder:()=>{}};
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'character-archive-'));t.after(()=>{assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true});});
  const image=path.join(root,'image.png');fs.writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
  const folder=path.join(root,'package');require('../tools/create-character-pack.cts').createStaticPack({root:folder,image,characterId:'test.archive',name:'新角色'});
  const write=(name,value)=>fs.writeFileSync(path.join(folder,name+'.json'),JSON.stringify(value));
  const manifest=JSON.parse(fs.readFileSync(path.join(folder,'character-pack.json'))),profile=JSON.parse(fs.readFileSync(path.join(folder,'profile.json')));
  Object.assign(profile,{identity:{entityId:'test.archive',summary:'原始身份'},traits:['原始性格'],canonFacts:[{id:'f1',subject:'self',text:'原始事实',sourceIds:['source:1']}],relationships:Array.from({length:7},(_,i)=>({id:'friend-'+i,name:'朋友'+i,role:'旧识',attitude:'相互认识'}))});write('profile',profile);
  let core={};let revision=0;
  const settings={liveRoles:new Map(),core:()=>({data:structuredClone(core),revision}),writeCore:(data,expected)=>{assert.equal(expected,revision);core=structuredClone(data);revision++;}};
  const items=[{characterId:'test.archive',version:manifest.packageVersion,packageVersion:manifest.packageVersion,name:'新角色'}];
  const library={view:()=>({items}),resolve:(id,version)=>{if(!items.some(r=>r.characterId===id&&r.version===version))throw Error('版本失效');return new CharacterPack(folder);}};
  const content={settings,groups:()=>({groups:[{id:'test',name:'测试作品'}]}),groupFor:()=> 'test'};
  return {root,folder,profile,manifest,write,items,library,content,settings,request:createLibraryArchive({library,content,shell}),input:{characterId:'test.archive',version:manifest.packageVersion}};
}
test('new role gets archive capability without documents and reading never creates role data',async t=>{
  const f=fixture(t),pack=f.library.resolve(f.input.characterId,f.input.version),before=fs.readdirSync(f.root);
  assert.deepEqual(pack.summary().features,{archive:true,archiveDocuments:false});const data=await f.request('catalog',f.input);
  assert.equal(data.ok,true);assert.equal(data.relationships.length,7);assert.equal(data.files.length,0);assert.ok(data.effective);assert.deepEqual(fs.readdirSync(f.root),before);assert.deepEqual(f.settings.core().data,{});assert.equal(f.settings.liveRoles.size,0);
});
test('personal graph edits and hidden facts are shared while package original stays intact',async t=>{
  const f=fixture(t),repo=new RelationshipGraph({library:f.library,content:f.content,readAvatar:()=>null}),graph=repo.snapshot('test',{canon:true,spoilers:true}).graph,n=graph.nodes.find(n=>n.characterId==='test.archive'),fact=n.original.details.find(d=>d.id.endsWith(':fact-f1'));
  repo.save({action:'save',groupId:'test',nodeId:n.id,anchor:n.editAnchor,revision:graph.revision,patch:{fields:{name:'个人名字'},additions:[{id:'note1',kind:'note',title:'个人笔记',text:'共用笔记'}],changes:[{key:fact.editKey,signature:fact.editSignature,hidden:true,original:{title:fact.title,text:fact.text}}]}},{canon:true,spoilers:true});
  const data=await f.request('catalog',f.input);assert.equal(data.identity.name,'新角色');assert.equal(data.effective.name,'个人名字');assert.ok(data.effective.details.some(d=>d.text==='共用笔记'));assert.ok(!data.effective.details.some(d=>d.id.endsWith(':fact-f1')));assert.equal(data.facts[0].text,'原始事实');assert.equal(f.library.resolve(f.input.characterId,f.input.version).read('profile').name,f.profile.name);
});
test('selected archive version overrides graph default version without changing running selections',t=>{
  const f=fixture(t);f.items.push({...f.items[0],version:'9.0.0',packageVersion:'9.0.0'});
  const result=createProjection({...f,characterId:f.input.characterId,version:f.input.version});assert.equal(result.data.version,f.input.version);assert.ok(result.data.details.some(d=>d.id.includes('@'+f.input.version+':')));assert.equal(f.settings.liveRoles.size,0);
});
test('revision prevents stale document reads, malformed inputs and invalid installed versions',async t=>{
  const f=fixture(t),data=await f.request('catalog',f.input);f.write('profile',{...f.profile,traits:['更新性格']});
  assert.match((await f.request('search',{...f.input,id:'身份',revision:data.revision})).error,/变化/);assert.match((await f.request('search',{...f.input,id:'x'.repeat(101)})).error,/过长/);
  assert.match((await f.request('document',{...f.input,id:'../package.json'})).error,/无效/);assert.match((await f.request('evidence',{...f.input,id:'__proto__'})).error,/未收录/);await assert.rejects(()=>f.request('catalog',{...f.input,version:'bad'}),/失效/);
});
test('TXT and bounded documents, invalid paths and conflicting facts degrade explicitly',async t=>{
  const f=fixture(t);Object.assign(f.manifest.entrypoints,{archive:'archive.json',facts:'facts.json'});f.write('character-pack',f.manifest);
  f.write('archive',{files:[{id:'text',file:'note.txt',relative:'note.txt',title:'本地文档'},{id:'large',file:'large.txt',relative:'large.txt',title:'大文件'},{id:'escape',file:'../image.png',relative:'../image.png',title:'越界文件'}]});
  fs.writeFileSync(path.join(f.folder,'note.txt'),'<script>unsafe()</script>\n正文词');fs.writeFileSync(path.join(f.folder,'large.txt'),'x'.repeat(2*1024*1024+1));f.write('facts',{facts:[{id:'fresh',text:'新事实'}],evidence:{'source:1':{actor:'新角色',zhHans:'原文'}}});
  const reader=createArchive({pack:new CharacterPack(f.folder),shell}),data=await reader.read('catalog');assert.equal(data.facts[0].id,'fresh');assert.ok(data.warnings.some(w=>w.includes('冲突')));assert.match((await reader.read('document','text')).text,/<script>/);assert.match((await reader.read('document','large')).error,/过大/);assert.ok((await reader.read('document','escape')).error);assert.ok((await reader.open('escape','open')).error);assert.deepEqual((await reader.read('search','正文词')).ids,['text']);assert.equal((await reader.read('evidence','source:1')).row.zhHans,'原文');
});
