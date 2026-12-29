'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Content}=require('../../dist/runtime/platform/generic-interaction/content.cjs'),D=require('../../dist/runtime/platform/generic-interaction/dialogue.cjs');
const event={kind:'seat',phase:'start',ids:['runtime-1','runtime-2'],roles:[{id:'runtime-1',characterId:'test.upper',name:'上方角色'},{id:'runtime-2',characterId:'test.lower',name:'下方角色'}]};
const role={id:'runtime-1',characterId:'test.upper',name:'上方角色',profile:{traits:[],speech:[],relationships:[]}};
test('interaction rotation state stays bounded across many retired runtime instances',()=>{
 const content=new Content();
 for(let i=0;i<1300;i++){const id=`instance-${i}`,peer=`peer-${i}`;content.choose({...role,id},'upper',{ids:[id,peer],roles:[]});}
 assert.equal(content.counts.size,1024);assert.equal(content.last.size,256);
 const current={...role,id:'instance-1299'},e={ids:[current.id,'peer-1299'],roles:[]};
 assert.equal(content.choose(current,'upper',e).text,'这里挺高。');
});
test('expired interaction cooldowns are removed without releasing live cooldowns',async()=>{
 const {Reactions}=require('../../dist/runtime/platform/generic-interaction/engine.cjs');let now=0;
 const rows=['a','b'].map(id=>({id,name:id,characterId:id,generation:id,revision:0,visible:true,enabled:true,bounds:{x:0,y:0},shape:{x:0,y:0,width:100,height:100},displayId:'1',capabilities:{expressions:['neutral']},profile:{relationships:[]}}));
 const reactions=new Reactions({rows:()=>rows,now:()=>now,present:async()=>({status:'presented'}),clear(){}});
 try{const first=reactions.dispatch({kind:'release',ids:['a','b'],key:'first'});await first.done;now=7999;reactions.tick();assert.equal(reactions.cooldowns.size,1);assert.equal(reactions.dispatch({kind:'release',ids:['a','b'],key:'second'}),null);now=8000;reactions.tick();assert.equal(reactions.cooldowns.size,0);const next=reactions.dispatch({kind:'release',ids:['a','b'],key:'third'});assert.ok(next);await next.done;}finally{reactions.close();}
});
test('vertical pressure cooldown distinguishes swapped roles but suppresses repeated orientation',async()=>{
 const {Reactions}=require('../../dist/runtime/platform/generic-interaction/engine.cjs'),rows=['a','b'].map(id=>({id,name:id,characterId:id,generation:id,revision:0,visible:true,enabled:true,bounds:{x:0,y:0},shape:{x:0,y:0,width:100,height:100},displayId:'1',capabilities:{expressions:['neutral']}}));
 const e=new Reactions({rows:()=>rows,now:()=>0,present:async()=>({status:'presented'}),clear(){}});
 try{const first=e.dispatch({kind:'pressure',ids:['a','b'],key:'a|b'});assert.ok(first);assert.equal((await first.done).status,'completed');const swapped=e.dispatch({kind:'pressure',ids:['b','a'],key:'a|b'});assert.ok(swapped);assert.equal((await swapped.done).status,'completed');assert.equal(e.dispatch({kind:'pressure',ids:['a','b'],key:'a|b'}),null);}finally{e.close();}
});
test('seat release cooldown distinguishes the former upper and lower roles',async()=>{
 const {Reactions}=require('../../dist/runtime/platform/generic-interaction/engine.cjs'),rows=['a','b'].map(id=>({id,name:id,characterId:id,generation:id,revision:0,visible:true,enabled:true,bounds:{x:0,y:0},shape:{x:0,y:0,width:100,height:100},displayId:'1',capabilities:{expressions:['neutral']}}));
 const e=new Reactions({rows:()=>rows,now:()=>0,present:async()=>({status:'presented'}),clear(){}});
 try{const first=e.dispatch({kind:'release',phase:'release',ids:['a','b'],key:'release:first'});assert.ok(first);assert.equal((await first.done).status,'completed');const swapped=e.dispatch({kind:'release',phase:'release',ids:['b','a'],key:'release:second'});assert.ok(swapped);assert.equal((await swapped.done).status,'completed');assert.equal(e.dispatch({kind:'release',phase:'release',ids:['a','b'],key:'release:third'}),null);}finally{e.close();}
});
test('unverified peer matches remain generic',()=>{const candidate={...role,profile:{...role.profile,relationships:[]}};assert.doesNotMatch(new Content().choose(candidate,'upper',event).text,/亲方|您/);assert.match(D.context(candidate,event,'upper').relations[0].relationship,/无已核/);});

test('interaction prompts distinguish seating, vertical pressure and horizontal contact',()=>{
 const seat=D.context(role,event,'upper');assert.match(seat.participants[0].identity,/上方/);assert.match(seat.instruction,/头顶承托/);
 const pressure=D.context(role,{...event,kind:'pressure'},'pressUpper');assert.match(pressure.participants[1].identity,/下方/);assert.match(pressure.instruction,/不假设已经坐/);
 for(const kind of ['push','squeeze']){const result=D.context(role,{...event,kind},'push');assert.deepEqual(result.participants.map(p=>p.identity),['直接参与者一','直接参与者二']);assert.match(result.instruction,/不假设骑乘或上下位置/);assert.doesNotMatch(result.instruction,/骑在头上有/);}
 const release=D.context(role,{...event,kind:'release',phase:'release'},'release');assert.match(release.instruction,/承托解除/);assert.doesNotMatch(release.instruction,/骑在头上有/);
});
test('interaction instructions follow each selected persona without imposing another character',()=>{
 const other={...role,characterId:'test.other',name:'独立角色',profile:{traits:['安静'],speech:[],relationships:[]}};
 const result=D.context(other,event,'upper');assert.equal(result.speaker.id,'test.other');assert.deepEqual(result.speaker.traits,['安静']);
 assert.match(result.instruction,/本人性格和已核实关系/);assert.doesNotMatch(result.instruction,/示例角色|可克制挖苦/);
});
test('expression planner receives the event-specific context as well as its own instruction',async()=>{
 const Expression=require('../../dist/runtime/platform/generic-interaction/expression.cjs');let supplied;
 const response={part:'push',text:'借过一下。',meaning:'横向接触',silent:false,emotion:'neutral'};
 await Expression.generate({role:{...role,capabilities:{expressions:['neutral']}},response,event:{...event,kind:'push'},config:{enabled:true},signal:new AbortController().signal,planner:async args=>{supplied=JSON.parse(args.prepared.messages[0].content);return {segments:[{text:response.text,emotion:'neutral'}]};}});
 assert.match(supplied.instruction,/不假设骑乘或上下位置/);assert.match(supplied.instruction,/判断当前角色本人/);assert.equal(supplied.event.kind,'push');
});
