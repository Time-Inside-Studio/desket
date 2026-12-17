// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./chat-input-core.js'));else root.DesketChatInput=factory(root.DesketChatInputCore);})(typeof globalThis!=='undefined'?globalThis:this,function(core){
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
  return {...core,capture,clear,wire};
});
