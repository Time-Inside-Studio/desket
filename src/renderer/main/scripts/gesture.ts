// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketGesture=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  // Delay a single click so a double click never performs both actions.
  class Clicks {
    constructor(single,double,delay=280){this.single=single;this.double=double;this.delay=delay;this.timer=null;this.pending=null;}
    click(part){if(this.timer){clearTimeout(this.timer);this.timer=null;this.pending=null;this.double(part);return;}this.pending=part;this.timer=setTimeout(()=>{this.timer=null;const p=this.pending;this.pending=null;this.single(p);},this.delay);}
    cancel(){clearTimeout(this.timer);this.timer=null;this.pending=null;}
  }
  return {Clicks,DRAG_THRESHOLD:6};
});
