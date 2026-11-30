// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DesketVoice=api;
})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  const tones={neutral:[1,1],amused:[1.07,1],comic:[1.1,.9],surprised:[1.13,1],puzzled:[1.02,.9],shy:[.96,.8],flushed:[.96,.8],concern:[.96,.85],tired:[.92,.75],displeased:[.94,.9],angry:[.96,1],crying:[.94,.75],comicCry:[1.03,.8]};
  class Rhythm{
    constructor(){this.settings={voiceSound:true,voiceVolume:45};this.start(null);}
    configure(settings){this.settings={...this.settings,...settings};}
    start(line){this.line=line;this.offset=line?.offset||0;this.last=-Infinity;this.single=false;this.hugToken=null;}
    get enabled(){return this.settings.voiceSound&&this.settings.voiceVolume>0&&!this.settings.focusMode&&!this.settings.clickThrough;}
    progress(packet,now){
      if(!this.line||packet.id!==this.line.id||packet.version!==(this.line.playbackVersion||1))return null;
      const before=this.offset;this.offset=Math.max(before,packet.offset||0);
      if(!this.enabled||!packet.speaking||!['play','resume'].includes(packet.phase)||this.offset<=before)return null;
      if(this.line.source==='desktop-hug')return null;
      const text=String(this.line.fullText??this.line.spokenText??this.line.text??'');
      if(!/[\p{L}\p{N}]/u.test(text.slice(before,this.offset)))return null;
      if(['desktop-voice','desktop-hug'].includes(this.line.source)&&this.single)return null;
      const emotion=this.line.presentation?.find(s=>this.offset>s.start&&this.offset<=s.end)?.emotion||this.line.face?.reaction||this.line.emotion||'neutral';
      const [rate,gain]=tones[emotion]||tones.neutral;
      if(now-this.last<Math.max(370,.332/rate*1000+35))return null;
      this.last=now;this.single=true;
      return {rate,gain:gain*this.settings.voiceVolume/100,kind:'speech',emotion};
    }
    hug(event,now){
      if(!this.enabled||!event||event.type!=='hug'||event.id!==this.line?.id||event.token===this.hugToken||now<event.start||now>=event.start+event.duration)return null;
      this.hugToken=event.token;this.last=now;this.single=true;
      return {rate:.96,gain:.8*this.settings.voiceVolume/100,kind:'hug',emotion:'amused'};
    }
  }
  class Player{
    constructor({url=null,onError=()=>{}}={}){
      this.rhythm=new Rhythm();this.onError=onError;this.buffer=null;this.context=null;this.node=null;this.loading=null;this.error='';this.stats={played:0,speech:0,hug:0};
      this.url=url;
    }
    async load(){
      if(this.loading)return this.loading;
      this.loading=(async()=>{
        this.context=new (globalThis.AudioContext||globalThis.webkitAudioContext)();
        if(!this.url){const pack=await globalThis.desket.characterPack();if(!pack.presentation.voice)return false;this.url=globalThis.desket.characterAsset(pack.presentation.voice);}
        const response=await fetch(this.url);if(!response.ok)throw Error('Voice asset unavailable');
        this.buffer=await this.context.decodeAudioData(await response.arrayBuffer());return true;
      })().catch(()=>{this.error=globalThis.desketI18n?.t(($) => $['core-toolbar-voice-failed'])||'角色短语音未能加载，请检查音效文件。';this.onError(this.error);return false;});
      return this.loading;
    }
    configure(settings){this.rhythm.configure(settings);if(!this.rhythm.enabled)this.stop();}
    start(line){this.stop();this.rhythm.start(line);}
    progress(packet,now=performance.now()){
      if(['pause','close','end','prepare'].includes(packet.phase))this.stop();
      // A late decode or resumed audio device never replays an old syllable.
      const cue=this.rhythm.progress(packet,now);if(cue)this.play(cue);
    }
    hug(event,now=Date.now()){
      const cue=this.rhythm.hug(event,now);
      if(cue){this.rhythm.last=performance.now();this.play(cue,true);}
    }
    play(cue,replace=false){
      const context=this.context;if(!this.buffer||!context||!this.rhythm.enabled)return false;
      if(context.state!=='running'){void context.resume().catch(()=>{});return false;}
      if(this.node&&!replace)return false;
      this.stop();
      const source=context.createBufferSource(),gain=context.createGain(),start=context.currentTime;
      source.buffer=this.buffer;source.playbackRate.value=cue.rate;
      const duration=this.buffer.duration/cue.rate;
      gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(cue.gain,start+.008);
      gain.gain.setValueAtTime(cue.gain,start+Math.max(.009,duration-.018));gain.gain.linearRampToValueAtTime(0,start+duration);
      source.connect(gain);gain.connect(context.destination);
      const node={source,gain};this.node=node;
      source.onended=()=>{source.disconnect();gain.disconnect();if(this.node===node)this.node=null;};source.start();
      this.stats.played++;this.stats[cue.kind]++;this.stats.last=cue;
      return true;
    }
    stop(){
      if(!this.node)return;
      const {source,gain}=this.node;this.node=null;const at=this.context.currentTime;
      gain.gain.cancelScheduledValues(at);gain.gain.setValueAtTime(gain.gain.value,at);gain.gain.linearRampToValueAtTime(0,at+.012);
      try{source.stop(at+.013);}catch{}
    }
    dispose(){this.stop();void this.context?.close().catch(()=>{});}
  }
  return {Rhythm,Player,tones};
});
