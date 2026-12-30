// Trusted, declarative contributions. Renderers and commands remain host-owned;
// plugins cannot inject HTML, paths, scripts or implicit active-role targets.
const Schema=require('./settings-schema.cjs');
const BLOCKS={
  desktop:{scope:['platform','role'],section:['desktop'],fields:Object.keys(Schema.common).filter(k=>!Schema.common[k].group)},
  voice:{scope:['platform','role'],section:['sound','desktop'],fields:['voiceSound','voiceVolume']},
  sound:{scope:['platform','role'],section:['sound','desktop'],fields:['sceneSound']},
  care:{scope:['role'],section:['behavior']},
  relationship:{scope:['role'],section:['character']},
  routine:{scope:['role'],section:['behavior'],fields:Object.keys(Schema.behavior).filter(k=>k!=='careMode')},
  appearance:{scope:['role'],section:['character']},
  scene:{scope:['role'],section:['content']},
  proactive:{scope:['role'],section:['proactive']},
  memory:{scope:['role'],section:['models','content']},
  chat:{scope:['role'],section:['models']},
  presentationModel:{scope:['role'],section:['models']},
  worldbook:{scope:['role'],section:['content']}
};
function validate(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.id!=='string'||!/^[-a-z0-9.]{1,80}$/.test(value.id)||typeof value.label!=='string'||!value.label.trim()||value.label.length>80)throw Error('界面贡献标识或名称无效');
  const out:{id:string;label:string;kind:string;scope:string;page?:string;command?:string;block?:string;section?:string}={id:value.id,label:value.label,kind:value.kind,scope:value.scope};
  if(value.kind==='navigation'){
    if(value.scope!=='platform'||!['runtime','graph'].includes(value.page))throw Error('导航贡献目标无效');out.page=value.page;
  }else if(value.kind==='action'){
    if(value.scope!=='role'||!['launch','library','story'].includes(value.command))throw Error('角色操作贡献无效');out.command=value.command;
  }else if(value.kind==='settings'){
    const block=BLOCKS[value.block];if(!block||!block.scope.includes(value.scope)||!block.section.includes(value.section)||value.scope==='platform'&&(value.block==='desktop'?value.section!=='desktop':value.section!=='sound')||value.scope==='role'&&['voice','sound'].includes(value.block)&&value.section!=='desktop')throw Error('设置贡献目标无效');
    out.block=value.block;out.section=value.section;
  }else throw Error('界面贡献类型无效');
  return Object.freeze(out);
}
const has=(ui,block,scope='role')=>ui.items.some(i=>i.kind==='settings'&&i.scope===scope&&i.block===block);
function fields(ui,scope='role'){return ui.items.filter(i=>i.kind==='settings'&&i.scope===scope).flatMap(i=>BLOCKS[i.block].fields||[]).filter(k=>Object.hasOwn(Schema.common,k));}
function assertRevision(ui,revision){if(revision!==undefined&&revision!==ui.revision)throw Error('插件入口已改变，请放弃旧草稿并重新打开设置');}
function guard(ui,command,input){
  assertRevision(ui,input.uiRevision);
  const requireBlock=(block,scope='role')=>{if(!has(ui,block,scope))throw Error('对应插件已停用，设置或操作入口已撤销；请在插件重新启用');};
  if(command==='defaults')for(const key of Object.keys(input.patch||{})){if(!fields(ui,'platform').includes(key))throw Error('对应插件已停用，设置入口已撤销');}
  if(command==='pet-size')requireBlock('desktop');
  if(command==='role-save'){
    if(input.changes!==undefined){
      if(!input.changes||typeof input.changes!=='object'||Array.isArray(input.changes))throw Error('设置格式无效');
      return Object.fromEntries(Object.entries(input.changes).map(([section,patch])=>[section,guard(ui,command,{section,patch})]));
    }
    const patch=input.patch||{};
    if(input.section==='proactive')requireBlock('proactive');
    if(input.section==='desktop'){const allowed=fields(ui);if(!allowed.length)throw Error('桌面设置入口已撤销');for(const key of Object.keys(patch)){if(key==='quickMenu'){requireBlock('desktop');continue;}if(!allowed.includes(key))throw Error('对应插件已停用，设置入口已撤销');}return {desktopFields:allowed};}
    if(input.section==='behavior'&&Object.hasOwn(patch,'careMode'))requireBlock('care');
    if(input.section==='character'&&patch.character&&Object.keys(patch.character).length)requireBlock('relationship');
    if(input.section==='behavior'&&Object.keys(patch).some(k=>k!=='careMode'))requireBlock('routine');
    if(input.section==='character'&&patch.appearance)requireBlock('appearance');
    if(input.section==='content'){if(patch.content)requireBlock('scene');if(patch.book)requireBlock('worldbook');if(Object.hasOwn(patch,'automaticMemory'))requireBlock('memory');return {contentMemoryEnabled:has(ui,'memory')};}
    if(input.section==='models'){if(Object.keys(patch.models||{}).some(p=>p!=='qq'))throw Error('请从“设置 → AI 聊天”保存全局 API，角色 API 设置入口已撤销');return {modelPurposes:['qq']};}
  }
  if(command==='proactive-preview')requireBlock('proactive');
  if(command.startsWith('worldbook-')||command.startsWith('collection-book-'))requireBlock('worldbook');
  if(command==='open-content'&&input.tab==='library'&&!ui.items.some(i=>i.kind==='action'&&i.command==='library'))throw Error('互动台词入口已撤销，请启用角色与素材库');
  if(command==='open-content'&&input.tab==='story'&&!ui.items.some(i=>i.kind==='action'&&i.command==='story'))throw Error('剧情播放入口已撤销，请启用剧情播放插件');
  return {};
}
module.exports={validate,has,fields,guard,assertRevision};
