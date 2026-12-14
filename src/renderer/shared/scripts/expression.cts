// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketExpression=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const profiles={neutral:{eyes:'neutral',mouth:'neutral'},amused:{eyes:'happy',mouth:'happy'},puzzled:{eyes:'puzzled',mouth:'neutral'},surprised:{eyes:'surprised',mouth:'surprised'},shy:{eyes:'shy',mouth:'neutral',blush:true},displeased:{eyes:'stern',mouth:'stern'},tired:{eyes:'tired',mouth:'sad'},concern:{eyes:'sad',mouth:'neutral'},sleep:{eyes:'sleep',mouth:'neutral'},wry:{eyes:'wry',mouth:'neutral'},awkward:{eyes:'awkward',mouth:'surprised'},comic:{eyes:'comic',mouth:'happy'},comicCry:{eyes:'comicCry',mouth:'sad'}};
  const reactions=new Set(['wry','awkward','comic','comicCry']);
  Object.assign(profiles,{angry:{eyes:'angry',mouth:'stern'},crying:{eyes:'crying',mouth:'sad'},lookingUp:{eyes:'up',mouth:'neutral'},lookingDown:{eyes:'down',mouth:'neutral'},lookingLeft:{eyes:'look-left',mouth:'neutral'},lookingRight:{eyes:'look-right',mouth:'neutral'},staring:{eyes:'staring',mouth:'neutral'},relieved:{eyes:'relieved',mouth:'relieved'},breathless:{eyes:'tired',mouth:'breathless'},flushed:{eyes:'shy',mouth:'neutral',blush:true,blushVariant:'脸红'}});
  const names={neutral:'平静',amused:'开心微笑',puzzled:'疑惑',surprised:'惊讶',shy:'害羞',displeased:'不悦',tired:'疲惫',concern:'关心',wry:'苦笑',awkward:'为难',comic:'搞笑笑脸',comicCry:'玩笑式委屈',angry:'生气',crying:'难过落泪',lookingUp:'抬眼思考',lookingDown:'低头思索',lookingLeft:'看向左侧',lookingRight:'看向右侧',staring:'瞪视',relieved:'释然',breathless:'气喘',flushed:'脸红',sleep:'闭眼休息'};
  function selected(face={},settings={}){
    const p=profiles[settings.expression];if(!p||settings.expression==='auto'||face.emotion==='sleep'||face.dialogueActive)return face;
    const frame=String(face.mouth||'').match(/-([12])$/)?.[0]||'';
    return {...face,emotion:settings.expression,eyes:'eyes-'+p.eyes,mouth:'mouth-'+p.mouth+frame,blush:!!p.blush,blushVariant:p.blushVariant};
  }
  const aliases={happy:'amused',sad:'concern'};
  const valid=x=>profiles[aliases[x]||x]?aliases[x]||x:'neutral';
  const ruleVersion='2026-11-12.1';
  const localRules=[
    ['boundary', 'displeased', /别(?:再)?(?:碰|敲|拉|摸|拍|闹|乱)|手(?:拿|放|松)开|停手|不准|不要再|放开|够了|到此为止/],
    ['care', 'concern', /小心|别烫|别饿|你也吃|赶紧吃|站累|坐着|(?:地上|地板|路上|脚下).{0,3}滑|伤(?:到|着|在|口|势)|哪[儿里].{0,3}(?:疼|痛)|还有哪.{0,4}(?:疼|痛)|处理.{0,4}(?:伤|疼)|(?:疼|痛).{0,6}(?:处理|看看)|确认.{0,4}安全|你.{0,5}(?:安全|受伤)|别怕|不用慌/],
    ['awkward', 'awkward', /不知怎么说|有点尴尬|为难|这可难办|伤脑筋/],
    ['flushed', 'flushed', /(?:我(?:的)?脸|脸都|脸有点|脸也).{0,3}红了/],
    ['shy', 'shy', /不是不高兴|并不讨厌|(?:别|不要)这么夸我|(?:怪|有点|真让人|让我)(?:挺)?不好意思|(?:我|被你夸得).{0,3}(?:害羞|不好意思)|^\s*不好意思(?:啊|呢|的|了|$)/],
    ['surprise', 'surprised', /吓(?:了我|了)?一跳|让我(?:吃惊|惊讶)|我(?:很|真|有点)?(?:吃惊|惊讶)|怎么突然/],
    ['self-tired', 'tired', /(?:我|真|有点|确实).{0,3}(?:累|困)|歇一下|歇会/],
    ['happy', 'amused', /谢了|好吃|不错|我也想你|我也喜欢你|能陪你|挺高兴|真高兴/],
    ['question', 'puzzled', /怎么了|干啥|有事[吗么]|什么|哪[儿里]|手(?:往|放)哪|干嘛|(?:没|不)(?:听懂|明白|理解)/]
  ];
  function questionEvidence(clause){
    // Rhetorical reassurance and declarative pronouns are not requests for information.
    const text=clause.replace(/(?:想|要|爱).{0,4}(什么|哪[儿里])就.{0,4}\1|(?:我)?(?:还|又)?能(?:跑|去|躲|逃)(?:到)?哪[儿里](?:去)?|有(?:什么|啥)(?:好|可)(?:笑|怕|担心|客气|谢|感谢|害羞|道歉)(?:的)?|(?:有)?什么大不了(?:的)?|(?:这|那)?算什么|(?:不管|无论)(?:是)?(?:什么|哪[儿里])|(?:什么|哪[儿里])(?:都|也)/g,'');
    return /怎么了|干啥|干嘛|有事[吗么]|手(?:往|放)哪|(?:没|不)(?:听懂|明白|理解)|(?:是|说|指|叫|要|做|想|吃|喝|找|弄|看|玩|问|送|买|带|用|缺|发生了|有)什么|(?:去|在|到|从|往|放)哪[儿里]|^(?:什么|哪[儿里])/.test(text.trim());
  }
  function evidence(text){
    const clean=String(text||'').replace(/[“「『"‘].*?[”」』"’]/g,'');
    const subject=clean.replace(/(?:被你|你)(?:夸得|让我)/g,'我');
    for(const [id,emotion,pattern] of localRules){
      // Only unquoted speaker reactions are evidence for intimacy; apologies are ambiguous.
      for(const clause of clean.split(/[。！？!?；;，,\n]/)){
        if(!pattern.test(clause))continue;
        if(id==='question'&&!questionEvidence(clause))continue;
        if(['shy','flushed'].includes(emotion)&&(/(?:你|他|她|它|朋友|小猫|小狗|宠物).{0,5}(?:害羞|不好意思|脸.{0,3}红)|(?:没有|并不|不会|没|不)(?:觉得|会|是|再)?(?:害羞|不好意思|脸红)|对不起|抱歉|迟到|借过|打扰|来晚|没听清|弄错/.test(subject)))continue;
        return {rule:id,emotion};
      }
    }
    return null;
  }
  function infer(text){return evidence(text)?.emotion||'neutral';}
  const segmenter=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
  function boundaries(text){return new Set([0,...[...segmenter.segment(text)].map(s=>s.index+s.segment.length)]);}
  function readingTime(text){return Math.max(4200,2000+[...segmenter.segment(String(text))].length*220);}
  function isBlinking(now, sleeping = false) {
    return !sleeping && now % 5100 > 4950;
  }
  function breathingScale(now, sleeping = false) {
    return 1 + Math.sin(now / (sleeping ? 900 : 1300)) * .0025;
  }
  const mouthCycle = [0, 1, 0, 2, 0, 0, 1, 0];
  function mouthFrame(elapsed) {
    return mouthCycle[Math.floor(Math.max(0, elapsed) / 115) % mouthCycle.length];
  }
  class Player{
    constructor({policy=null}={}){this.policy=policy;this.pace=null;this.started=-Infinity;this.until=-Infinity;this.speechEnd=-Infinity;this.enter='neutral';this.settle='neutral';this.animation=null;this.idleSince=null;}
    paced(candidate,time,priority=false){
      const previous=this.pace;
      if(!previous){this.pace={emotion:candidate,at:time,time,lastElapsed:time};this.paceReason='initial';}
      else if(candidate===previous.emotion)this.paceReason='same-face';
      else if(priority||time-previous.at>=this.policy.minimumMs){this.pace={...previous,emotion:candidate,at:time};this.paceReason=priority?'priority':'minimum-reached';}
      else this.paceReason='short-candidate-merged';
      return this.pace.emotion;
    }
    start(line={},now=0){const text=String(line.spokenText??line.text??'');this.pace=null;this.expressionPriority=line.expressionPriority||null;this.external=null;this.dialogue=line.kind==='dialogue'||line.dialoguePlayback===true||['chat','local-fallback','important-event'].includes(line.source);this.held=line.holdUntilEnd===true;this.pausedAt=null;this.lineId=line.id;this.fullText=String(line.fullText||text);this.pageText=text;this.pageOffset=Number.isInteger(line.offset)?line.offset:0;this.presentation=null;this.presentationRevision=0;this.segmentKey='';if(line.presentation)this.patch(line.id,line.presentation,1);this.pageDuration=null;this.enter=valid(line.face?.reaction||line.emotion||line.expression||infer(text));this.settle=valid(line.face?.settle||line.emotion||line.expression||this.enter);if(reactions.has(this.settle))this.settle=this.settle==='comic'?'amused':'neutral';this.started=now;this.until=now+Math.min(6500,Math.max(2600,text.length*120));this.speechEnd=now+Math.min(5000,Math.max(650,text.replace(/[\s…。！？!?，,]/g,'').length*105));this.silent=!text.replace(/[\s…。]/g,'');this.animation=line.animation;this.idleSince=null;}
    patch(id,items,revision=1,now=null){if(id!==this.lineId||revision<=this.presentationRevision||!Array.isArray(items)||!items.length)return false;let cursor=0;for(const item of items){if(item.start!==cursor||!Number.isInteger(item.end)||item.end<=cursor||item.end>this.fullText.length||!Object.hasOwn(profiles,item.emotion)||!['none','face','activity'].includes(item.sweat))return false;cursor=item.end;}if(cursor!==this.fullText.length)return false;const cursorOffset=this.external?.offset||0;if(this.policy&&this.presentation&&cursorOffset>0){const past=this.presentation.filter(s=>s.start<cursorOffset).map(s=>({...s,end:Math.min(s.end,cursorOffset)}));const future=items.filter(s=>s.end>cursorOffset).map(s=>({...s,start:Math.max(s.start,cursorOffset)}));items=[...past,...future];}this.presentation=items;this.presentationRevision=revision;if(Number.isFinite(now))this.until=Math.max(this.until,now+2600);return true;}
    stop(){this.pace=null;this.held=false;this.dialogue=false;this.pausedAt=null;this.until=-Infinity;this.speechEnd=-Infinity;this.presentation=null;if(this.external)this.external.ended=true;}
    prepare(line){
      if(this.lineId===line.id&&this.external?.version>=(line.playbackVersion||1))return false;
      const pace=this.policy&&this.lineId===line.id?this.pace:null;this.start({...line,text:line.spokenText??line.text},0);if(pace)this.pace={...pace,lastElapsed:0};this.held=!!pace;this.until=-Infinity;this.speechEnd=-Infinity;
      this.progressBoundaries=boundaries(this.fullText);this.external={version:line.playbackVersion||1,seq:-1,elapsed:0,offset:0,speaking:false,ended:false};return true;
    }
    progress(page){
      const e=this.external;
      if(!e||e.ended||page.id!==this.lineId||page.version!==e.version||!Number.isInteger(page.seq)||page.seq<=e.seq||!['prepare','play','pause','resume','complete','end','close'].includes(page.phase)||!Number.isFinite(page.elapsed)||page.elapsed<0||!Number.isInteger(page.offset)||page.offset<0||page.offset>this.fullText.length||!this.progressBoundaries.has(page.offset)||page.phase!=='close'&&(page.elapsed<e.elapsed||page.offset<e.offset))return false;
      Object.assign(e,{seq:page.seq,elapsed:page.elapsed,offset:page.offset,speaking:page.speaking===true&&page.phase!=='pause'});
      if(page.phase==='end'&&this.policy&&page.offset<this.fullText.length){this.held=true;return true;}
      if(['end','close'].includes(page.phase)){this.stop();return true;}
      this.held=page.phase==='prepare'?!!(this.policy&&this.pace):page.offset>0;this.dialogue=true;
      this.started=0;this.speechEnd=e.speaking?Infinity:-Infinity;return true;
    }
    pause(now=0){if(this.pausedAt==null)this.pausedAt=now;}
    resume(now=0){if(this.pausedAt==null)return;const delta=Math.max(0,now-this.pausedAt);for(const key of ['started','until','speechEnd','segmentStarted'])if(Number.isFinite(this[key]))this[key]+=delta;this.pausedAt=null;}
    page(line,now=0){if(line.version)return this.progress(line);if(line.phase==='pause'){this.pause(now);return;}if(line.phase==='start'){if(this.lineId===line.id&&this.pausedAt!=null){this.resume(now);return;}this.start(line,now);this.pageDuration=Math.max(130,line.duration||0);this.speechEnd=now+this.pageDuration;this.until=Math.max(this.until,this.speechEnd+1400);}else{this.speechEnd=now;this.until=Math.min(this.until,now+1400);}}
    sample(now=0,sleeping=false,energy=100){
      const e=this.external&&!this.external.ended?this.external:null;now=e?e.elapsed:this.pausedAt??now;const elapsed=now-this.started,active=this.held||now<this.until;
      let segment=null;if(active&&this.presentation){const duration=this.pageDuration||Math.max(1,this.speechEnd-this.started),offset=e?Math.max(0,e.offset-1):this.pageOffset+Math.min(this.pageText.length-1,Math.floor(Math.max(0,now-this.started)/duration*this.pageText.length));segment=this.presentation.find(s=>offset>=s.start&&offset<s.end);if(segment){const key=segment.start+':'+segment.sweat;if(key!==this.segmentKey){this.segmentKey=key;this.segmentStarted=now;} }}
      const candidate=sleeping?'sleep':active?(segment?.emotion||(elapsed<500?this.enter:this.settle)):energy<18?'tired':'neutral';
      let emotion=candidate;
      if(this.policy&&this.dialogue&&!sleeping){
        if(active){let time=now;if(e&&this.pace){time=this.pace.time+Math.max(0,now-this.pace.lastElapsed);this.pace.time=time;this.pace.lastElapsed=now;}
          const priority=this.expressionPriority==='boundary'&&['displeased','angry'].includes(candidate)||this.expressionPriority==='harm'&&candidate==='concern';
          emotion=this.paced(candidate,time,priority);if(this.pace){this.pace.time=time;this.pace.lastElapsed=now;}
        }else if(e&&this.pace)emotion=this.pace.emotion;
      }else if(sleeping)this.pace=null;
      const p=profiles[emotion];const transition=active&&!e&&elapsed<110;
      const blink=!sleeping&&(transition||isBlinking(now));
      const speaking=active&&!sleeping&&!this.silent&&this.pausedAt==null&&(e?e.speaking:elapsed>=130&&now<this.speechEnd);
      const frame=speaking?mouthFrame(elapsed-130):0;
      const base=this.animation==='eat'&&speaking?'eat':p.mouth;
      let gaze=null;
      if(active||sleeping||energy<18)this.idleSince=null;
      else{
        if(this.idleSince===null)this.idleSince=now;
        const idle=now-this.idleSince;
        if(idle>=12000){const turn=Math.floor(idle/12000);if(idle%12000<600)gaze=turn%2?'look-left':'look-right';}
      }
      return {dialogueActive:active&&this.dialogue&&!sleeping,candidateEmotion:candidate,paceReason:this.paceReason,faceUntil:!sleeping&&emotion==='awkward'&&segment?.sweat==='face'?Date.now()+Math.max(0,3000-(now-this.segmentStarted)):0,emotion,eyes:'eyes-'+(blink?'blink':gaze||p.eyes),mouth:'mouth-'+base+(frame?'-'+frame:''),blush:p.blush&&!sleeping,blushVariant:p.blushVariant,speaking,active};
    }
  }
  // Absolute deadlines are shared by windows, but never stored in the pet save.
  class Effects{
    constructor(){this.clear();}
    clear(){this.faceUntil=0;this.activityUntil=0;}
    speak(line={},now=Date.now(),{sleeping=false,bathing=false}={}){
      if(sleeping||bathing){this.clear();return;}
      this.faceUntil=line.face?.reaction==='awkward'?now+3000:0;
      if(line.effects?.activitySweat===true)this.activityUntil=now+12000;
    }
    snapshot(now=Date.now(),{sleeping=false,bathing=false}={}){
      if(sleeping||bathing)this.clear();
      return {faceUntil:this.faceUntil>now?this.faceUntil:0,activityUntil:this.activityUntil>now?this.activityUntil:0};
    }
  }
  return {Player,Effects,profiles,names,selected,valid,infer,evidence,localRules,ruleVersion,boundaries,readingTime,isBlinking,breathingScale,mouthFrame};
});
