// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Shared platform view preferences. No role save or identity mutation.
const FORMAT='pet-graph-views',MAX_GROUPS=40,FILE='graph-views.json';
const path=require('node:path'),crypto=require('node:crypto');
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e7;
const id=v=>typeof v==='string'&&v.length>0&&v.length<=600&&!v.includes('\0');
const point=(p,size)=>Array.isArray(p)&&p.length===size&&p.every(finite);
function entry(v){
 if(!object(v)||Object.keys(v).some(k=>!['groupId','positions','viewport','spatial','selected','flat','spoilers'].includes(k))||!id(v.groupId)||v.groupId.length>160||!object(v.positions)||Object.keys(v.positions).length>300)throw Error('关系网视图格式无效');
 for(const [key,p]of Object.entries(v.positions))if(!id(key)||!object(p)||Object.keys(p).some(k=>!['point','fixed'].includes(k))||!point(p.point,2)||typeof p.fixed!=='boolean')throw Error('关系网节点位置无效');
 if(v.viewport!==null&&(!object(v.viewport)||Object.keys(v.viewport).some(k=>!['zoom','position'].includes(k))||!finite(v.viewport.zoom)||v.viewport.zoom<.001||v.viewport.zoom>1000||!point(v.viewport.position,2)))throw Error('关系网视角无效');
 if(v.selected!==null&&!id(v.selected)||typeof v.flat!=='boolean'||typeof v.spoilers!=='boolean')throw Error('关系网选择无效');
 if(v.spatial!==null){const s=v.spatial;if(!object(s)||Object.keys(s).some(k=>!['camera','target','positions'].includes(k))||!point(s.camera,3)||!point(s.target,3)||!object(s.positions)||Object.keys(s.positions).length>305||Object.entries(s.positions).some(([key,p])=>!id(key)||!point(p,3)))throw Error('关系网立体视图无效');}
 return v;
}
function validate(v){
 if(v===undefined)return {format:FORMAT,version:1,entries:[]};
 if(!object(v)||Object.keys(v).some(k=>!['format','version','entries'].includes(k))||v.format!==FORMAT||v.version!==1||!Array.isArray(v.entries)||v.entries.length>MAX_GROUPS||Buffer.byteLength(JSON.stringify(v))>2*1024*1024)throw Error('关系网视图存档无效，原文件已保留');
 const seen=new Set();for(const e of v.entries){entry(e);if(seen.has(e.groupId))throw Error('关系网分类视图重复');seen.add(e.groupId);}return v;
}
function stored(settings){
 if(settings?.root){const Safe=require('./settings-repository.cjs'),bytes=Safe.readSafe(settings.root,path.join(settings.root,FILE));return {all:validate(bytes===null?settings.core().data.graphViews:JSON.parse(bytes)),revision:crypto.createHash('sha256').update(bytes||'').digest('hex')};}
 return {all:validate(settings?.core().data.graphViews)};
}
const legacy=()=>Object.entries(require('./series-identities.cjs').legacyEntities).map(([a,b])=>['entity:example-work:'+a,'entity:example-work:'+b]);
function migrate(value){
 if(!value||value.groupId!=='example-work')return value;
 for(const [old,next]of legacy()){
  for(const positions of [value.positions,value.spatial?.positions])if(positions?.[old]&&!positions[next]){positions[next]=positions[old];delete positions[old];}
  if(value.selected===old)value.selected=next;
 }return value;
}
function warnings(value){return value?.groupId==='example-work'?legacy().filter(([old])=>value.positions?.[old]||value.spatial?.positions?.[old]).map(([,next])=>(require('./series-identities.cjs').name(next.slice('entity:example-work:'.length))||'人物')+'的旧位置存在冲突，两份位置均已保留；当前使用统一身份位置。'):[];}
function read(settings,groupId){return migrate(structuredClone(stored(settings).all.entries.find(e=>e.groupId===groupId)||null));}
function save(settings,groupId,value){
 if(typeof settings?.writeCore!=='function')throw Error('当前资料库不可保存视图');
 if(value!==null){entry(value);if(value.groupId!==groupId)throw Error('关系网视图分类不一致');}
 // Re-read at commit time, preserving profile edits and unrelated settings.
 const current=stored(settings),all=structuredClone(current.all);all.entries=all.entries.filter(e=>e.groupId!==groupId);if(value)all.entries.push(structuredClone(value));validate(all);
 if(settings.root)require('./settings-repository.cjs').atomic(settings.root,path.join(settings.root,FILE),all,current.revision);
 else{const {data,revision}=settings.core();data.graphViews=all;settings.writeCore(data,revision);}return {ok:true};
}
module.exports={FORMAT,FILE,validate,entry,read,save,migrate,warnings};
