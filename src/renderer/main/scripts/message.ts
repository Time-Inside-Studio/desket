// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketMessage=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const segmenter=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
  const glyphs=text=>[...segmenter.segment(String(text))].map(x=>x.segment);
  function paginate(text,measure,width,lines=3){
    const pages=[];let page='',line='',count=1;
    for(const g of glyphs(text)){
      if(g!=='\n'&&line&&measure(line+g)>Math.max(1,width)){line='';count++;}
      if(count>lines){pages.push(page);page='';line='';count=1;}
      page+=g;if(g==='\n'){line='';count++;}else line+=g;
    }
    if(page||!pages.length)pages.push(page);return pages;
  }
  class Reveal{
    constructor(){this.reset('');}
    reset(text){this.parts=glyphs(text);this.index=0;this.elapsed=0;}
    advance(ms){this.elapsed+=Math.max(0,Math.min(100,ms));this.index=Math.min(this.parts.length,Math.floor(this.elapsed/30));return this.text;}
    finish(){this.index=this.parts.length;this.elapsed=this.index*30;return this.text;}
    get text(){return this.parts.slice(0,this.index).join('');}
    get complete(){return this.index>=this.parts.length;}
  }
  return {glyphs,paginate,Reveal};
});
