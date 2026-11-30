// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketSentences=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const glyphs=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
  function split(value,breaks=[]){
    const text=String(value||''),items=[];
    const urls=[...text.matchAll(/https?:\/\/[^\s<>“”"'，。！？]+/g)].map(m=>({start:m.index,end:m.index+m[0].length}));
    let start=0,url=0;
    function push(end){
      const raw=text.slice(start,end),left=raw.length-raw.trimStart().length,right=raw.trimEnd().length;
      if(right>left){
        const item={text:raw.slice(left,right),start:start+left,end:start+right};
        if(!/[\p{L}\p{N}\p{S}]/u.test(item.text)&&items.length){const previous=items.at(-1);previous.end=item.end;previous.text=text.slice(previous.start,previous.end);}
        else if(/[\p{L}\p{N}\p{S}]/u.test(item.text))items.push(item);
      }
      start=end;
    }
    for(let i=0;i<text.length;i++){
      while(urls[url]&&urls[url].end<=i)url++;
      if(urls[url]&&i>=urls[url].start&&i<urls[url].end){i=urls[url].end-1;continue;}
      if(text[i]==='\n'||text[i]==='\r'){push(i);start=i+1;continue;}
      const period=text[i]==='.'&&text[i-1]!=='.'&&text[i+1]!=='.'&&(!text[i+1]||/[\s”’」』）)\]]/.test(text[i+1]));
      if(!/[。！？!?]/.test(text[i])&&!period)continue;
      let end=i+1;
      while(end<text.length&&/[。！？!?….”’」』）)\]]/.test(text[end]))end++;
      push(end);i=end-1;
    }
    push(text.length);
    const boundaries=new Set([...glyphs.segment(text)].map(g=>g.index));
    const cuts=[...new Set(breaks)].filter(n=>Number.isInteger(n)&&boundaries.has(n)).sort((a,b)=>a-b);
    return items.flatMap(item=>{const points=[item.start,...cuts.filter(n=>n>item.start&&n<item.end),item.end];return points.slice(1).map((end,i)=>({text:text.slice(points[i],end),start:points[i],end}));});
  }
  function qqDelay(text){return Math.max(1000,Math.min(4000,600+[...glyphs.segment(String(text))].length*80));}
  return {split,qqDelay};
});
