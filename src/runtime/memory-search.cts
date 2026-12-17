import type { RecallFacts } from './memory-recall-facts.cts';
const MiniSearch: typeof import('minisearch').default=require('minisearch');
type SearchDocument = {id:string;text:string;topics:string};
type Memory = { id: string; text: string; topics: string[]; pinned?: boolean; importance: number; updated: number };
type RankedMemory = { m: Memory; matches: string[]; lexical: number; association: ReturnType<RecallFacts['association']>; score: number };
const Facts: RecallFacts = require('./memory-recall-facts.cjs');
const STOPWORDS=new Set(['的','了','呢','啊','吗','吧','着','过','就','都','而','及','与','或','在','是','我','你','他','她','它','们','这','那','有','也','很','把','被','让','给']);
const segmenter=typeof Intl!=='undefined'&&typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh-CN',{granularity:'word'}):null;
function tokens(text: string): string[]{
  const s=String(text).normalize('NFKC').toLowerCase(),out=new Set<string>();
  if(segmenter){
    for(const seg of segmenter.segment(s)){
      if(!seg.isWordLike)continue;
      const w=seg.segment.trim();
      if(!w||STOPWORDS.has(w))continue;
      if(/^[a-z0-9]+$/.test(w)){if(w.length>=2)out.add(w);}
      else if(/[\u3400-\u9fff]/.test(w)){
        if(w.length>=2)out.add(w);
        if(w.length>=3)for(let i=0;i<w.length-1;i++)out.add(w.slice(i,i+2));
      }
    }
  }
  for(const m of s.match(/[a-z0-9]{2,}/g)||[])out.add(m);
  for(const t of s.match(/[\u3400-\u9fff]{2,}/g)||[])for(let i=0;i<t.length-1;i++){const bg=t.slice(i,i+2);if(!STOPWORDS.has(bg))out.add(bg);}
  return [...out];
}
const limits=Object.freeze({items:6,characters:1200});
const legacy=()=>process.argv.includes('--memory-search=legacy');
function rank(rows: Memory[],query: string,scores: Map<string,number> | null): RankedMemory[]{
  const terms=new Set(tokens(query));
  return rows.map(m=>{
    const matches=tokens(m.text+' '+m.topics.join(' ')).filter(t=>terms.has(t)),lexical=scores?scores.get(m.id)||0:matches.length;
    const association=Facts.association(m.text,query),score=(scores?3*lexical/(1+lexical):lexical)+association.score+3*Number(!!m.pinned);
    return {m,matches,lexical,association,score};
  }).filter(row=>row.lexical>0||row.association.score>0||row.m.pinned).sort((a,b)=>b.score-a.score||Number(!!b.m.pinned)-Number(!!a.m.pinned)||b.m.importance-a.m.importance||b.m.updated-a.m.updated||a.m.id.localeCompare(b.m.id));
}
function bound(ranked: RankedMemory[]){
  const selected: RankedMemory[]=[];let characters=0,countLimited=0,characterLimited=0;
  for(const row of ranked){if(selected.length>=limits.items){countLimited++;continue;}if(characters+row.m.text.length>limits.characters){characterLimited++;continue;}selected.push(row);characters+=row.m.text.length;}
  return {selected,characters,countLimited,characterLimited};
}
function legacyRetrieve(data: { memories: Memory[] },query: string){return bound(rank(data.memories,query,null)).selected.map(row=>row.m);}
class MemorySearch{
  docs: Map<string,string>;
  healthy: boolean;
  rows: Memory[];
  index: import('minisearch').default<SearchDocument> | null;
  constructor(memories: Memory[]=[]){this.docs=new Map();this.healthy=false;this.rows=[];this.index=null;this.sync(memories);}
  sync(memories: Memory[]): void {
    this.rows=memories;
    try{
      if(!this.healthy||!this.index){this.index=new MiniSearch<SearchDocument>({fields:['text','topics'],tokenize:tokens,processTerm:term=>term});this.docs=new Map();}
      const next=new Map<string,string>();
      for(const m of memories){
        if(next.has(m.id))throw Error('Duplicate memory identity');
        const signature=JSON.stringify([m.text,m.topics]);next.set(m.id,signature);
        if(this.docs.get(m.id)===signature)continue;
        const doc={id:m.id,text:m.text,topics:m.topics.join(' ')};
        if(this.docs.has(m.id))this.index.replace(doc);else this.index.add(doc);
      }
      for(const id of this.docs.keys())if(!next.has(id))this.index.discard(id);
      this.docs=next;this.healthy=true;
    }catch{this.index=null;this.docs.clear();this.healthy=false;}
  }
  select(query: string){
    let scores: Map<string,number>|null=null,fallback=legacy()?'legacy-mode':!this.healthy||!this.index?'index-unavailable':null;
    if(!fallback&&this.index)try{
      const hits=this.index.search(query,{boost:{text:1,topics:2},combineWith:'OR',fuzzy:false,prefix:term=>/^[a-z0-9]{3,}$/.test(term)});
      scores=new Map(hits.map(hit=>[hit.id,hit.score]));
    }catch{this.healthy=false;fallback='query-failed';}
    const ranked=rank(this.rows,query,scores);
    return {...bound(ranked),eligible:ranked.length,fallback};
  }
  search(query: string){return this.select(query).selected.map(row=>row.m);}
  explain(query: string){
    const result=this.select(query),annotated=new Map(Facts.items(this.rows).map(memory=>[memory.id,memory] as const));
    return {items:result.selected.map(row=>{
      const reasons=[];
      if(row.lexical>0)reasons.push({kind:'keyword',label:'关键词',terms:row.matches});
      if(row.association.common.length)reasons.push({kind:'concept',label:'概念关联',concepts:row.association.common});
      if(row.association.constraint)reasons.push({kind:'constraint',label:'限制关联'});
      if(row.m.pinned)reasons.push({kind:'pinned',label:'置顶'});
      return {...annotated.get(row.m.id),reasons};
    }),limits,characters:result.characters,eligible:result.eligible,omitted:{count:result.countLimited,characters:result.characterLimited},fallback:result.fallback};
  }
}
function retrieve(data: { memories: Memory[] },query: string,_now=Date.now()){return new MemorySearch(data.memories).search(query);}
module.exports={MemorySearch,retrieve,legacyRetrieve,tokens};
