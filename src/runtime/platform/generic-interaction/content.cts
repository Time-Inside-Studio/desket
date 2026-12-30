'use strict';
const banks={generic:{upper:['坐稳了。','这里挺高。'],lower:['先下来吧。','别乱动。'],pressUpper:['慢一点。'],pressLower:['别再压了。'],release:['站稳了。'],contact:['碰到了，慢一点。'],push:['借过一下。'],pushed:['碰到我了。'],squeeze:['没地方了，先停。'],observer:['小心一点。','给旁边留点地方。']}};
const holds={generic:{holdUpper:['先这样坐一会儿。'],holdLower:['坐稳就好。']}};
const releases={generic:{releaseUpper:['我下来了。','站稳了。'],releaseLower:['好了，分开了。','站稳就好。']}};
function remember(map,key,value,limit){map.delete(key);map.set(key,value);if(map.size>limit)map.delete(map.keys().next().value);}
class Content{
 last: Map<string,string>;
 counts: Map<string,number>;
 constructor(){this.last=new Map();this.counts=new Map();}
 choose(role,part,event){
  const peerId=event.ids.find(id=>id!==role.id),key=role.id+'|'+peerId+'|'+part,bank=banks.generic;
  const values=holds.generic[part]||releases.generic[part]||bank[part]||['慢一点。'];
  const count=this.counts.get(key)||0;remember(this.counts,key,count+1,1024);
  let text=values[count%values.length];if(text===this.last.get(role.id)&&values.length>1)text=values[(count+1)%values.length];remember(this.last,role.id,text,256);
  const emotion=part==='observer'?'neutral':['lower','pressLower','pushed','squeeze'].includes(part)?'displeased':'neutral';
  return {text,silent:false,emotion,meaning:part==='holdUpper'||part==='holdLower'?'头顶承托已稳定保持一段时间，并未发生新的施压。':part==='upper'?'在头顶占上风，态度依本人性格。':part==='observer'?'附近旁观者对刚发生的互动作出反应。':part==='releaseUpper'?'本人原先在上方，承托已解除。':part==='releaseLower'?'本人原先在下方，承托已解除。':part==='release'?'互动刚解除，回到正常状态。':'本人回应当前接触，保持角色性格。',source:'adaptation',sourceIds:[]};
 }
}
module.exports={Content,banks};
