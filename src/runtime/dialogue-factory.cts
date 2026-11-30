// @ts-nocheck — Existing JavaScript contracts need explicit types.
// All role data is read from the selected package at construction time.
// Composition, Interaction and Canon are borrowed services owned by the caller.
function createDialogue({pack,canon:Canon,composition:Appearance,interaction}){
  if(!pack||!['bunji-v1','layered-v1'].includes(pack.manifest?.runtime?.adapter)||typeof Canon?.annotateLocal!=='function'||typeof Appearance?.restricted!=='function'||typeof Appearance?.wearing!=='function'||typeof interaction?.partForPose!=='function'||typeof interaction?.availableParts!=='function'||!interaction.labels)throw new TypeError('对白上下文缺少角色资料或服务');
  if(pack.manifest.runtime.adapter==='layered-v1')return require('./generic-dialogue.cjs').create(pack,Canon,{interaction});
  const bank=structuredClone(pack.read('interactionDialogue')),additions=structuredClone(pack.read('layeredDialogue'));
  const {labels,partForPose}=interaction;
function select(s,key,lines,evidence){
  if(!Array.isArray(lines)||lines.length===0)lines=[{text:'……先停一下。',emotion:'neutral'}];
  const cursor=Number.isSafeInteger(s.dialogueCursor?.[key])?s.dialogueCursor[key]:0;
  s.dialogueCursor??={};s.dialogueCursor[key]=(cursor+1)%lines.length;
  const textOf=line=>typeof line==='string'?line:line.text;
  const fresh=lines.findIndex((line,i)=>i>=cursor%lines.length&&!s.dialogueRecent?.includes(textOf(line)));
  let index=fresh>=0?fresh:cursor%lines.length;
  if(textOf(lines[index])===s.dialogueRecent?.at(-1)&&lines.length>1)index=(index+1)%lines.length;
  const raw=lines[index],line=structuredClone(typeof raw==='string'?{text:raw}:raw);s.dialogueCursor[key]=(index+1)%lines.length;
  s.dialogueRecent=[...(s.dialogueRecent||[]),line.text].slice(-6);
  return Canon.annotateLocal({...line,kind:line.kind||'adaptation',sourceIds:line.sourceIds||structuredClone(bank.evidence[evidence]||bank.evidence.home)},{settings:s.settings,story:s.story,scene:sceneFor(s)});
}
function sceneFor(s){
  if(['work','break','home','festival','bath'].includes(s.sceneLocation))return s.sceneLocation;
  const outfit=s.settings.outfit||'work';
  if(Appearance.restricted(s.settings)&&!s.settings.adultMode)return 'work';
  return outfit==='work'?(s.settings.helmet?'work':'break'):outfit==='matsuri'?'festival':['zenra','exposed'].includes(outfit)?'bath':'home';
}
function partBank(s,region,pose=s.settings.pose){
  region=partForPose(region,pose);
  if(!Object.hasOwn(labels,region)||!interaction.availableParts(pose).includes(region))throw new Error('未知点击部位');
  const scene=sceneFor(s);const outfit=s.sceneLocation?s.settings.outfit:scene==='work'||scene==='break'?'work':scene==='festival'?'matsuri':s.settings.outfit;
  const wear=s.settings.adultMode?(s.settings.wear||Appearance.wearing(s.appearanceEdits,s.settings)):'full',bankOutfit=wear==='shirtless'&&['torso','chest','nipples'].includes(region)?'hanra':outfit;
  const backGroup=({ears:'head',occiput:'occiput',back:'back',buttocks:'buttocks',hand:'limbs',legs:'limbs',feet:'limbs',tail:'tail'})[region];
  const back=pose?.startsWith('back-')&&backGroup;
  const extra=back?additions.back[backGroup]:additions.outfits[bankOutfit]?.[region]||additions.outfits[bankOutfit]?.general;
  if(extra){
    const category=back?'back':bankOutfit,group=back?backGroup:additions.outfits[bankOutfit][region]?region:'general';
    const authored=extra.map((line,i)=>({...line,id:`layered-${category}-${group}-${i+1}`,kind:'adaptation',sourceIds:line.sourceIds||[],provenance:additions.provenance,face:{reaction:line.emotion,settle:line.emotion}}));
    return {lines:authored,key:`layered:${category}:${group}`,evidence:'home',scene,part:region,outfit,helmet:outfit==='work'&&!!s.settings.helmet,pose};
  }
  const group=bankOutfit==='work'?bank.outfits.work[s.settings.helmet?'helmet':'bare']:bank.outfits[bankOutfit]||bank.outfits.casual;
  const aliases={crown:['crown','head'],ears:['ears'],nose:['nose'],chin:['chin'],nipples:['nipples']};
  const candidates=aliases[region]||[region];
  const lines=candidates.map(key=>group?.[key]).find(value=>Array.isArray(value))||bank.defaults?.[region]||bank.defaults?.torso;
  return {lines,key:`${bankOutfit}:${bankOutfit==='work'&&s.settings.helmet?'helmet':'bare'}:${region}`,evidence:scene==='bath'?'home':scene,scene,part:region,outfit,helmet:outfit==='work'&&!!s.settings.helmet};
}
function part(s,region,pose=s.settings.pose){
  const {lines,key,evidence,...context}=partBank(s,region,pose);
  return {...select(s,key,lines,evidence),...context};
}
function action(s,key){return select(s,'action:'+key,bank.actions[key]||bank.actions.hello,sceneFor(s)==='festival'?'festival':s.settings.outfit==='work'?'work':'home');}
function context(s,key,base){
  const texts={repeat:['听见了，等一下。','手先放好。有话就说。','别一直戳。'],afterMeal:['刚吃过。你也吃好了？','饭吃了就歇会儿。别催。','够了。晚点再说吃的。'],tired:['……有点累。让我坐会儿。','有事就说。……我听着。','……歇好了再陪你。'],sleep:['……嗯。让我再歇一会儿。','……睡醒再说。'],hungry:['……先把饭吃了。','饿了。……去看看有什么吃的。'],familiar:['……来了？旁边有地方，坐。','有话就说。……我在听。','……这儿给你留着。']};
  const result=select(s,'context:'+key,(texts[key]||texts.repeat).map(text=>({text,emotion:key==='repeat'?'displeased':key==='tired'||key==='sleep'?'tired':'concern'})),'home');
  return {...base,...result,id:result.id,provenance:result.provenance,face:{reaction:result.emotion,settle:result.emotion},sourceIds:result.sourceIds};
}
// partBank is public: callers must not be able to edit the stored bank.
return {part,partBank:(...args)=>structuredClone(partBank(...args)),action,context,sceneFor};
}
module.exports={createDialogue};
