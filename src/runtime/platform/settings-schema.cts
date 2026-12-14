// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Shared by the management UI, repository and runtime adapter. No active role.
const common={
  height:{label:'角色高度',type:'number',min:220,max:600,value:390},
  cursorScale:{label:'特殊鼠标大小（%）',type:'number',min:50,max:200,value:100},
  performanceMode:{label:'动画性能',type:'select',options:{economy:'节能',balanced:'均衡',smooth:'流畅'},value:'balanced'},
  edgePeekMode:{label:'侧边探头角度',type:'select',options:{horizontal:'水平 0°',upward:'轻斜探头（身体倾斜15°）'},value:'upward'},
  alwaysOnTop:{label:'保持置顶',type:'boolean',value:true},
  lockPosition:{label:'锁定位置',type:'boolean',value:false},lockSize:{label:'锁定大小',type:'boolean',value:false},
  toolbarAutoHide:{label:'悬停显示工具栏',type:'boolean',value:true},
  displayId:{label:'活动显示器',type:'display',value:'auto'},
  activityArea:{label:'活动范围',type:'select',options:{screen:'当前屏幕工作区',bottom:'屏幕底边',nearby:'放置位置附近'},value:'screen'},
  clickThrough:{label:'鼠标穿透',type:'boolean',value:false},focusMode:{label:'专注模式',type:'boolean',value:false},
  startPanel:{label:'启动时打开陪伴面板',type:'boolean',value:false},
  voiceSound:{label:'播放角色短语音',type:'boolean',value:true,group:'sound'},
  voiceVolume:{label:'短语音音量（%）',type:'number',min:0,max:100,value:45,group:'sound'},
  sceneSound:{label:'场景声音',type:'boolean',value:false,group:'sound'}
};
const behavior={
  behaviorMode:{label:'陪伴方式',type:'select',options:{fixed:'固定姿态',free:'自由活动'},value:'fixed'},
  careMode:{label:'养成强度',type:'select',options:{light:'轻养成',standard:'标准养成'},value:'light'},
  proactive:{label:'偶尔主动说话',type:'boolean',value:true},autoSleep:{label:'到时间自动休息',type:'boolean',value:true},
  sleepStart:{label:'入睡时间（小时）',type:'number',min:0,max:23,value:0},sleepEnd:{label:'起床时间（小时）',type:'number',min:0,max:23,value:7}
};
const appearance={adultMode:{label:'允许此角色使用私人成人素材',type:'boolean',value:false},sceneAutoBody:{label:'自动判断身体与子状态',type:'boolean',value:true}};
const values=fields=>Object.fromEntries(Object.entries(fields).map(([key,spec])=>[key,spec.value]));
function validate(patch,fields){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('设置格式无效');
  const result={};
  for(const [key,value] of Object.entries(patch)){
    const spec=fields[key];if(!spec)throw Error('设置字段无效：'+key);
    if(spec.type==='boolean'?typeof value!=='boolean':spec.type==='number'?(!Number.isInteger(value)||value<spec.min||value>spec.max):spec.type==='display'?!(typeof value==='string'&&/^(auto|-?\d+)$/.test(value)):!Object.hasOwn(spec.options||{},value))throw Error(spec.label+'的值无效');
    result[key]=value;
  }
  return result;
}
const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(value||{},key)).map(key=>[key,structuredClone(value[key])]));
const sections=['desktop','behavior','character','models','content'];
module.exports={common,behavior,appearance,values,validate,pick,sections};
