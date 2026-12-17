(function(root: typeof globalThis,factory:()=>GestureApi){if(typeof module==='object'&&module.exports)module.exports=factory();else Reflect.set(root,'DesketGesture',factory());})(globalThis,function(){
  // Delay a single click so a double click never performs both actions.
  class Clicks {
    single: (part: string | null) => void;
    double: (part: string) => void;
    delay: number;
    timer: ReturnType<typeof setTimeout> | null = null;
    pending: string | null = null;
    constructor(single: (part: string | null) => void,double: (part: string) => void,delay=280){this.single=single;this.double=double;this.delay=delay;}
    click(part: string): void {if(this.timer){clearTimeout(this.timer);this.timer=null;this.pending=null;this.double(part);return;}this.pending=part;this.timer=setTimeout(()=>{this.timer=null;const p=this.pending;this.pending=null;this.single(p);},this.delay);}
    cancel(): void {if(this.timer)clearTimeout(this.timer);this.timer=null;this.pending=null;}
  }
  return {Clicks,DRAG_THRESHOLD:6};
});

type GestureApi = { Clicks: new (single:(part:string|null)=>void,double:(part:string)=>void,delay?:number)=>{click(part:string):void;cancel():void};DRAG_THRESHOLD:number };
