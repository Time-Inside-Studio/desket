// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Authored adaptations. Original quotations are kept separately with source IDs.
const banks={
 bunji:{upper:['别乱动。','你也有安静的时候啊。','坐稳了就别折腾。'],lower:['喂，干什么。','差不多得了。','……还不下来？'],pressUpper:['别晃。','行了，别乱动。'],pressLower:['喂，别往下压。','差不多了，下来。'],release:['行了。','站稳。'],push:['借过一下。','往旁边一点。'],pushed:['喂，看着点。','碰到人了。'],squeeze:['没地方了，别再挤。','停一下，到边上了。'],observer:['你们两个，差不多了。','闹完了就下来。','小心点，别摔了。']},
 tojiro:{upper:['嘿，这回知道谁在上面了吧！','哈，这下老实了吧！','喂，站稳点！'],lower:['喂！谁让你坐上来的！','少得意，快下来！','切，别以为这样就算你赢！'],pressUpper:['嘿，别乱晃！','怎么，不服气？'],pressLower:['喂！别得寸进尺！','够了，给我下来！'],release:['切，下次可没这么容易！','站稳了，笨蛋！'],push:['喂，借过！','往旁边挪点！'],pushed:['喂！挤什么！','看着点，碰到我了！'],squeeze:['到头了，别推了！','没地方了，笨蛋！'],observer:['哈！你也有今天！','喂，别往这边倒！','闹够了没？']},
 kumade:{upper:['站稳了，我坐一会儿。','哦，这里倒挺高。','别急，坐稳再说。'],lower:['哦，坐上来了啊。','别乱晃，先坐稳。','还真坐到我头上来了。'],pressUpper:['别晃，压着你了。','好，慢一点。'],pressLower:['行了，别再往下压。','坐稳就好，别使劲。'],release:['好了，慢慢下来。','都站稳了吧。'],push:['让一让，借个地方。','慢一点，前面有人。'],pushed:['哦，碰着了。','别急，慢慢挪。'],squeeze:['到边上了，先停。','挤不动了，往回一点。'],observer:['你俩又闹起来了。','悠着点，别摔下来。','好了，给旁边留点地方。']}
};
const generic={upper:['坐稳了。','这里挺高。'],lower:['先下来吧。','别乱动。'],pressUpper:['慢一点。'],pressLower:['别再压了。'],release:['站稳了。'],push:['借过一下。'],pushed:['碰到我了。'],contact:['碰到了，慢一点。'],squeeze:['没地方了，先停。'],observer:['小心一点。','给旁边留点地方。']};
// Remaining seated is distinct from applying new pressure.
const holds={
 bunji:{holdUpper:['还挺稳的。','我坐一会儿。'],holdLower:['还没坐够？','别晃就行。']},
 tojiro:{holdUpper:['嘿，坐得挺稳！','你可别乱晃！'],holdLower:['喂，还不下来！','差不多该下来了吧！']},
 kumade:{holdUpper:['嗯，还坐得住。','再待一会儿。'],holdLower:['坐稳了就好。','别待太久啊。']},
 generic:{holdUpper:['先这样坐一会儿。'],holdLower:['坐稳就好。']}
};
// Newly written adaptations for after support ends, distinguished by the
// speaker's former position. These are not quotations from the source work.
const releases={
 bunji:{releaseUpper:['我下来了。','行了，站稳。'],releaseLower:['……总算下来了。','别再乱坐。']},
 tojiro:{releaseUpper:['嘿，我下来了！','站稳了，别摔着！'],releaseLower:['呼，终于下来了！','下次可没这么容易！']},
 kumade:{releaseUpper:['好了，我下来了。','站稳了就好。'],releaseLower:['好了，站稳了吧。','慢一点，别摔着。']},
 generic:{releaseUpper:['我下来了。','站稳了。'],releaseLower:['好了，分开了。','站稳就好。']}
};
const reviewedIds=Object.freeze({'example-work.bunji':'bunji','example-work.tojiro':'tojiro','example-work.kumade':'kumade'});
// Runtime instance IDs change as pets are closed and reopened. Keep recent
// rotation state bounded rather than retaining every past instance forever.
function remember(map,key,value,limit){map.delete(key);map.set(key,value);if(map.size>limit)map.delete(map.keys().next().value);}
class Content{
 constructor(){this.last=new Map();this.counts=new Map();}
 choose(role,part,event){
  const peerId=event.ids.find(id=>id!==role.id),peerRole=event.roles?.find(r=>r.id===peerId),own=reviewedIds[role.characterId];
  // A familiar address requires an explicitly resolved relationship, not a
  // matching display name, instance ID or character ID alone.
  const known=(role.profile?.relationships||[]).some(r=>r.peerCharacterId===peerRole?.characterId&&Array.isArray(r.sourceIds)&&r.sourceIds.length>0&&!r.warning);
  const peer=known?reviewedIds[peerRole?.characterId]:undefined,key=role.id+'|'+peerId+'|'+part,bank=banks[own]||generic;
  let values=holds[own||'generic']?.[part]||releases[own||'generic']?.[part]||bank[part]||generic[part]||['慢一点。'];
  // A subordinate addresses the known foreman differently; do not transfer familiar insults.
  if(own==='tojiro'&&peer==='kumade'&&['lower','pressLower','pushed'].includes(part))values=part==='pushed'?['老大，碰到我了。','喂，老大，慢一点！']:['老大，你怎么也来凑热闹！','喂，老大，先下来啊！'];
  if(own==='bunji'&&peer==='kumade'&&['lower','pressLower'].includes(part))values=['您坐稳点。','有点重，您先下来吧。'];
  if(own==='bunji'&&peer==='kumade'&&part==='upper')values=['亲方，借您肩上歇一会儿。','您别动，我这就下来。'];
  if(own==='bunji'&&peer==='kumade'&&part==='pressUpper')values=['亲方，没压着您吧？','我挪一下，您稍等。'];
  if(own==='bunji'&&peer==='kumade'&&part==='releaseUpper')values=['亲方，您没事吧？','我下来了，您当心。'];
  if(own==='bunji'&&peer==='kumade'&&part==='releaseLower')values=['亲方，您站稳了吗？','您当心点。'];
  if(own==='tojiro'&&peer==='kumade'&&part==='releaseUpper')values=['老大，我下来了！','老大，您没事吧？'];
  if(own==='tojiro'&&peer==='kumade'&&part==='releaseLower')values=['老大，您站稳了吧！','老大，慢一点！'];
  const count=this.counts.get(key)||0;remember(this.counts,key,count+1,1024);
  let text=values[count%values.length];if(text===this.last.get(role.id)&&values.length>1)text=values[(count+1)%values.length];remember(this.last,role.id,text,256);
  // Sparse silence is a valid ExampleCharacter response, never coded as surrender or shyness.
  const silent=own==='bunji'&&part==='lower'&&peer==='tojiro'&&count%3===2;
  const emotion=part==='observer'?(own==='tojiro'?'amused':own==='kumade'?'wry':'concern'):part==='upper'||part==='holdUpper'?(own==='tojiro'?'amused':'neutral'):['release','releaseUpper','releaseLower'].includes(part)?'neutral':['lower','pressLower','pushed','squeeze'].includes(part)?'displeased':'neutral';
  return {text:silent?'':text,silent,emotion:silent?'neutral':emotion,meaning:silent?'听完对方的挑衅，短暂停顿，没有明确表态；不能推断害羞、认输或愤怒。':part==='holdUpper'||part==='holdLower'?'头顶承托已稳定保持一段时间，并未发生新的施压。':part==='upper'?'在头顶占上风，态度依本人性格。':part==='observer'?'附近旁观者对刚发生的互动作出反应。':part==='releaseUpper'?'本人原先在上方，承托已解除。':part==='releaseLower'?'本人原先在下方，承托已解除。':part==='release'?'互动刚解除，回到正常状态。':'本人回应当前接触，保持角色性格。',source:'adaptation',sourceIds:[]};
 }
}
module.exports={Content,banks};
