// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const {rendererPage}=require('../renderer-page.cjs');
const path = require('node:path');
const fs = require('node:fs');
const {BrowserWindow, ipcMain} = require('electron');
const {roomArt, placements, stageAssets, stageDisplayActors} = require('./assets.cjs');
const {localStageVoices} = require('./original-audio.cjs');
const {dialogueArt} = require('./dialogue-art.cjs');
const {addCloseups} = require('./framing.cjs');
const {createCatalogHost,pickerPage,stagePage} = require('./catalog-host.cjs');
const {rainState,changeWet,validateLook,withConditions} = require('./rain.cjs');
const {entryPreview} = require('./entry-preview.cjs');

const channel = 'stage-chat:command';
const roomGeometryPath = path.resolve(__dirname,'../../../mvp/scenario-library-20261124/geometry.cjs');

function createStage({service, library, directory, onAck, canStart = () => true, text = (selector,values) => require('../platform/native-dialog-i18n.cjs').text('zh-CN',selector,values)}) {
  const catalogHost = createCatalogHost({library,directory});
  let roomGeometry, current, pending, picker, starting;

  function owns(sessionId) {
    return !!current && current.id === sessionId;
  }

  const conditions = entry => rainState(entry.scene,entry.scenery,entry.wet,entry.looks);
  const refreshConditions = entry => { service.active.backdrop = withConditions(entry.scene.backdrop,conditions(entry)); };

  function snapshot(entry = current) {
    const session = service.active;
    if (!session || session.id !== entry?.id) return null;
    const line = session.live;
    const speaker = line && session.row.participants.find(role => role.characterId === line.speaker);
    return {sessionId:session.id, topic:session.row.topic, phase:session.stage, lines:session.row.lines, rain:conditions(entry),
      live:line && {...line, volume:speaker ? directory.voiceVolume(speaker) : 0}, failure:session.failure?.message};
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
    if (trusted(picker)) {
      if (name === 'boot') return (await catalogHost.load()).menu;
      if (name === 'entry-preview') return entryPreview(await catalogHost.load(),input,{characterLibrary:library,participants:directory.rows('window',null,{avatars:false})});
      if (name === 'start') return startCatalog(input,picker);
      throw Error('未知场景选择操作');
    }
    const entry = [current,pending].find(item => trusted(item?.window));
    if (!entry) throw Error('请在演出舞台中操作');
    if (name === 'exit') return entry.window.close();
    if (name === 'failed' && !entry.ready) return entry.fail(Error('舞台无法读取角色或场景素材'));
    const state = snapshot(entry);
    if (!state) throw Error('情景聊天已经结束');
    if (name === 'boot') return {state, actors:entry.actors, scenery:entry.scenery, adjustableVoice:true, completeVoice:true,
      ...(entry.scene ? {onlineScenario:true,manualActors:true,alternateSharedSlots:true,travelOptions:entry.scene.travelOptions,
        environmentOptions:entry.scene.view.variants.map(({id,label}) => ({id,label}))} : null)};
    if (name === 'ready' && !entry.ready) {
      entry.ready = true;
      if (entry === pending) return entry.resolve();
      service.active.stageActors = entry.actors;
      const result = service.scenarioTurn({}, true);
      if (entry.scene) entry.window.setFullScreen(true);
      entry.window.show();
      entry.resolve();
      return result;
    }
    if (entry !== current || !entry.ready || !entry.window.isVisible() || entry.window.isMinimized()) throw Error('请先打开演出舞台');
    if (entry.scene && name === 'fullscreen') return entry.window.setFullScreen(!entry.window.isFullScreen());
    if (entry.scene && name === 'travel') return travel(entry,input);
    if (entry.scene && name === 'rain-look') {
      const actor = entry.actors.find(role => role.characterId === input.actor);
      if (!actor || service.active.travelPending) return false;
      entry.looks.set(input.actor,validateLook(actor,input));
      refreshConditions(entry);
      service.notify();
      return true;
    }
    if (entry.scene && name === 'rain-surface') {
      if (pending || service.active.travelPending || service.active.batch || service.active.stage !== 'waiting') throw Error('请先结束本轮对白，或停止接话');
      changeWet(conditions(entry),entry.wet,input.actor,input.action);
      refreshConditions(entry);
      service.notify();
      return true;
    }
    if (entry.scene && name === 'environment-prepare') {
      const scenery = entry.scene.catalog.catalog.scenery(entry.scene.view,input.id);
      const ticket = ++entry.environmentTicket;
      entry.pendingEnvironment = {ticket,scenery};
      return entry.pendingEnvironment;
    }
    if (entry.scene && name === 'environment-commit') {
      const change = entry.pendingEnvironment;
      if (pending || !change || change.ticket !== input.ticket) return false;
      entry.pendingEnvironment = null;
      Object.assign(entry.scenery,change.scenery);
      entry.scene.backdrop = {...entry.scene.backdrop,name:`${entry.scene.view.name} · ${change.scenery.environment.label}`};
      refreshConditions(entry);
      service.notify();
      return true;
    }
    if (name === 'ack') return onAck(input.id);
    if (name === 'pause') return service.stopScenarioTurn();
    if (name === 'retry') return service.retryRound();
    if (name === 'turn' || name === 'nudge') {
      if (service.active.batch) throw Error('请等待本轮结束或先停止接话');
      if (!entry.scene || name === 'nudge') return service.scenarioTurn(input,name === 'nudge');
      const {splitPlayerLine} = require('../../../mvp/scenario-controls-20261124/player-line.cjs');
      const {clothingRequest} = require('../../../mvp/scenario-actor-states-20261124/plan.cjs');
      const parsed = {...input,...splitPlayerLine(input.text)};
      return service.scenarioTurn(parsed,false,clothingRequest(entry.actors,parsed));
    }
    throw Error('未知舞台操作');
  });

  async function open(session, ticket, scene, previous = null) {
    sync();
    const roles = scene ? [] : placements(session.row.participants);
    const voices = localStageVoices(process.env.JURODO_GAME_ROOT, roles);
    const actors = stageDisplayActors(scene?.actors || roles.map(role => {
      const pack = library.resolve(role.characterId, role.version);
      const assets = stageAssets(pack);
      const original = voices[role.characterId];
      return {characterId:role.characterId, name:role.name, seat:role.seat, ...assets,
        voice:original || assets.voice, exactVoice:!!original};
    }),session.row.participants,library);
    if (!scene && fs.existsSync(roomGeometryPath)) {
      roomGeometry ??= require(roomGeometryPath).createGeometry();
      addCloseups(actors,roomGeometry);
    }
    const artRoot = process.env.JURODO_ART_ROOT;
    const scenery = scene?.scenery || {...roomArt(artRoot), dialogue:dialogueArt(artRoot)};
    const window = createWindow({title:scene?.view.name || text(($) => $['native-rainy-lounge-group-scene-chat']), width:1260, height:850,
      frame:!scene,
      minWidth:740, minHeight:540, show:false, backgroundColor:'#f4f4f6', autoHideMenuBar:true});
    if (scene) window.webContents.on('before-input-event',(event,input) => {
      if (input.type !== 'keyDown' || (input.key !== 'F11' && !(input.key === 'Escape' && window.isFullScreen()))) return;
      event.preventDefault();
      if (!input.isAutoRepeat) window.setFullScreen(!window.isFullScreen());
    });
    const loaded = Promise.withResolvers();
    const wet = new Set(previous?.wet);
    for (const actor of previous ? conditions(previous).actors : []) if (actor.wet) wet.add(actor.id);
    const entry = {id:session.id, window, actors, scenery, scene, wet,looks:new Map(),
      ready:false, resolve:loaded.resolve, fail:loaded.reject,environmentTicket:0};
    if (previous) pending = entry;
    else current = entry;
    window.on('minimize', () => { if (service.active === session && session.batch) service.stopScenarioTurn(); });
    window.once('closed', () => {
      entry.fail(Error('演出舞台已关闭'));
      if (pending === entry) pending = null;
      if (current !== entry) return;
      current = null;
      pending?.window.destroy();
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
      await Promise.all([loaded.promise, window.loadFile(scene ? stagePage : rendererPage('scenario-stage/index.html'), {query:{mode:'stage'}})]);
      return entry;
    } catch (error) {
      if (!previous && service.active === session) service.stop(error.message);
      if (!window.isDestroyed()) window.destroy();
      throw error;
    } finally {
      clearTimeout(timer);
      ticket?.signal.removeEventListener('abort', abort);
    }
  }

  function createWindow(options) {
    const window = new BrowserWindow({...options,webPreferences:{preload:path.join(__dirname,'../../electron/scenario-stage-preload.cjs'),contextIsolation:true,
      sandbox:true,nodeIntegration:false,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});
    window.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    window.webContents.on('will-navigate',event => event.preventDefault());
    return window;
  }

  async function openPicker(ticket) {
    ticket?.check();
    if (!catalogHost.available) throw Error('找不到本机场景资料');
    if (!canStart() || service.active) throw Error('请先结束当前聊天或操作');
    if (picker && !picker.isDestroyed()) { picker.focus(); return {ok:true}; }
    const window = createWindow({title:text(($) => $['native-scene-chat-choose-setting']),width:820,height:720,show:false,autoHideMenuBar:true});
    picker = window;
    window.once('closed',() => { if (picker === window) picker = null; });
    try {
      await window.loadFile(pickerPage,{query:{presetBackground:'1',groupedLocations:'1',online:'1',entryPreview:'1'}});
      ticket?.check();
      window.show();
      return {ok:true};
    } catch (error) { if (!window.isDestroyed()) window.destroy(); throw error; }
  }

  async function startCatalog(input,window) {
    if (starting || !canStart() || service.active || window.isMinimized()) throw Error('当前不能开始情景聊天');
    starting = true;
    try {
      const {validateBackground} = require('../../../mvp/scenario-preset-background-20261125/background.cjs');
      const background = validateBackground(input.background);
      const catalog = await catalogHost.load();
      if (picker !== window || !canStart()) throw Error('场景选择已取消');
      const scene = catalogHost.select(catalog,input);
      await service.start({ids:input.ids,topic:background || scene.backdrop.opening,
        scene:withConditions(scene.backdrop,rainState(scene,scene.scenery))});
      const session = service.active;
      try {
        for (const role of service.cast(session)) if (scene.actors.find(actor => actor.characterId === role.characterId)?.version !== role.version) throw Error('角色版本已改变，请重新打开场景库');
        await open(session,null,scene);
      } catch (error) { if (service.active === session) service.stop(error.message); throw error; }
      if (!window.isDestroyed()) window.destroy();
      return {ok:true};
    } finally { starting = false; }
  }

  async function travel(previous,input) {
    const session = service.active;
    if (session.travelPending || session.batch || session.stage !== 'waiting') throw Error('请先结束本轮对白，或停止接话');
    const scene = catalogHost.select(previous.scene.catalog,input,previous.scene.view);
    session.travelPending = true;
    let entry;
    try {
      entry = await open(session,null,scene,previous);
      if (current !== previous || pending !== entry || entry.window.isDestroyed()) throw Error('原情景已退出');
      entry.window.setBounds(previous.window.getNormalBounds());
      if (previous.window.isFullScreen()) entry.window.setFullScreen(true);
      const cast = directory.bind('window',input.ids,{minimum:1,limit:8});
      for (const role of cast) if (scene.actors.find(actor => actor.characterId === role.characterId)?.version !== role.version) throw Error('角色版本已改变，请重新打开场景库');
      service.moveScenario(session,cast,withConditions(scene.backdrop,conditions(entry)));
      session.stageActors = entry.actors;
      current = entry;
      pending = null;
      entry.window.show();
      previous.window.destroy();
      sync();
      return {ok:true};
    } catch (error) {
      if (entry && !entry.window.isDestroyed()) entry.window.destroy();
      throw error;
    } finally { session.travelPending = false; }
  }

  return {open, openPicker, catalogAvailable:catalogHost.available, sync, owns,
    setLanguage() {
      if(picker&&!picker.isDestroyed())picker.setTitle(text(($) => $['native-scene-chat-choose-setting']));
      for(const entry of [current,pending])if(entry&&!entry.scene&&!entry.window.isDestroyed())entry.window.setTitle(text(($) => $['native-rainy-lounge-group-scene-chat']));
    },
    visible:sessionId => owns(sessionId) && current.ready && !current.window.isDestroyed() && current.window.isVisible() && !current.window.isMinimized(),
    focus() {
      if (!current?.ready) throw Error('演出舞台正在打开');
      if (current.window.isMinimized()) current.window.restore();
      current.window.focus();
      return {ok:true};
    },
    close() {
      ipcMain.removeHandler(channel);
      picker?.destroy();
      if (pending && !pending.window.isDestroyed()) pending.window.destroy();
      if (current && !current.window.isDestroyed()) current.window.destroy();
    },
  };
}

module.exports = {createStage};
