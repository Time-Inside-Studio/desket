(function(root: typeof globalThis,factory:()=>MessageApi){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else Reflect.set(root,'DesketMessage',api);})(globalThis,function(){
  const segmenter=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
  const glyphs=text=>[...segmenter.segment(String(text))].map(x=>x.segment);
  function paginate(text: string,measure:(line:string)=>number,width:number,lines=3): string[]{
    const pages=[];let page='',line='',count=1;
    for(const g of glyphs(text)){
      if(g!=='\n'&&line&&measure(line+g)>Math.max(1,width)){line='';count++;}
      if(count>lines){pages.push(page);page='';line='';count=1;}
      page+=g;if(g==='\n'){line='';count++;}else line+=g;
    }
    if(page||!pages.length)pages.push(page);return pages;
  }
  class Reveal{
    parts: string[]=[];index=0;elapsed=0;
    constructor(){this.reset('');}
    reset(text: string): void {this.parts=glyphs(text);this.index=0;this.elapsed=0;}
    advance(ms: number): string {this.elapsed+=Math.max(0,Math.min(100,ms));this.index=Math.min(this.parts.length,Math.floor(this.elapsed/30));return this.text;}
    finish(): string {this.index=this.parts.length;this.elapsed=this.index*30;return this.text;}
    get text(){return this.parts.slice(0,this.index).join('');}
    get complete(){return this.index>=this.parts.length;}
  }
  return {glyphs,paginate,Reveal};
});

type MessageApi = { glyphs(text: string): string[];paginate(text:string,measure:(line:string)=>number,width:number,lines?:number):string[];Reveal:new()=>{reset(text:string):void;advance(ms:number):string;finish():string;readonly text:string;readonly complete:boolean} };
