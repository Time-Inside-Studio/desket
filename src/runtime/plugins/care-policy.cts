const HOUR=3600000;
const clamp=(n,lo=0,hi=100)=>Math.min(hi,Math.max(lo,Number(n)||0));
function advance(s,now,offline,sleeping){
  const light=s.settings.careMode!=='standard';
  let cursor=Math.max(s.lastUpdated,now-(offline&&light?2:72)*HOUR);
  while(cursor<now){
    const boundary=new Date(cursor);boundary.setMinutes(60,0,0);
    const end=Math.min(now,boundary.getTime(),s.sleepOverride?.until>cursor?s.sleepOverride.until:Infinity),hours=(end-cursor)/HOUR;
    s.hunger=clamp(s.hunger-hours*(light?1.5:3),light?Math.min(s.hunger,35):0);
    s.energy=clamp(s.energy+hours*(sleeping(s,cursor)?12:light?-.6:-1.2),light?Math.min(s.energy,30):0);
    s.cleanliness=clamp((s.cleanliness??85)-hours*(light?1:2),light?Math.min(s.cleanliness??85,40):0);
    cursor=end;
  }
  s.lastUpdated=now;return s;
}
function ready(s,action,now,cooldowns){
  const cooldown=cooldowns[action]??({feed:60000,pet:10000,play:60000}[action]||0);
  if(Number.isFinite(s.interactions[action])&&now-s.interactions[action]<cooldown)return 'cooldown';
  if(action==='play'&&s.energy<15)return 'tired';
  if(action==='feed'&&s.hunger>94)return 'full';
  return '';
}
function apply(s,action,now){
  s.interactions[action]=now;
  if(action==='wine')s.energy=clamp(s.energy-2);
  if(action==='drink')s.energy=clamp(s.energy+2);
  if(action==='massage')s.energy=clamp(s.energy+4);
  if(action==='groom'||action==='bath')s.cleanliness=clamp(s.cleanliness+(action==='groom'?8:35));
  if(action==='feed')s.hunger=clamp(s.hunger+20);
  if(action==='play'){s.energy=clamp(s.energy-6);s.hunger=clamp(s.hunger-3);}
}
module.exports={advance,ready,apply};
