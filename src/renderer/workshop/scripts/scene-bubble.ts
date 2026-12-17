type SentenceResult = { text: string; start: number; end: number };
type SentenceApi = { split(text: unknown, breaks?: number[]): SentenceResult[] };
type ExpressionApi = { readingTime(text: string): number };
type BubblePoint = { x: number; y: number };
type SceneBubbleApi = {
  sentences(text: string): string[];
  readingTime(text: string): number;
  Sequence: new () => { sentences: string[]; offsets: number[]; index: number; elapsed: number; readonly text: string; readonly offset: number; readonly done: boolean; replace(text: string, breaks?: number[]): string; next(): boolean; advance(ms: number): boolean };
  placement(width: number, height: number, box?: { x: number; width: number } | null, random?: () => number, desiredWidth?: number): { side: 'left' | 'right'; width: number; x: number; y: number };
  bandBounds(pixels: ArrayLike<number>, width: number): { x: number; width: number } | null;
  headAnchor(box: { x: number; y: number; width: number; height: number }, pose?: string, contentTop?: number): BubblePoint;
  frame(width: number, height: number, side: 'left' | 'right', head: BubblePoint): { outline: string; inset: string; stripes: string; base: BubblePoint; tip: BubblePoint };
};

(function (root: typeof globalThis, factory: (expression: ExpressionApi, sentences: SentenceApi) => SceneBubbleApi) {
  const api = typeof module === 'object' && module.exports
    ? factory(require('./expression.js') as ExpressionApi, require('./sentence-output.js') as SentenceApi)
    : factory(Reflect.get(root, 'DesketExpression') as ExpressionApi, Reflect.get(root, 'DesketSentences') as SentenceApi);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else Reflect.set(root, 'DesketSceneBubble', api);
})(globalThis, function (E, S) {
  function sentences(text: string): string[] {return S.split(text).map(s=>s.text);}
  function readingTime(text: string): number {return E.readingTime(text);}
  class Sequence {
    sentences: string[] = [];
    offsets: number[] = [];
    index = 0;
    elapsed = 0;
    constructor(){this.replace('');}
    replace(text: string,breaks: number[]=[]): string {const items=S.split(text,breaks);this.sentences=items.map(s=>s.text);this.offsets=items.map(s=>s.start);this.index=0;this.elapsed=0;return this.text;}
    get text(){return this.sentences[this.index]||'';}
    get offset(){return this.offsets[this.index]||0;}
    get done(){return this.index>=this.sentences.length;}
    next(){if(this.done)return false;this.index++;this.elapsed=0;return true;}
    advance(ms: number): boolean {if(this.done)return false;this.elapsed+=Math.max(0,ms);if(this.elapsed<readingTime(this.text))return false;return this.next();}
  }
  function placement(width: number,height: number,box: { x: number; width: number } | null = null,random: ()=>number=Math.random,desiredWidth=240): { side: 'left' | 'right'; width: number; x: number; y: number } {
    const side=random()<.5?'left':'right',margin=12,gap=16;
    const figure=box||{x:width*.28,width:width*.44};
    const leftEnd=figure.x-gap,rightStart=figure.x+figure.width+gap;
    const available=side==='left'?leftEnd-margin:width-margin-rightStart;
    const bubbleWidth=Math.max(1,Math.min(240,desiredWidth,available));
    const x=side==='left'?leftEnd-bubbleWidth:rightStart;
    return {side,width:bubbleWidth,x,y:Math.max(12,Math.min(height*.15+random()*22,height*.25))};
  }
  function bandBounds(pixels: ArrayLike<number>,width: number){
    let left=width,right=-1;
    for(let i=3;i<pixels.length;i+=4){if(pixels[i]<=20)continue;const x=((i-3)/4)%width;left=Math.min(left,x);right=Math.max(right,x);}
    return right<0?null:{x:left,width:right-left+1};
  }
  function headAnchor(box: { x: number; y: number; width: number; height: number },pose='standing',contentTop=0){
    const back=pose.startsWith('back-'),seated=pose.endsWith('sitting');
    return {x:box.x+box.width*(back?(seated?.50:.44):.46),y:box.y+box.height*(contentTop+(1-contentTop)*(seated&&!back?.18:.12))};
  }
  function frame(width: number,height: number,side: 'left'|'right',head: BubblePoint){
    const w=width,h=height,c=8,left=side==='right',edge=left?0:w;
    const base=Math.max(17,Math.min(h-17,h*.5));
    const dx=head.x-edge,dy=head.y-base;
    const tip={x:edge+(left?-9:9),y:base+dy/Math.max(1,Math.abs(dx))*9};
    const tail=`L ${edge} ${base-5} L ${tip.x} ${tip.y} L ${edge} ${base+5}`;
    // One continuous contour joins the pointer to the frame without a seam.
    const outline=`M ${c} 0 L ${w-c} 0 L ${w} ${c} ${left?'':tail} L ${w} ${h-c} L ${w-c} ${h} L ${c} ${h} L 0 ${h-c} ${left?`L 0 ${base+5} L ${tip.x} ${tip.y} L 0 ${base-5}`:''} L 0 ${c} Z`;
    const inset=`M 13 5 L ${w-13} 5 L ${w-5} 13 L ${w-5} ${h-13} L ${w-13} ${h-5} L 13 ${h-5} L 5 ${h-13} L 5 13 Z`;
    const stripes=`M 9 3 H ${w-9} L ${w-5} 7 H 5 Z M 5 ${h-7} H ${w-5} L ${w-9} ${h-3} H 9 Z`;
    return {outline,inset,stripes,base:{x:edge,y:base},tip};
  }
  return {sentences,readingTime,Sequence,placement,bandBounds,headAnchor,frame};
});
