// @ts-nocheck — Existing JavaScript contracts need explicit types.
const crypto=require('node:crypto');
function create(pack){
  const manifest=structuredClone(pack.manifest),cache=new Map();
  const read=name=>{if(!cache.has(name))cache.set(name,structuredClone(pack.read(name)));return cache.get(name);};
  const raw=read('profile'),profile={styleRules:[],sampleSourceIds:[],catchphrases:[],relationships:[],worldview:[],oocBoundaries:[],...raw};
  const corpus=read('dialogue'),rows=corpus.lines.filter(row=>row.actor===manifest.identity.actor),byId=new Map(corpus.lines.map(r=>[r.id,r]));
  const relationship=read('relationship'),rules=read('canonRules'),persona=read('persona'),VERSION=1;
  const defaultOutfit=read('appearanceRules').defaults.outfit,facts=read('facts');
  const fallbackText=persona.fallbackText||'这件事我还不了解。';
  const tokens=value=>[...new Set(String(value||'').normalize('NFKC').toLowerCase().match(/[a-z0-9]+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)||[])];
  const clean=value=>String(value||'').replace(/\\[a-z]+\[[^\]]*\]/gi,'').trim();
  const normalizeStory=input=>({unlockedGroups:[...new Set([...(relationship.groups||[]),...(Array.isArray(input?.unlockedGroups)?input.unlockedGroups.filter(g=>typeof g==='string'):[])])].slice(0,80),relationshipBranch:relationship.branch,drunk:input?.drunk===true});
  function normalizeContext(input={}){const settings=input.settings||{};return {...input,story:normalizeStory(input.story),scene:input.scene||rules.outfitScene[settings.outfit]||'home',outfit:input.outfit||settings.outfit||defaultOutfit,pose:input.pose||settings.pose||'standing',adultMode:input.adultMode===true||settings.adultMode===true};}
  function allowed(row,input={}){const c=normalizeContext(input),gate=rules.gates[row?.id];return !!row&&row.actor===manifest.identity.actor&&(!gate||(!gate.adultMode||c.adultMode)&&(!gate.groups||gate.groups.every(g=>c.story.unlockedGroups.includes(g))));}
  function retrieve(input={},limit=8){const c=normalizeContext(input),query=tokens(c.text),scored=rows.filter(r=>allowed(r,c)).map(row=>({row,score:tokens(row.zhHans||row.text).filter(t=>query.includes(t)).length}));return scored.sort((a,b)=>b.score-a.score).slice(0,Math.min(10,Math.max(0,limit))).map(v=>v.row);}
  function profileSummary(){return [persona.roleInstruction,profile.identity?.summary,relationship.instruction,...(facts.facts||[]).map(f=>f.text)].filter(Boolean).join('\n').slice(0,7000);}
  function evidence(input={},limit=8,maxChars=2800){const samples=retrieve(input,limit);return {samples,text:samples.map(row=>'['+row.id+'] '+clean(row.zhHans||row.text)).join('\n').slice(0,maxChars)};}
  function buildContext(input={},limit=8){const found=evidence(input,limit);return {summary:profileSummary(),evidence:found.text,samples:found.samples,factSamples:[],sourceIds:found.samples.map(r=>r.id),story:normalizeStory(input.story),error:''};}
  function validateResponse(text){return typeof text==='string'&&text.trim()?{ok:true,reason:'no-known-contradiction',semanticReview:'not-guaranteed'}:{ok:false,reason:'empty'};}
  const fallback=()=>({text:fallbackText,kind:'adaptation',sourceIds:[],factIds:[],evidenceKind:'no-direct-source'});
  function annotateLocal(line){return !line||typeof line.text!=='string'?line:{...line,kind:line.kind||'adaptation',sourceIds:line.sourceIds||[],canon:{version:VERSION,status:'local-adaptation',evidenceKind:'pack-authored',sourceIds:line.sourceIds||[]}};}
  const revision=crypto.createHash('sha256').update(JSON.stringify([manifest,profile,persona,rules,relationship,facts])).digest('hex');
  const Facts={query:()=>({facts:[]}),validate:validateResponse,answer:()=>null,allowed:()=>true};
  return {VERSION,profile,corpus,rows,byId,tokens,normalizeStory,companionStory:normalizeStory,normalizeContext,allowed,retrieve,evidence,profileSummary,buildContext,validateResponse,annotateLocal,fallbackText,fallback,Facts,fingerprint:()=>revision,sceneTerms:rules.sceneTerms};
}
module.exports={create};
