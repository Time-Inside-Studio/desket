const WINDOW=12000,THRESHOLD=4,CHANCE=.6,COOLDOWN=20000;
const lines={
  displeased:[
    '……站起来，坐下。你倒是给我个准话。',
    '刚坐稳又叫我起来。别拿我练口令。',
    '……差不多了吧。让我安稳待一会儿。'
  ],
  comicCry:[
    '……才坐下，又要起来？连歇脚的工夫都不给我啊。',
    '我这腿今天的活儿，是陪你一起一落？',
    '……椅子还没坐热呢。你就这么舍不得我歇着？'
  ],
  comic:[
    '哈，站、坐、站、坐……你这是给我安排训练了？',
    '再来两回，是不是该你跟着一起练了？',
    '行，这几下算热身。接下来换你，我喊口令。'
  ]
};
const posture=(pose:string)=>['standing','back-standing'].includes(pose)?'standing':['sitting','back-sitting'].includes(pose)?'sitting':null;
class PoseRepeat{
  private readonly random:()=>number;
  private times:number[]=[];
  private lastPose:string|null=null;
  private lastTrigger=-Infinity;
  constructor(random=Math.random){this.random=random;}
  reset(){this.times=[];this.lastPose=null;}
  record(from:string,to:string,now=Date.now(),enabled=true){
    const before=posture(from),after=posture(to);
    if(!enabled||!before||!after){this.reset();return null;}
    if(before===after)return null;
    if(this.lastPose&&this.lastPose!==before)this.reset();
    this.lastPose=after;
    this.times=this.times.filter(time=>now-time<=WINDOW&&now>=time);
    this.times.push(now);this.times=this.times.slice(-THRESHOLD);
    // Back views have no face layers; wait for a visible front-facing reaction.
    if(to.startsWith('back-')||this.times.length<THRESHOLD||now-this.lastTrigger<COOLDOWN||this.random()>=CHANCE)return null;
    const emotions=Object.keys(lines) as Array<keyof typeof lines>,emotion=emotions[Math.floor(this.random()*emotions.length)];
    const text=lines[emotion][Math.floor(this.random()*lines[emotion].length)];
    this.lastTrigger=now;this.times=[];
    return {text,emotion,face:{reaction:emotion,settle:emotion},
      presentation:[{start:0,end:text.length,emotion,sweat:'none',tail:emotion==='comic'?'happy':'low'}],
      source:'pose-repeat-easter-egg',kind:'local',event:'pose-repeat',provenance:'内置起坐彩蛋'};
  }
}
module.exports={PoseRepeat,lines,WINDOW,THRESHOLD,CHANCE,COOLDOWN};
