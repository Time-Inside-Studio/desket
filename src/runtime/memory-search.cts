const MiniSearch: typeof import('minisearch').default=require('minisearch');
type SearchDocument = {id:string;text:string;topics:string};
type Memory = import('../shared/core/memory-recall').RecallMemory;
const Recall: typeof import('../shared/core/memory-recall') = require('./memory-recall-facts.cjs');
const segmenter=typeof Intl!=='undefined'&&typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh-CN',{granularity:'word'}):null;
function tokens(text: string): string[]{
  return Recall.tokens(text,segmenter ? input=>segmenter.segment(input) : undefined);
}
const legacy=()=>process.argv.includes('--memory-search=legacy');
function legacyRetrieve(data: { memories: Memory[] },query: string){return Recall.legacyRetrieve(data,query,tokens);}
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
    const ranked=Recall.rank(this.rows,query,scores,tokens);
    return {...Recall.bound(ranked),eligible:ranked.length,fallback};
  }
  search(query: string){return this.select(query).selected.map(row=>row.m);}
  explain(query: string){
    return Recall.explain(this.rows,this.select(query));
  }
}
function retrieve(data: { memories: Memory[] },query: string,_now=Date.now()){return new MemorySearch(data.memories).search(query);}
module.exports={MemorySearch,retrieve,legacyRetrieve,tokens};
