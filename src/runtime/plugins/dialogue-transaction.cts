// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Dialogue transaction belongs to the plugin. The explicit ports provide the
// host's windows, storage and existing appearance/session adapters.
const crypto=require('node:crypto');
function committedUser(pending){
  const {draft:_draft,draftBroadcast:_broadcast,modelAttempt:_attempt,phase:_phase,phaseStarted:_started,...row}=pending;
  return {...row,role:'user'};
}
async function sendChat(c,text,options={},ownedSignal){
    if(c.replyInteraction.exclusive())return {error:'等'+c.characterPack.manifest.name+'把这句说完，再继续互动。'};
    if(c.clearingChat)return {error:'正在清理聊天记录，请稍后再发送。'};
    c.lastInteraction=Date.now();
    let input;try{input=c.ChatInput.normalize(text);}catch(error){return {error:error.message};}
    if(options.channel==='qq'&&input.structured)return {error:'QQ 消息不支持本地动作输入。'};
    text=input.text;
    if(c.chatController)return {error:'正在等他回复，请稍候。'};
    try{c.companion.noteUser();}catch{}
    const externalShared=options.channel==='qq'&&options.externalShared===true;
    const sceneChat=options.scene||null;const channel=options.channel==='qq'?'qq':'desktop';
    const session=channel==='qq'?null:options.sceneWindow&&options.sceneWindow===c.sceneWindow?c.sceneSession:!c.sceneWindow?c.ensureDesktopAppearance():null;
    if(session?.surface==='desktop'&&!session.poseOwned&&session.body.arousal==='normal'&&session.body.surface==='dry')session.followPose(c.currentPose(),c.appearanceSnapshot().appearanceEdits);
    session?.sync(c.state.settings,c.appearanceSnapshot().appearanceEdits);
    const sceneVersions=session?{...session.versions}:null,sceneEpoch=session?.epoch;
    const delivery=c.chatDelivery(channel,options.sceneWindow||null);

    if(c.S.sleeping(c.state))c.doAction('sitChat');
    if(channel!=='qq')c.replyInteraction.clear();
    c.ensureChatSession();const store=externalShared?null:c.sessionStore,sessionId=store?.active().id;const controller=new AbortController();c.chatController=controller;c.activeChatChannel=channel;const epoch=c.chatEpoch,startedAt=Date.now();c.chatPending={id:options.id||crypto.randomUUID(),text:text.trim(),...(input.structured?{dialogue:input.dialogue,action:input.action}:{}),time:options.time||startedAt,channel};c.broadcast();
    try{
      let canonResult,turnPlan=null,turnPresentation=null,appearanceEvent=null,moodDiagnostic=null,localOnly=false,notice='',hasImages=false,spokenText=null,sceneMark;
      const stats={...require('../role-context.cjs').effective(c.state,session||c.activeAppearance()).stats,careEnabled:c.careEnabled};
      const currentInput=input.structured?{dialogue:input.dialogue,action:input.action}:null;
      const config=c.aiConfig(text,{scene:session?.location||sceneChat?.scene||c.sceneStats().sceneLocation,sceneDialogue:sceneChat?.text,scenarioBackdrop:sceneChat?.backdrop,sceneMarks:sceneChat?.marks,...(currentInput?{currentInput}:{})}),requestKey=c.key;
      if(channel!=='qq'&&c.managedConfig?.connections.chat.frontendRouting)config.frontendRouting=c.managedConfig.connections.chat.frontendRouting;
      if(externalShared)Object.assign(config,{memories:[],notes:'',worldbook:null,collectionWorldbook:null});
      else if(c.companion.prepareMemories)config.memories=await c.companion.prepareMemories(text,AbortSignal.any([controller.signal,...[ownedSignal].filter(Boolean)]));
      const content=await (async()=>{
        const combined=ownedSignal?AbortSignal.any([ownedSignal,controller.signal]):controller.signal;
        const prepared=channel==='qq'?await c.QQMedia.prepareMessage({text,media:options.media,semantic:options.semantic,omitted:options.omitted},config,{signal:combined,normalize:require('../qq-image.cjs').normalize}):{text,images:[],notice:'',localOnly:false};
        if(combined.aborted)throw Error('已取消这次对话。');
        notice=prepared.notice;localOnly=prepared.localOnly;hasImages=!!prepared.images.length;
        if(localOnly)return notice||'[图片处理提示] 本次图片未能识别，请用文字补充。';
        c.AI.endpoint(config.baseUrl);if(!config.model?.trim())throw new Error('请先填写模型名称。');
        let reply;
        try{
          const turn=await c.companion.generateTurn({config,history:externalShared?[]:c.state.history,text:prepared.text.trim(),stats,hasImages,signal:combined,onStage:phase=>{if(c.chatPending){c.chatPending.phase=phase;c.chatPending.phaseStarted=Date.now();c.broadcast();}},...(currentInput?{currentInput}:{}),...(session?{appearanceContext:{...session.context(c.appearanceSnapshot().appearanceEdits),...(c.seriesIdentity?{characterName:c.characterPack.manifest.name,otherNames:c.seriesIdentity.relations.map(r=>r.name)}:{})},prepareAppearance:action=>session===c.activeAppearance()?session.prepareTurn(c.chatPending.id,action,sceneVersions,c.appearanceSnapshot().appearanceEdits,sceneEpoch,currentInput?.action,currentInput?.dialogue||prepared.text):null,getAppearanceDiagnostic:()=>session===c.activeAppearance()?session.lastPreparation:{status:'held',reason:'stale-session',recognized:!!currentInput?.action},preflightAppearance:(events,signal)=>c.appearanceTask(session.surface==='scene'?c.sceneWindow:c.pet,'preload',{events},signal),discardAppearance:()=>session.pending.clear(),confirmAppearanceRequest:events=>{for(const event of events){const stored=session.pending.get(event.id);if(stored)stored.local=event.local=true;}}}:{})},({signal,turnPlan,appearancePlan,inlinePresentation,inlineAppearanceContext,onHead})=>c.AI.replyTurn({config:{...config,appearancePlan,inlinePresentation:inlinePresentation===true,inlineAppearanceContext},key:requestKey,history:externalShared?[]:c.state.history,text:prepared.text.trim(),images:prepared.images,attachmentNotice:notice,stats,signal,timeoutMs:config.timeoutMs,turnPlan,onHead,onDelta:delta=>{if(epoch!==c.chatEpoch||controller.signal.aborted||ownedSignal?.aborted||!c.chatPending)return;c.chatPending.draft=(c.chatPending.draft||'')+delta;if(c.chatPending.draft.length>16000)throw Error('回复正文过长。');if(Date.now()-(c.chatPending.draftBroadcast||0)>50){c.chatPending.draftBroadcast=Date.now();c.broadcast();}},onAttempt:attempt=>{if(epoch===c.chatEpoch&&!controller.signal.aborted&&c.chatPending){c.chatPending.modelAttempt=attempt;c.chatPending.phase=(attempt.switched?'已切换至备用模型：':'正在生成：')+attempt.model;c.broadcast();}},onResult:result=>{canonResult=result;}}));
          reply=turn.text;turnPlan=canonResult?.status==='fallback'?null:turn.plan;turnPresentation=canonResult?.status==='fallback'?null:turn.presentation;moodDiagnostic=turn.diagnostic;
          appearanceEvent=canonResult?.status==='fallback'?null:turn.appearanceEvent;
          if(canonResult?.status!=='fallback'&&sceneChat?.key&&sceneChat.marks?.includes(turn.sceneMark))sceneMark={scene:sceneChat.key,name:turn.sceneMark};
          notice=[notice,turn.appearanceNotice,turn.textNotice].filter(Boolean).join('\n');
          if(canonResult?.status==='fallback'&&moodDiagnostic)moodDiagnostic={...moodDiagnostic,finalPlan:null,fallback:true,reason:'dialogue-fallback'};
        }
        catch(error){if(!hasImages||combined.aborted)throw error;localOnly=true;notice='[图片处理提示] 本次图片识别请求未完成（'+error.message+'）。未自动重试，也未将模型判为不支持图片；请稍后重发，或单独发送文字。';return notice;}
        spokenText=reply;return notice?reply+'\n\n'+notice:reply;
      })();
      if(epoch!==c.chatEpoch||controller.signal.aborted||ownedSignal?.aborted)return {error:'已取消这次对话。'};
      if(config.memories?._validate&&!config.memories._validate())throw Error('记忆或共享授权已改变，旧回复已取消。');
      const userContext=(text.trim()+(hasImages?'\n[本轮图片不保留在历史中，后续不能假装重新看到图片]':'')).slice(0,2000);
      const contextHistory=externalShared?[]:localOnly?c.state.history:[...c.state.history,{role:'user',content:userContext},{role:'assistant',content}].slice(-12);
      let presentation=turnPresentation;try{c.Presentation.validate(spokenText||content,presentation);}catch{presentation=c.Mood.localPresentation(spokenText||content,{text,history:contextHistory,stats:{...c.state,careEnabled:c.careEnabled}});}
      const user=committedUser(c.chatPending),assistant={id:crypto.randomUUID(),time:Date.now(),role:'assistant',text:content,spokenText:spokenText||content,channel,presentation};
      if(store){
        try{store.append(sessionId,[user,assistant],{contextTexts:localOnly?[null,null]:[userContext,content]});}
        catch(error){throw new Error('聊天记录写入失败，请检查磁盘空间和资料目录权限。',{cause:error});}
        c.state.history=contextHistory;
      }
      c.chatSession.push(user,assistant);c.chatRevision++;
      if(session?.lastPreparation?.status==='held'&&session.lastPreparation.recognized)assistant.appearanceFailure={sessionId:session.id,revision:session.revision};
      if(session&&session===c.activeAppearance()&&appearanceEvent&&c.resolveDelivery(delivery,c.sceneWindow)!=='none'){
        const events=appearanceEvent.events||[appearanceEvent];
        if(session.validatePlan(events,c.appearanceSnapshot().appearanceEdits)){
          for(const event of events){const stored=session.pending.get(event.id);if(stored){stored.offset=event.offset;stored.replyId=assistant.id;}event.replyId=assistant.id;}
          appearanceEvent.replyId=assistant.id;assistant.appearanceEvent=appearanceEvent;assistant.appearanceEvents=events;
        }
      }
      if(session&&!assistant.appearanceEvent)session.pending.clear();
      c.writeJournal({...user,kind:'chat',context:c.journalContext({channel})});
      const isolatedSession=c.sessionStore?.active?.()?.memoryPolicy==='isolated';
      c.speak({...assistant,...(sceneMark?{sceneMark}:{}),moodDiagnostic,animation:'talk',source:'chat',channel,canon:canonResult,sourceIds:canonResult?.sourceIds||[]},delivery);try{if(!localOnly&&!externalShared&&!isolatedSession){c.companion.commitMood(turnPlan);c.companion.afterChat(user,assistant,text.trim(),!options.media?.length&&canonResult?.status!=='fallback',false);}}catch{c.notify('对话已完成，但记忆保存失败；请检查磁盘空间。');}return {ok:true,canon:canonResult,text:content,spokenText:spokenText||content,id:assistant.id,notice,localOnly};
    }catch(e){
      session?.pending.clear();
      if(epoch!==c.chatEpoch||controller.signal.aborted||ownedSignal?.aborted)return {error:'已取消这次对话。'};
      if(c.chatPending?.draft){c.chatSession.push(committedUser(c.chatPending),{id:crypto.randomUUID(),role:'assistant',text:'[回复中断，未保存为成功对话]\n'+c.chatPending.draft,incomplete:true,time:Date.now(),channel});c.chatRevision++;}
      const canon={version:c.Canon.VERSION,status:'fallback',reason:'provider-error',sourceIds:[],kind:'adaptation'};
      c.speak({text:c.Canon.fallbackText,kind:'adaptation',source:'local-fallback',channel,canon},delivery);
      return {error:e.message||'暂时无法回复。',fallback:true,canon};
    }
    finally{c.chatController=null;c.activeChatChannel=null;c.chatPending=null;c.broadcast();if(!c.smoke)c.companion.qq?.wake();}
}
function aiConfig(c,text='',extra={}){
  const payload={personal:c.worldbook.snapshot(),collection:c.collectionWorldbook||null};
  const selected=c.platformPlugins?c.platformPlugins.context('core.worldbook',payload):payload;
  const activeSession=c.sessionStore?.active?.()||null;
  return {...c.state.ai,provider:c.managedConfig?.connections.chat.provider||c.state.ai.provider||'chat',timelineOrder:activeSession?.timelineOrder??null,memoryPolicy:activeSession?.memoryPolicy||'timeline',sessionSummary:activeSession?.summary||'',timeoutMs:c.managedConfig?.connections.chat.timeoutMs??25000,...c.state.character,notes:[c.state.ai.notes,c.state.character.notes].filter(Boolean).join('\n'),characterProfile:c.characterProfile,scene:require('../role-context.cjs').effective(c.state,c.activeAppearance()).scene,memories:c.companion?.memories(text)||[],worldbook:selected?.personal,collectionWorldbook:selected?.collection,...extra};
}
async function backgroundReply(c,text,signal,{proactive=false,maxOutputTokens}={}){
  if(!c.roleDialogue.enabled)throw Error('角色对话插件已停用');
  if(c.clearingChat||c.chatController||!c.state.ai.baseUrl||!c.state.ai.model)throw new Error('聊天正在进行、正在清理记录或尚未配置对话模型');
  const controller=new AbortController();if(!proactive)c.chatController=controller;c.broadcast();
  const run=proactive?fn=>fn():fn=>c.companion.job('dialogue',fn);
  try{return await run(async()=>c.AI.reply({config:{...aiConfig(c,proactive?(c.state.history.filter(row=>row.role==='user').at(-1)?.content||text):text,{allowSkip:proactive,...(maxOutputTokens===undefined?{}:{maxOutputTokens})}),memories:await c.companion.prepareMemories(proactive?(c.state.history.filter(row=>row.role==='user').at(-1)?.content||text):text,signal)},key:c.key,history:proactive?c.state.history.slice(-12):[],text,...(maxOutputTokens===undefined?{}:{maxTokens:maxOutputTokens}),stats:{...require('../role-context.cjs').effective(c.state,c.activeAppearance()).stats,careEnabled:c.careEnabled},timeoutMs:c.managedConfig?.connections.chat.timeoutMs,signal:AbortSignal.any([signal,controller.signal].filter(Boolean))}));}
  finally{if(c.chatController===controller)c.chatController=null;c.broadcast();if(!c.smoke)c.companion.qq?.wake();}
}
module.exports={sendChat,aiConfig,backgroundReply};
