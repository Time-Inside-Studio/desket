type ReplyLine = {id:string; text?:string; spokenText?:string; source:string; playbackVersion?:number; bodyInteraction?:boolean};
const protectedReply=(line:ReplyLine)=>line?.bodyInteraction===true||['chat','local-fallback','pose-repeat-easter-egg','appearance-manual'].includes(line?.source);

class ReplyInteractionGuard{
  current:{owner:unknown;id:string;version:number;length:number;source:string}|null=null;
  blocked(requestPending=false){return !!requestPending||!!this.current;}
  exclusive(){return this.current?.source==='pose-repeat-easter-egg';}
  begin(owner:unknown,line:ReplyLine){
    const length=String(line.spokenText??line.text??'').length;
    this.current=protectedReply(line)&&length?{owner,id:line.id,version:line.playbackVersion||1,length,source:line.source}:null;
  }
  finish(owner:unknown,id:string){
    if(!this.current||this.current.owner!==owner||this.current.id!==id)return false;
    this.current=null;return true;
  }
  progress(owner:unknown,page:{id:string;version:number;offset:number;phase:string}){
    const current=this.current;
    if(!current||page.id!==current.id||page.version!==current.version)return false;
    if(this.exclusive()&&page.offset!==current.length)return false;
    if(page.phase!=='close'&&!(page.phase==='end'&&page.offset===current.length))return false;
    return this.finish(owner,page.id);
  }
  clear(owner?:unknown){
    if(!this.current||owner!==undefined&&this.current.owner!==owner)return false;
    this.current=null;return true;
  }
}
module.exports={ReplyInteractionGuard,protectedReply};
