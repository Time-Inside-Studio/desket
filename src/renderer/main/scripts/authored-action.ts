// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketAuthoredAction=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  function choose(rows,query){
    const tag=query.dragging&&!query.edgePose?'drag':query.sleeping?'sleep':query.walking?'walk':query.seated?'sit':'idle';
    const expression=tag==='sleep'&&query.expression==='sleep'?'neutral':query.expression;
    const matching=rows.filter(r=>r.pose===query.pose&&r.outfit===query.outfit&&r.expression===expression);
    return matching.find(r=>r.action===tag)||(tag==='sleep'?null:matching.find(r=>r.action==='idle'))||null;
  }
  class Player{
    constructor(rows,load){this.rows=Array.isArray(rows)?rows:[];this.load=load;this.serial=0;this.key=null;this.value=null;this.started=0;this.pending=false;this.retryAt=0;this.lastNow=0;}
    clear(){if(this.key!==null){this.serial++;this.key=null;this.value=null;this.pending=false;this.retryAt=0;}}
    frame(query,now){
      this.lastNow=now;
      if(!query.enabled){this.clear();return null;}
      const row=choose(this.rows,query);if(!row){this.clear();return null;}
      if(this.key!==row){this.serial++;this.key=row;this.value=null;this.started=now;this.pending=false;this.retryAt=0;}
      if(!this.value&&!this.pending&&now>=this.retryAt){const serial=++this.serial;this.pending=true;
        Promise.resolve().then(()=>Promise.all(row.files.map(this.load))).then(images=>{if(this.serial===serial&&images.length){this.pending=false;this.value={row,images};this.started=null;}}).catch(()=>{if(this.serial===serial){this.pending=false;this.retryAt=this.lastNow+2000;}});
      }
      if(!this.value)return null;
      if(this.started===null)this.started=now;
      const raw=Math.floor(Math.max(0,now-this.started)*row.fps/1000),index=row.loop?raw%this.value.images.length:Math.min(raw,this.value.images.length-1);
      return {image:this.value.images[index],action:row.action,index};
    }
  }
  return {choose,Player};
});
