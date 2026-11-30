// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Window motion in DIP, integrated with elapsed time rather than rounded frame steps.
class Motion {
  constructor(x=0){this.x=x;this.v=0;this.direction=1;this.turnUntil=0;}
  reset(x){this.x=x;this.v=0;this.turnUntil=0;}
  step(dt,{moving=false,min=-Infinity,max=Infinity,now=0,speed=28}={}){
    if(max<=min){this.x=min;this.v=0;return {x:this.x,speed:0,walking:false,direction:this.direction,turning:false};}
    dt=Math.min(.1,Math.max(0,dt));
    const remaining=this.direction>0?max-this.x:this.x-min;
    const target=moving&&now>=this.turnUntil?this.direction*Math.min(speed,Math.sqrt(Math.max(0,remaining)*2*150)):0;
    const accel=Math.abs(target)<Math.abs(this.v)?150:100,delta=target-this.v,t=Math.min(dt,Math.abs(delta)/accel),a=Math.sign(delta)*accel;
    this.x+=this.v*t+a*t*t/2+target*(dt-t);this.v+=a*t;
    if(Math.abs(this.v-target)<.0001)this.v=target;
    if(this.x<min||this.x<=min+.02&&this.direction<0){this.x=min;this.v=0;if(moving){this.direction=1;this.turnUntil=now+380;}}
    if(this.x>max||this.x>=max-.02&&this.direction>0){this.x=max;this.v=0;if(moving){this.direction=-1;this.turnUntil=now+380;}}
    return {x:this.x,speed:Math.abs(this.v),walking:Math.abs(this.v)>.5,direction:this.direction,turning:now<this.turnUntil};
  }
}
module.exports={Motion};
// Compatibility for older callers; the production runtime borrows the plugin.
for(const key of ['Behavior','Orientation'])Object.defineProperty(module.exports,key,{enumerable:true,get:()=>require('./plugins/routine-policy.cjs')[key]});
