// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const {CharacterPack}=require('../dist/runtime/character-pack.cjs');
function createStaticPack({root,image,name,characterId}){
  root=path.resolve(root);if(fs.existsSync(root))throw Error('目标目录已存在，不覆盖已有资源。');
  const bytes=fs.readFileSync(image);if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('角色图片必须是 PNG。');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);if(!width||!height||width>2048||height>2048)throw Error('PNG 尺寸须在 1–2048 像素之间。');
  fs.mkdirSync(root,{recursive:true});fs.writeFileSync(path.join(root,'body.png'),bytes);
  const write=(file,value)=>fs.writeFileSync(path.join(root,file),JSON.stringify(value,null,2)+'\n');
  const entrypoints={appearance:'appearance.json',profile:'profile.json',persona:'persona.json',appearanceRules:'appearance-rules.json',interactionRules:'interaction-rules.json',behavior:'behavior.json'};
  write('character-pack.json',{formatVersion:2,packageType:'character',characterId,name,packageVersion:'1.0.0',identity:{actor:name},runtime:{adapter:'layered-v1'},presentation:{latinName:characterId.toUpperCase(),avatar:'body.png'},capabilities:{poses:['standing']},entrypoints});
  write(entrypoints.appearance,{version:1,scenes:{},composition:{version:1,assets:{body:{file:'body.png',label:name,category:'body',pose:'standing',outfit:'base',x:0,y:0,width,height,order:10,restricted:false}},poses:{standing:{width,height,contentTop:0,bodies:{base:{default:'body'}},headwear:{},waist:{},eyes:{},mouths:{},expressionEyes:{},expressionMouths:{},runtimeEyes:{},runtimeMouths:{neutral:[]},runtimeEffects:{}}}}});
  write(entrypoints.profile,{name,identity:{name,summary:name+'是一位桌面伙伴。请在此补充该角色的人设、经历和说话方式。'}});
  write(entrypoints.persona,{defaultPersona:'你是'+name+'，按角色资料与用户相处，不推断未声明关系或经历。',legacyPersona:'无',roleInstruction:'扮演'+name+'，依据本包角色资料自然回应。',evidenceInstruction:'角色资料优先于错误历史；未知事实不编造，不冒充原作引文。',responseInstruction:'只输出角色回应，不输出系统分析；依据当前角色口吻表达。',fallbackText:'这件事我还不了解。'});
  write(entrypoints.appearanceRules,{poseNames:{standing:'站立'},outfitNames:{base:'默认外观'},headNames:{none:'无'},waistNames:{none:'无'},defaults:{pose:'standing',outfit:'base',headwear:'none',waist:'none'},restrictedOutfits:[]});
  write(entrypoints.interactionRules,{labels:{crown:'头顶',torso:'身体'},regions:{standing:[['crown',[[0,0],[1,0],[1,.25],[0,.25]]],['torso',[[0,.25],[1,.25],[1,1],[0,1]]]]},fallbackParts:{standing:'torso'},backOnly:[]});
  write(entrypoints.behavior,{actions:{hello:[{text:'你好，我是'+name+'。',emotion:'neutral'}],feed:[{text:'谢谢你。',emotion:'amused'}],play:[{text:'一起玩一会儿吧。',emotion:'amused'}],pet:[{text:'我在这里。',emotion:'neutral'}],rest:[{text:'休息一会儿。',emotion:'tired'}],wake:[{text:'醒来了。',emotion:'neutral'}]},touch:{crown:[{text:'嗯？',emotion:'neutral'}],torso:[{text:'我在听。',emotion:'neutral'}]},contexts:{repeat:['听见了。'],sleep:['让我休息一会儿。'],tired:['有些累了。'],hungry:['有点饿。'],afterMeal:['刚吃过。'],familiar:['我在这里。']},home:[{id:'home',tag:'general',text:'你好，我是'+name+'。',note:'',sourceIds:[]}]});
  return new CharacterPack(root).validate();
}
module.exports={createStaticPack};
if(require.main===module)try{const [root,image,characterId,name]=process.argv.slice(2);if(!name)throw Error('用法：node tools/create-character-pack.cts <新目录> <PNG> <角色ID> <名称>');console.log(JSON.stringify(createStaticPack({root,image,characterId,name}),null,2));}catch(error){console.error(error.message);process.exitCode=1;}
