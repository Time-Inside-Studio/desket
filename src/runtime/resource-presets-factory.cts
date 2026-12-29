function createPresets(pack){
const base=structuredClone(pack.read('presets')),extra=structuredClone(pack.read('wardrobe')),clothing=structuredClone(pack.read('clothing'));
function annotated(scope,item){const {displayName,...meta}=clothing.annotations?.[scope+':'+item.id]||{};return {...item,...meta,name:displayName||item.name};}
const presets={...base,entries:{...base.entries,...extra.entries,...clothing.entries},substates:Object.fromEntries([...new Set([...Object.keys(base.substates),...Object.keys(extra.substates),...Object.keys(clothing.substates)])].map(k=>[k,[...(clothing.substates[k]||[]),...(base.substates[k]||[]),...(extra.substates[k]||[])].map(s=>annotated(k,s))])),assetPrivacy:{...base.assetPrivacy,...extra.assetPrivacy},images:{...base.images,...extra.images}};

return presets;
}
module.exports={createPresets};
