// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketChatInput=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const limit=2000;
  const instruction='用户输入分为对话和实际行动。对话是说出口的话，请求不等于已经执行；实际行动描述当前发生的行动，不是请示例角色决定是否答应的请求。区分行动造成的外观变化和角色的情绪、同意及身体反应，不能仅因拒绝语气抹掉已经发生的行动，也不能由行动自动推定兴奋。否定、回忆、引用、假设、未来计划仍不是当前事实；没有描述的后续行动不要补写。外观只执行本地批准且有兼容素材的变化。';
  function normalize(value){
    if(typeof value==='string'){
      if(!value.trim()||value.length>limit)throw Error('请输入 1–2000 字的消息。');
      return {text:value.trim(),dialogue:value.trim(),action:'',structured:false};
    }
    if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.dialogue!=='string'||typeof value.action!=='string')throw Error('对话与动作格式无效。');
    const dialogue=value.dialogue.trim(),action=value.action.trim();
    if(!dialogue&&!action)throw Error('请填写对话或实际行动。');
    const text=action?'【实际行动】\n'+action+(dialogue?'\n\n【对话】\n'+dialogue:''):dialogue;
    // Keep the complete turn within the existing history limit, including labels.
    if(value.dialogue.length>limit||value.action.length>limit||text.length>limit)throw Error('对话和动作合计请控制在 2000 字以内（含标记）。');
    return {text,dialogue,action,structured:!!action};
  }
  function capture(form){
    const dialogue=form.querySelector('#message').value,action=form.querySelector('#action').value;
    const payload=action.trim()?{dialogue,action}:dialogue;
    return {dialogue,action,payload};
  }
  function clear(form,snapshot){for(const key of ['dialogue','action']){const input=form.querySelector(key==='dialogue'?'#message':'#action');if(input.value===snapshot[key])input.value='';}}
  function wire(form,onInput=()=>{}){
    for(const input of form.querySelectorAll('textarea')){
      let composing=false,settling=false;
      input.addEventListener('compositionstart',()=>composing=true);
      input.addEventListener('compositionend',()=>{composing=false;settling=true;setTimeout(()=>settling=false,0);});
      input.addEventListener('input',onInput);
      input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!composing&&!settling&&e.keyCode!==229){e.preventDefault();form.requestSubmit();}});
    }
  }
  return {limit,instruction,normalize,capture,clear,wire};
});
