// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketChatWardrobe=factory();})(globalThis,function(){
  const characterId='example-work.bunji';
  const aliases={work:['工服','工作衣'],casual:['便服','休闲服','休闲装'],suit:['正装','西服'],shirt:['衬衣'],swim:['泳衣']};
  const indirect=/明天|以后|下次|昨天|刚才|如果|假如|要是|曾经|等有空|[“”「」『』"‘’]/u;
  const cancellation=/^(?:现在)?(?:取消|算了|还是算了|先不换|保持现在|保持原样)/u;
  const verb='换成|换上|换回|换到|换件|换一件|改穿|穿上|穿回|试穿|换';
  const command=new RegExp(String.raw`^(?:(?:示例角色(?:先生|师傅)?|我希望|我想让|希望|想请|麻烦|拜托|请问|请|能不能|可不可以|可以|愿不愿意|你|现在|先|然后|改为|再|就)\s*)*(?:${verb})\s*@?\s*([^@＠]+)$`,'u');
  const suffix=/\s*(?:可以吗|好不好|好吗|行吗|吧|呀|啊|呢|吗)$/u;
  const split=/[，,：:。！？!?；;\n]/u;
  function outfits(rules){return Object.fromEntries(Object.entries(rules?.outfitNames||{}).filter(([id])=>!rules.restrictedOutfits?.includes(id)));}
  function mentions(input,names){
    if(!names)return false;
    const text=String(input||'').normalize('NFKC');
    return Object.entries(names).some(([id,name])=>[name,...(aliases[id]||[])].some(label=>text.includes(label)));
  }
  function interpret(input,names){
    const text=String(input||'').normalize('NFKC').trim();
    if(!text||!names||indirect.test(text))return null;
    const clauses=text.split(split).map(part=>part.trim());
    if(clauses.some(part=>cancellation.test(part)))return null;
    const changes=clauses.flatMap((part,index)=>{
      const match=part.match(command);
      if(!match)return [];
      const name=match[1].trim().replace(suffix,'').trim();
      const found=Object.entries(names).find(([id,label])=>label===name||aliases[id]?.includes(name));
      if(found){
        if(clauses.slice(index+1).some(next=>/^(?:还是|先)?(?:不要|别|不想|不用|不需要|不许)/u.test(next)&&mentions(next,{[found[0]]:found[1]})))return [];
        return [{kind:'outfit',outfit:found[0],name:found[1]}];
      }
      return part.includes('@')?[{kind:'unknown'}]:[];
    });
    if(changes.length>1)return {kind:'multiple'};
    return changes[0]||null;
  }

  function wire(form,manifest,getState,pack){
    const input=form.querySelector('#message'), names=outfits(manifest.characterRules?.appearance);
    if(!Object.keys(names).length)return;
    let open=false;
    const typed=()=>input.value.slice(0,input.selectionStart).match(/[@\uFF20]([^\s@\uFF20\uFF0C\u3002\uFF01\uFF1F\uFF1B,.!?;]*)$/u);
    const toggle=()=>render(!open,typed());
    function render(show,match){
      open=show;
      const state=getState(),pose=state.renderPose||state.settings.pose;
      const available=manifest.composition?.poses?.[pose]?.bodies||{};
      const query=match?.[1]?.normalize('NFKC')||'';
      const translated=pack?.presentation?.localized?.[window.desketI18n?.language]?.labels?.outfits||{};
      const options=show?Object.entries(names).filter(([id,name])=>[name,...(aliases[id]||[]),...(Object.hasOwn(translated,id)?[translated[id]]:[])].some(label=>label.toLowerCase().includes(query.toLowerCase()))):[];
      window.renderChatWardrobe({open,toggle,options:options.map(([id,name])=>({
        id,name:Object.hasOwn(translated,id)?translated[id]:name,disabled:!available[id]||state.busy,title:!available[id]?(window.desketI18n?.t(($) => $['core-wardrobe-ui-unavailable'])||'\u5F53\u524D\u59FF\u6001\u65E0\u7D20\u6750'):undefined,
        choose(){
          const end=input.selectionStart,start=end-(match?.[0].length||0),prefix=input.value.slice(0,start);
          const insertion=new RegExp('(?:'+verb+')\\s*$','u').test(prefix)?'':prefix.trim()&&!/[\uFF0C,\u3002\uFF01\uFF1F!?\uFF1B;\n]\s*$/u.test(prefix)?'\uFF0C\u6362\u4E0A':'\u6362\u4E0A';
          input.setRangeText(insertion+'@'+name+' ',match?start:input.selectionStart,input.selectionEnd,'end');
          input.focus();render(false);input.dispatchEvent(new Event('input',{bubbles:true}));
        },
      }))});
    }
    input.addEventListener('input',()=>{const match=typed();render(!!match,match);});
    window.desketI18n?.on('languageChanged',()=>render(open,typed()));
    form.addEventListener('focusout',event=>{if(open&&!form.contains(event.relatedTarget))render(false);});
    form.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing&&open){event.stopPropagation();render(false);input.focus();}});
    render(false);
  }
  return {characterId,outfits,mentions,interpret,wire};
});
