/* oxlint-disable eslint/no-unused-vars */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {Journal}=require('../dist/runtime/journal.cjs'),{scrubBackups}=require('../dist/runtime/chat-cleanup.cjs');
const {floatingLayout,intersects}=require('../dist/runtime/ui-layout.cjs');
const {Companion,createFixtureState}=require('./fixtures/companion.cts'),S=createFixtureState();
async function root(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bunji-clean-'));t.after(async()=>{if(path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('bunji-clean-'))await fs.rm(dir,{recursive:true,force:true});});return dir;}
const row=(id,kind='chat')=>({id,kind,role:'assistant',text:'中文测试 '+id,time:Date.now()});
test('cleanup serializes with pending writes, preserves other types and legacy migration marker',async t=>{
  const dir=await root(t),j=new Journal(dir);await j.migrate({history:[{role:'user',content:'旧对话'}],events:[]});
  const before=j.append([row('chat'),row('interaction','interaction'),row('event','event')]);
  const clear=j.clearKind('chat');const after=j.append(row('new-chat'));
  await Promise.all([before,clear,after]);const items=(await j.list()).items;
  assert.deepEqual(new Set(items.map(r=>r.id)),new Set(['interaction','event','new-chat']));
  await j.clearKind('chat');await j.migrate({history:[{role:'user',content:'不重新导入'}]});assert.equal((await j.list({kind:'chat'})).items.length,0);
  assert.equal((await new Journal(dir).list()).items.length,2);
});
test('cleanup scrubs regular journal backups and reports malformed logs without dropping unknown text',async t=>{
  const dir=await root(t),j=new Journal(dir);const file=path.join(dir,'legacy.jsonl.bak');await fs.writeFile(file,JSON.stringify(row('backup'))+'\n'+JSON.stringify(row('kept','interaction'))+'\n');
  await j.clearKind('chat');assert.equal(JSON.parse((await fs.readFile(file,'utf8')).trim()).id,'kept');
  const damaged=path.join(dir,'2026-10-30.jsonl');await fs.writeFile(damaged,'not valid JSON\n');await assert.rejects(j.clearKind('chat'));assert.ok(j.error);assert.equal(await fs.readFile(damaged,'utf8'),'not valid JSON\n');
  await fs.writeFile(damaged,JSON.stringify(row('retry'))+'\n');await j.clearKind('chat');assert.equal(j.error,'');assert.equal((await j.list()).items.length,0);
});
test('regular state and companion backups cannot restore cleaned chat or pending messages',async t=>{
  const dir=await root(t),stateFile=path.join(dir,'state.json'),companionFile=path.join(dir,'companion.json');
  const state=S.defaults();state.history=[{role:'user',content:'旧内容'}];S.save(stateFile,state);S.save(stateFile,state);
  const companion={pending:[{id:'old',text:'旧内容'}],memories:[{text:'保留记忆'}],events:[{title:'保留事件'}]};
  for(const file of [companionFile,companionFile+'.bak'])await fs.writeFile(file,JSON.stringify(companion));
  await fs.writeFile(stateFile+'.pre-upgrade',JSON.stringify(state));await scrubBackups(stateFile,companionFile);
  await fs.writeFile(stateFile,'broken');assert.equal(S.load(stateFile).history.length,0);
  for(const file of [companionFile,companionFile+'.bak']){const d=JSON.parse(await fs.readFile(file));assert.deepEqual(d.pending,[]);assert.deepEqual(d.memories,companion.memories);assert.deepEqual(d.events,companion.events);}
  assert.equal(JSON.parse(await fs.readFile(stateFile+'.pre-upgrade')).history.length,1);
});
test('clear pending cancels in-flight extraction without importing old messages or pausing empty queue',async t=>{
  const dir=await root(t),c=new Companion({root:dir,safe:{isEncryptionAvailable:()=>false}});
  c.change(d=>{d.pending=[{id:'old',text:'旧内容',time:Date.now()}];Object.assign(d.routes.memory,{enabled:true,baseUrl:'https://example.test',model:'journal'});d.qqInbox=[{id:'queued',text:'旧私聊',status:'pending'}];d.outbox=[{id:'reply',text:'旧回复',kind:'reply',status:'pending',expires:Date.now()+10000},{id:'event',text:'事件提醒',kind:'event',status:'pending',expires:Date.now()+10000}];});
  await c.command('memory:settings',{allowOnline:true});
  c.job=(_role,run)=>new Promise((resolve,reject)=>setTimeout(()=>reject(Error('cancelled')),30));
  const task=c.extract();c.clearPendingChat();await assert.rejects(task);assert.deepEqual(c.store.data.pending,[]);assert.equal(c.store.data.memoryPaused,false);assert.equal(c.store.data.memories.length,0);
  assert.equal(c.store.data.qqInbox[0].status,'expired');assert.equal(c.store.data.outbox[0].status,'expired');assert.equal(c.store.data.outbox[1].status,'pending');
});
test('clearSessionMemories isolates shared IDs across sessions when keeping or forgetting saved memories',async t=>{
  const dir=await root(t),originA={sessionId:'sA',timelineId:'t1',timelineOrder:1,startedAt:10},originB={sessionId:'sB',timelineId:'t1',timelineOrder:2,startedAt:20};
  const Store=require('../dist/runtime/companion-store.cjs');
  const seed=()=>{
    const c=new Companion({root:dir,safe:{isEncryptionAvailable:()=>false}});
    c.change(d=>{
      d.memories=[];d.pending=[
        {id:'same',text:'A待整理',time:1,origin:originA},
        {id:'same',text:'B待整理',time:2,origin:originB},
        {id:'same',text:'旧无来源待整理',time:3},
      ];
      Store.putMemory(d,{text:'A记忆',origin:originA,sources:['same']});
      Store.putMemory(d,{text:'B记忆',origin:originB,sources:['same']});
    });
    return c;
  };
  const keep=seed();
  keep.clearSessionMemories('sA',['same'],false);
  assert.deepEqual(keep.store.data.pending.map(row=>[row.id,row.origin?.sessionId]),[['same','sB']]);
  assert.deepEqual(keep.store.data.memories.map(row=>row.text),['A记忆','B记忆']);
  keep.stop();await keep.drain();

  const drop=seed();
  drop.clearSessionMemories('sA',['same'],true);
  assert.deepEqual(drop.store.data.pending.map(row=>[row.id,row.origin?.sessionId]),[['same','sB']]);
  assert.deepEqual(drop.store.data.memories.map(row=>row.text),['B记忆']);
  drop.stop();await drop.drain();
});
test('MEM-05: clearPendingChat and clearSessionMemories clear matching pendingRefs and uncollected count',async t=>{
  const dir=await root(t),originA={sessionId:'sA',timelineId:'t1',timelineOrder:1,startedAt:10},originB={sessionId:'sB',timelineId:'t1',timelineOrder:2,startedAt:20};
  const c=new Companion({root:dir,safe:{isEncryptionAvailable:()=>false}});
  c.change(d=>{
    d.pendingRefs=[
      {id:'same',time:1,origin:originA,consent:'t'},
      {id:'same',time:2,origin:originB,consent:'t'},
    ];
    d.pendingUncollected=4;
  });
  c.clearSessionMemories('sA',['same'],false);
  assert.deepEqual(c.store.data.pendingRefs.map(r=>r.origin.sessionId),['sB']);
  assert.equal(c.store.data.pendingUncollected,4);
  c.clearPendingChat();
  assert.deepEqual(c.store.data.pendingRefs,[]);
  assert.equal(c.store.data.pendingUncollected,0);
  c.stop();await c.drain();
});
test('floating windows avoid silhouette and each other across corners, scales and negative monitors',()=>{
  for(const area of [{x:0,y:0,width:1920,height:1040},{x:-1280,y:-180,width:1280,height:900},{x:0,y:0,width:800,height:600}]){
    for(const height of [220,400,540,600])for(const seated of [false,true])for(const edge of ['tl','tr','bl','br','center']){
      const h=Math.min(height,area.height-125),b={x:area.x,y:area.y,width:Math.round(h*1.12),height:h+115};
      const body={x:b.width*.27,y:64+h*(seated?.3:0),width:b.width*.46,height:h*(seated?.7:1)};
      b.x=area.x+(edge.includes('r')?area.width-body.x-body.width:edge==='center'?area.width/2-b.width/2:-body.x);
      b.y=area.y+(edge.includes('b')?area.height-body.y-body.height:edge==='center'?(area.height-b.height)/2:-body.y);
      const layout=floatingLayout(b,null,area,{body,speechHeight:240,composerHeight:142});assert.ok(!layout.crowded,JSON.stringify({area,height,seated,edge}));
      const figure={...body,x:b.x+body.x+layout.petShift.x,y:b.y+body.y+layout.petShift.y},rects=[layout.toolbar,layout.composer,layout.speech];
      for(const r of rects){assert.ok(r.x>=area.x&&r.y>=area.y&&r.x+r.width<=area.x+area.width&&r.y+r.height<=area.y+area.height);assert.ok(!intersects(r,figure));}
      for(let i=0;i<rects.length;i++)for(let k=i+1;k<rects.length;k++)assert.ok(!intersects(rects[i],rects[k]));
    }
  }
});
