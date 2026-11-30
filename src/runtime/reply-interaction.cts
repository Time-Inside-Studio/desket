// @ts-nocheck — Existing JavaScript contracts need explicit types.
const protectedReply=line=>line?.bodyInteraction===true||['chat','local-fallback','pose-repeat-easter-egg','appearance-manual'].includes(line?.source);

class ReplyInteractionGuard{
  constructor(){this.current=null;}
  blocked(requestPending=false){return !!requestPending||!!this.current;}
  exclusive(){return this.current?.source==='pose-repeat-easter-egg';}
  begin(owner,line){
    const length=String(line.spokenText??line.text??'').length;
    this.current=protectedReply(line)&&length?{owner,id:line.id,version:line.playbackVersion||1,length,source:line.source}:null;
  }
  finish(owner,id){
    if(!this.current||this.current.owner!==owner||this.current.id!==id)return false;
    this.current=null;return true;
  }
  progress(owner,page){
    const current=this.current;
    if(!current||page.id!==current.id||page.version!==current.version)return false;
    if(this.exclusive()&&page.offset!==current.length)return false;
    if(page.phase!=='close'&&!(page.phase==='end'&&page.offset===current.length))return false;
    return this.finish(owner,page.id);
  }
  clear(owner){
    if(!this.current||owner!==undefined&&this.current.owner!==owner)return false;
    this.current=null;return true;
  }
}
module.exports={ReplyInteractionGuard,protectedReply};
