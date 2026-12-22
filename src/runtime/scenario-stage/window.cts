// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const {rendererPage}=require('../renderer-page.cjs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {BrowserWindow, ipcMain, screen, session: browserSessions} = require('desket-host');
const {placementsWithLayout, stageAssets, stageDisplayActors, createSceneMedia} = require('./assets.cjs');
const {sceneLayout, sceneWindowSize, availableSceneMarks, sceneryLayerIds} = require('../scene-positions.cjs');

const channel = 'stage-chat:command';
function createStage({service, library, directory, onAck, root, appearance = () => 'light', hidden = () => false}) {
  let mediaSession, stageMedia, current;

  function owns(sessionId) {
    return !!current && current.id === sessionId;
  }

  function snapshot(entry = current) {
    const session = service.active;
    if (!session || session.id !== entry?.id) return null;
    const line = session.live;
    const speaker = line && session.row.participants.find(role => role.characterId === line.speaker);
    const voice = line?.cue?.voice;
    return {sessionId:session.id, topic:session.row.topic, phase:session.stage, lines:session.row.lines,
      live:line && {...line, ...(voice ? {cue:{...line.cue,voice:entry.voices.get(line.speaker)?.get(voice)}} : {}),
        volume:speaker ? directory.voiceVolume(speaker) : 0}, failure:session.failure?.message,
      scripted:!!session.backdrop.script, scriptComplete:session.scriptIndex === session.backdrop.script?.length};
  }

  function sync() {
    if (!current || current.window.isDestroyed()) return;
    const state = snapshot();
    if (!state) current.window.destroy();
    else if (current.ready) current.window.webContents.send('stage-chat:state', state);
  }

  ipcMain.handle(channel, async (event, name, input = {}) => {
    const trusted = window => window && !window.isDestroyed() && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame;
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('无效的舞台操作');
    const entry = current;
    if (!trusted(entry?.window)) throw Error('请在演出舞台中操作');
    if (name === 'exit') return entry.window.close();
    if (name === 'failed' && !entry.ready) return entry.fail(Error('舞台无法读取角色或场景素材'));
    const state = snapshot(entry);
    if (!state) throw Error('情景聊天已经结束');
    if (name === 'boot') return {state, actors:entry.actors, scenery:entry.scenery, presentation:entry.presentation,
      title:entry.title, appearance:appearance(), adjustableVoice:true, completeVoice:true,
      layout:entry.readLayout?.()};
    if (name === 'ready' && !entry.ready) {
      if (hidden()) return entry.fail(Error('舞台已收起'));
      entry.ready = true;
      service.active.stageActors = entry.actors;
      service.active.stageMarks = actor => entry.readLayout ? availableSceneMarks(entry.readLayout(), actor) : [];
      entry.window.show();
      const result = service.active.backdrop.script ? service.playScript(service.active) : service.scenarioTurn({}, true);
      entry.resolve();
      return result;
    }
    if (!entry.ready || !entry.window.isVisible() || entry.window.isMinimized()) throw Error('请先打开演出舞台');
    if (name === 'layout' && entry.readLayout) {
      if (!input.layout) throw Error('无效场景布局');
      return entry.readLayout(input.layout);
    }
    if (name === 'ack') return onAck(input.id);
    if (name === 'pause') return service.stopScenarioTurn();
    if (name === 'finish-script') return service.finishScript();
    if (name === 'retry') return service.retryRound();
    if (name === 'turn' || name === 'nudge') {
      if (service.active.batch) throw Error('请等待本轮结束或先停止接话');
      return service.scenarioTurn(input,name === 'nudge');
    }
    throw Error('未知舞台操作');
  });

  async function open(session, ticket) {
    sync();
    const scene = session.backdrop;
    if (!scene?.collectionId) throw Error('请选择已启用集合包中的场景');
    const roles = placementsWithLayout(session.row.participants,scene.layout);
    const voices = new Map();
    const actors = stageDisplayActors(roles.map(role => {
      const pack = library.resolve(role.characterId, role.version);
      const cues = new Set(scene.script?.filter(step=>step.speaker===role.characterId&&step.voice).map(step=>step.voice));
      voices.set(role.characterId,new Map([...cues].map(id=>{
        const file=pack.manifest.presentation.stageVoices?.[id];
        if(!file)throw Error(`角色 ${role.name} 缺少舞台语音 ${id}`);
        return [id,pathToFileURL(pack.file(file)).href];
      })));
      const assets = stageAssets(pack);
      return {characterId:role.characterId, name:role.name, seat:role.seat, ...assets, exactVoice:!!assets.voice};
    }),session.row.participants,library);
    if (!stageMedia) {
      mediaSession = browserSessions.fromPartition('scenario-stage');
      stageMedia = createSceneMedia();
      mediaSession.protocol.handle('desket-asset',stageMedia.respond);
    }
    const dark = appearance() === 'dark';
    const color = dark ? '#18181c' : '#f4f4f6';
    const size = sceneWindowSize(screen.getPrimaryDisplay().workArea, 1200, scene.presentation?.canvas);
    const window = createWindow({title:scene.name, ...size,
      minWidth:Math.min(640,size.width), minHeight:Math.min(370,size.height), show:false, backgroundColor:color, autoHideMenuBar:true,
      titleBarStyle:'hidden',titleBarOverlay:{color,symbolColor:dark?'#f0f0f4':'#18181b',height:46}}, mediaSession);
    window.setWindowButtonsTheme?.(dark?'dark':'light');
    const expose = stageMedia.attach(window);
    for(const clips of voices.values())for(const [id,url] of clips)clips.set(id,expose(url));
    const stageActors = actors.map(actor => ({...actor,poses:expose(actor.poses),rear:expose(actor.rear),voice:expose(actor.voice)}));
    const loaded = Promise.withResolvers();
    const layerIds = [...actors.map(actor=>actor.characterId), ...sceneryLayerIds];
    const readLayout = root && !scene.script ? update => sceneLayout(root, scene.id, layerIds, update) : null;
    const entry = {id:session.id, window, actors:stageActors, scenery:expose(scene.scenery), presentation:scene.presentation, title:scene.name, voices, readLayout,
      ready:false, resolve:loaded.resolve, fail:loaded.reject};
    current = entry;
    window.on('minimize', () => { if (service.active === session && session.batch) service.stopScenarioTurn(); });
    window.once('closed', () => {
      entry.fail(Error('演出舞台已关闭'));
      if (current !== entry) return;
      current = null;
      if (service.active === session) service.stop('已退出演出舞台');
    });
    window.webContents.once('render-process-gone', () => {
      entry.fail(Error('舞台渲染已中断'));
      if (entry.ready && !window.isDestroyed()) window.destroy();
    });
    const abort = () => entry.fail(Error('平台正在停止'));
    const timer = setTimeout(() => entry.fail(Error('打开演出舞台超时')), 20000);
    ticket?.signal.addEventListener('abort', abort, {once:true});
    try {
      ticket?.check();
      await Promise.all([loaded.promise, window.loadFile(rendererPage('scenario-stage/index.html')).then(()=>{
        if(!hidden()&&!window.isDestroyed()&&!entry.ready)window.show();
      })]);
      return entry;
    } catch (error) {
      if (service.active === session) service.stop(error.message);
      if (!window.isDestroyed()) window.destroy();
      throw error;
    } finally {
      clearTimeout(timer);
      ticket?.signal.removeEventListener('abort', abort);
    }
  }

  function createWindow(options, session) {
    const window = new BrowserWindow({...options,webPreferences:{preload:path.join(__dirname,'../../host/scenario-stage-preload.cjs'),contextIsolation:true,
      sandbox:true,nodeIntegration:false,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required',session}});
    window.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    window.webContents.on('will-navigate',event => event.preventDefault());
    return window;
  }

  return {open, sync, owns,
    window: () => current?.window,
    pauseForHide() {
      if (!current) return;
      if (!current.ready) current.fail(Error('舞台已收起'));
      else if (service.active?.id === current.id && service.active.batch) service.stopScenarioTurn();
    },
    visible:sessionId => owns(sessionId) && current.ready && !current.window.isDestroyed() && current.window.isVisible() && !current.window.isMinimized(),
    focus() {
      if (hidden() || !current?.ready) throw Error('演出舞台正在打开');
      if (current.window.isMinimized()) current.window.restore();
      current.window.focus();
      return {ok:true};
    },
    close() {
      ipcMain.removeHandler(channel);
      if (current && !current.window.isDestroyed()) current.window.destroy();
    },
  };
}

module.exports = {createStage};
