// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js');
const States=require('../dist/runtime/substate-catalog.cjs'),builtins=require('../dist/runtime/resource-presets.cjs');
const {CharacterSession}=require('../dist/runtime/character-state.cjs');
const personal=process.argv.includes('--personal'),started=Date.now();
const output=path.resolve(__dirname,personal?'../qa/substate-transitions-personal.json':'../qa/substate-transitions.json');
let presets=builtins,personalFile,personalBefore;
if(personal){
  const root=path.join(process.env.APPDATA,'ExampleCharacterPet');personalFile=path.join(root,'workshop/appearance-edits.json');personalBefore=fs.readFileSync(personalFile);
  const store=new (require('./legacy-workshop.cts').Workshop)(root,require('../assets/manifest.json'),null,builtins);
  if(store.presetError)throw Error(store.presetError);presets=store.appearanceEdits;
}
const nodes=States.report(presets).filter(r=>r.available&&r.filesPresent);
const baseRows=new Map(States.report(builtins).map(r=>[r.scope+':'+r.id,r]));
const renderSignature=(row,edits)=>JSON.stringify({traits:row?.traits,available:row?.available,automatic:row?.automatic,project:require('../dist/runtime/character-state.cjs').signature(edits.entries?.[C.editKey(row.scope.split(':')[1],row.scope.split(':')[0],row.id)])});
const affected=new Set(personal?nodes.filter(r=>!baseRows.has(r.scope+':'+r.id)||renderSignature(r,presets)!==renderSignature(baseRows.get(r.scope+':'+r.id),builtins)).map(r=>r.scope+':'+r.id):[]);
const surfaces=['desktop','scene'],failures=[],counts={pairs:0,sameScope:0,crossScope:0,prepared:0,validated:0,committed:0,preserved:0};
const capabilities=[];
function session(node,surface){
  const [pose,outfit]=node.scope.split(':');
  return new CharacterSession({...S.defaults().settings,outfit,pose,headwear:'none',helmet:false,adultMode:true,shoes:node.traits.shoes,outfitSubstates:{[outfit]:{[pose]:node.id}}},'home',pose,surface);
}
function failure(from,to,surface,stage,reason){if(failures.length<100)failures.push({from:{scope:from.scope,id:from.id,name:from.name},to:{scope:to.scope,id:to.id,name:to.name},surface,stage,reason});}
let totalFailures=0;
for(const surface of surfaces){
  for(const [i,from] of nodes.entries()){
    for(const to of nodes){
      if(personal&&!affected.has(from.scope+':'+from.id)&&!affected.has(to.scope+':'+to.id))continue;
      counts.pairs++;counts[from.scope===to.scope?'sameScope':'crossScope']++;
      const s=session(from,surface),[pose,outfit]=to.scope.split(':');
      const plan=s.prepareTurn('audit',{signal:'neutral',basis:'instruction',outfit,pose,substate:to.id},{...s.versions},presets);
      let stage=!plan?'prepare':null;
      if(!stage){counts.prepared++;if(!s.validatePlan(plan.events,presets))stage='validate';else counts.validated++;}
      if(!stage){for(const event of plan.events)if(!s.commit(event.id,event.revision)){stage='commit';break;}if(!stage)counts.committed++;}
      if(!stage&&C.activeSubstate(presets,s.settings)!==to.id)stage='target';
      if(!stage){s.sync(s.settings,presets);const held=s.prepare('hold',{signal:'neutral',basis:'present'},{...s.versions},presets);if(!held||C.activeSubstate(presets,held.settings)!==to.id)stage='preserve';else counts.preserved++;}
      if(stage){totalFailures++;failure(from,to,surface,stage,s.lastPreparation);}
    }
    if(i%100===99)console.log(surface+': '+(i+1)+'/'+nodes.length+' sources; failures='+totalFailures);
  }
}
for(const scope of new Set(nodes.map(r=>r.scope))){
  const original=nodes.find(r=>r.scope===scope&&r.id==='original');
  const commands=['脱下示例角色的上衣','穿回上衣','拉下裤链','拉上裤链','让示例角色勃起','让示例角色恢复常态','把示例角色淋湿','擦干他身上的水','脱下示例角色的裤子'];
  const rows=commands.map(command=>{const s=session(original,'desktop'),plan=s.prepareTurn('capability',null,{...s.versions},presets,s.epoch,command);return {command,recognized:!!s.lastPreparation?.recognized,approved:!!plan,reason:s.lastPreparation?.reason,target:plan?.events.at(-1)?.substate?.name||plan?.events.at(-1)?.wear||null};});
  capabilities.push({scope,states:nodes.filter(r=>r.scope===scope).length,commands:rows});
}
const personalFileUnchanged=!personal||personalBefore.equals(fs.readFileSync(personalFile));
const report={ok:totalFailures===0&&personalFileUnchanged,completed:true,generatedAt:new Date().toISOString(),elapsedMs:Date.now()-started,method:personal?'Read-only personal inventory; audit every pair touching a visually or semantically changed state. Unchanged states reuse the complete bundled matrix.':'Every available source x every available target on both surfaces; prepareTurn, validatePlan, commit, sync, neutral preservation. Explicit target selection is distinct from natural-language capability.',personal,personalFileUnchanged,affectedStates:[...affected],builtinPresets:Object.values(presets.substates).reduce((n,r)=>n+r.length,0),nodes:nodes.length,scopes:new Set(nodes.map(r=>r.scope)).size,surfaces,counts,totalFailures,failures,capabilities};
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,nodes:report.nodes,scopes:report.scopes,counts,totalFailures,elapsedMs:report.elapsedMs,output}));
if(!report.ok)process.exitCode=1;
