// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const Input=require('../dist/runtime/chat-input.js');
test('legacy dialogue stays unchanged; action and dialogue remain distinct in a single history message',()=>{
  assert.deepEqual(Input.normalize('  你好。  '),{text:'你好。',dialogue:'你好。',action:'',structured:false});
  const mixed=Input.normalize({dialogue:'坐这里吧。',action:'把椅子搬到示例角色旁边。'});
  assert.equal(mixed.text,'【实际行动】\n把椅子搬到示例角色旁边。\n\n【对话】\n坐这里吧。');
  assert.equal(mixed.action,'把椅子搬到示例角色旁边。');assert.equal(mixed.structured,true);
  assert.equal(Input.normalize({dialogue:'',action:'递给示例角色一杯水。'}).text,'【实际行动】\n递给示例角色一杯水。');
  assert.equal(Input.normalize({dialogue:'你好。',action:'  '}).text,'你好。');
});
test('invalid and oversized inputs fail before any turn; no action is silently cut off',()=>{
  for(const value of ['',null,[],{},true,{dialogue:'hi',action:2},{dialogue:' ',action:' '}])assert.throws(()=>Input.normalize(value));
  assert.equal(Input.normalize('a'.repeat(2000)).text.length,2000);
  assert.throws(()=>Input.normalize('a'.repeat(2001)));
  const overhead=Input.normalize({dialogue:'',action:'a'}).text.length-1;
  assert.equal(Input.normalize({dialogue:'',action:'a'.repeat(2000-overhead)}).text.length,2000);
  assert.throws(()=>Input.normalize({dialogue:'',action:'a'.repeat(2001-overhead)}));
  assert.throws(()=>Input.normalize({dialogue:'a'.repeat(1500),action:'b'.repeat(600)}));
});
function fixture(){
  const field=value=>({value,events:{},addEventListener(name,fn){this.events[name]=fn;}});
  const dialogue=field('对话草稿'),action=field('动作草稿');let submits=0;
  const form={querySelector:s=>s==='#message'?dialogue:action,querySelectorAll:()=>[dialogue,action],requestSubmit:()=>submits++};
  return {dialogue,action,form,submits:()=>submits};
}
test('success clears only the submitted text, preserving edits made while waiting independently',()=>{
  const f=fixture(),entry=Input.capture(f.form);assert.deepEqual(entry.payload,{dialogue:'对话草稿',action:'动作草稿'});
  f.action.value='新的动作';Input.clear(f.form,entry);assert.equal(f.dialogue.value,'');assert.equal(f.action.value,'新的动作');
  f.action.value='';f.dialogue.value='纯对白';assert.equal(Input.capture(f.form).payload,'纯对白');
});
test('both fields submit with Enter while Shift+Enter and Chinese IME retain their normal behavior',async()=>{
  const f=fixture();Input.wire(f.form);let prevented=0;
  const key=patch=>({key:'Enter',preventDefault:()=>prevented++,...patch});
  for(const field of [f.dialogue,f.action]){
    field.events.keydown(key({shiftKey:true}));field.events.keydown(key({isComposing:true}));field.events.keydown(key({keyCode:229}));
    field.events.compositionstart();field.events.keydown(key());field.events.compositionend();field.events.keydown(key());
    await new Promise(r=>setTimeout(r,1));field.events.keydown(key());
  }
  assert.equal(f.submits(),2);assert.equal(prevented,2);
});
