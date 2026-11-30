// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./expression.js'));else root.DesketExpressionLabels=factory(root.DesketExpression);})(typeof globalThis!=='undefined'?globalThis:this,function(E){
  function defaults(manifest,kind){
    if(kind==='presets')return {...E.names};
    const field=kind==='eyes'?'expressionEyes':kind==='mouths'?'expressionMouths':null;
    return field?Object.fromEntries(Object.values(manifest.composition.poses).flatMap(p=>Object.keys(p[field]||{}).map(id=>[id,id]))):{};
  }
  function label(labels,kind,id,fallback=id){return Object.hasOwn(labels?.[kind]||{},id)?labels[kind][id]:fallback;}
  function presets(labels){return Object.fromEntries(Object.entries(E.names).map(([id,name])=>[id,label(labels,'presets',id,name)]));}
  return {defaults,label,presets};
});
