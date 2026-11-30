function resolve(saved,characterId,persona){
  const current=persona.defaultPersona.slice(0,3000),value=typeof saved.ai?.persona==='string'?saved.ai.persona.slice(0,3000):null;
  const source=saved.personaSource,tracked=source?.characterId===characterId&&typeof source.value==='string';
  const same=(a,b)=>a.trim()===b.trim();
  const known=[current,persona.legacyPersona,...(persona.previousDefaultPersonas||[])];
  const follows=value===null||(tracked?same(value,source.value):known.some(text=>same(value,text)));
  return {value:follows?current:value,source:{characterId,value:current}};
}
module.exports={resolve};
