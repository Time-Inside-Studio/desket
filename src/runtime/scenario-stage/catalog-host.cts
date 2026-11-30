'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {stageAssets} = require('./assets.cjs');
const {dialogueArt} = require('./dialogue-art.cjs');
const {addCloseups} = require('./framing.cjs');
const {localStageVoices} = require('./original-audio.cjs');

const pages = path.resolve(__dirname,'../../../mvp');
const pickerPage = path.join(pages,'scenario-library-20261124/index.html');
const stagePage = path.join(pages,'scenario-controls-20261124/index.html');

function createCatalogHost({library,directory}) {
  const artRoot = process.env.JURODO_ART_ROOT, gameRoot = process.env.JURODO_GAME_ROOT;
  const available = !!(artRoot && gameRoot && fs.existsSync(pickerPage) && fs.existsSync(stagePage) && fs.existsSync(path.join(artRoot,'03_场景背景')) && fs.existsSync(path.join(gameRoot,'data/System.json')));
  let cache;
  function load() {
    if (!available) throw Error('找不到本机场景素材，请检查情景素材目录设置');
    const {createLibrary} = require('../../../mvp/scenario-library-20261124/library.cjs');
    const rows = directory.rows('window',null,{avatars:false});
    const key = JSON.stringify(rows.map(role => [role.characterId,role.version]).sort());
    if (cache?.key === key) return cache.promise;
    const packs = new Map(rows.map(role => {
      const pack = library.resolve(role.characterId,role.version);
      return [role.characterId,{role,pack,assets:stageAssets(pack)}];
    }));
    const promise = createLibrary(artRoot,gameRoot,packs,{substates:true,adapted:true,exteriorDialogue:true,groupFacings:true,sharedRooms:true,cacheInWorkspace:false});
    cache = {key,promise};
    void promise.catch(() => { if (cache?.promise === promise) cache = null; });
    return promise;
  }
  function select(catalog,input,previous) {
    if (!available) throw Error('找不到本机场景素材，请检查情景素材目录设置');
    const {destinations,validateDestination} = require('../../../mvp/scenario-travel-20261126/destinations.cjs');
    const buildPlacements = require('../../../mvp/scenario-flexible-poses-20261126/placements.cjs');
    if (typeof input.id !== 'string' || typeof input.variant !== 'string') throw Error('请选择取景与环境');
    if (previous) validateDestination(catalog,previous,input);
    const selected = catalog.select(input.id,input.ids,input.variant);
    const voice = localStageVoices(gameRoot,selected.actors);
    const actors = selected.actors.map(role => ({...role,voice:voice[role.characterId] || role.voice,exactVoice:!!voice[role.characterId],
      seat:{...role.seat,posePlacements:buildPlacements(catalog,selected.view,selected.configuration,role)}}));
    addCloseups(actors,catalog.geometry);
    const scenery = {...selected.scenery,dialogue:dialogueArt(artRoot)};
    const travelOptions = destinations(catalog,selected.view).map(view => ({...view,
      rainVariant:catalog.catalog.views.get(view.id).variants.find(variant => variant.weather === 'rain')?.id}));
    return {catalog,view:selected.view,actors,scenery,backdrop:{id:selected.view.id,name:`${selected.view.name} · ${scenery.environment.label}`,
      opening:selected.backdrop.opening},travelOptions};
  }
  return {available,load,select};
}

module.exports = {createCatalogHost,pickerPage,stagePage};
