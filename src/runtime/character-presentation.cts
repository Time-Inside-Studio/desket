// @ts-nocheck — Shared by the runtime and the browser-based authoring model.
'use strict';
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const toolbarActions=Object.freeze(['feed','rest','wake','chat','hide']);
function validateLocalized(localized,collectionId){
  if(localized===undefined)return;
  if(!object(localized)||Object.keys(localized).length>4)throw Error('角色展示本地化资料无效');
  for(const [language,value] of Object.entries(localized)){
    if(!['zh-CN','zh-HK','zh-TW','en'].includes(language)||!object(value))throw Error('角色展示本地化语言无效');
    for(const [key,text] of Object.entries(value)){
      if(key==='labels'){
        if(!object(text)||Object.keys(text).length>4)throw Error('角色展示本地化标签无效');
        for(const [kind,labels] of Object.entries(text)){
          if(!['outfits','poses','headwear','waist'].includes(kind)||!object(labels)||Object.keys(labels).length>500)throw Error('角色展示本地化标签无效');
          for(const [id,label] of Object.entries(labels))if(!id||['__proto__','prototype','constructor'].includes(id)||id.length>100||/[\x00-\x1f]/.test(id)||typeof label!=='string'||!label.trim()||label.length>60||/[\x00-\x1f]/.test(label))throw Error('角色展示本地化标签无效');
        }
      }else{
        if(!['name','description','collectionName','latinName'].includes(key)||typeof text!=='string'||!text.trim()||text.length>(key==='description'?240:60)||/[\x00-\x1f]/.test(text))throw Error('角色展示本地化字段无效');
        if(key==='collectionName'&&!collectionId)throw Error('角色展示本地化作品名称需要作品ID');
      }
    }
  }
}
function localizedNames(presentation){
  const localized=presentation?.localized||{};
  return Object.fromEntries(['zh-CN','zh-HK','zh-TW','en'].flatMap(language=>typeof localized[language]?.name==='string'&&localized[language].name?[[language,localized[language].name]]:[]));
}
function projectParticipants(participants,library,cache=new Map()){
  return (participants||[]).map(person=>{
    const key=JSON.stringify([person.characterId,person.version]);let names=cache.get(key);
    if(!names){try{names=localizedNames(library.resolve(person.characterId,person.version).manifest.presentation);}catch{names={};}cache.set(key,names);}
    return {...person,localizedNames:{...names}};
  });
}
module.exports={validateLocalized,localizedNames,projectParticipants,toolbarActions};
