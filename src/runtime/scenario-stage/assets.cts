'use strict';

const path = require('node:path');
const {pathToFileURL, fileURLToPath} = require('node:url');
const {randomUUID} = require('node:crypto');
const PackageFiles = require('../platform/package-files.cjs');
const {profiles} = require('../expression.js');
const {faceMappings} = require('../composition.js');

function createSceneMedia() {
  const files = new Map();
  const mime = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif',
    '.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg'};
  function respond(request) {
    const url = new URL(request.url);
    const file = url.hostname === 'stage' && files.get(url.pathname);
    if (file && request.method === 'GET') {
      try {
        const bytes = PackageFiles.read(file, 64 * 1024 * 1024);
        const type = mime[path.extname(file).toLowerCase()];
        const headers = {'Content-Type':type};
        const origin = request.headers.get('Origin');
        if (type.startsWith('image/') && (origin === 'null' || origin === 'file://')) headers['Access-Control-Allow-Origin'] = origin;
        const media = Reflect.get(globalThis, Symbol.for('desket.host'))?.media;
        return media?.response(file, headers, bytes) ?? new Response(bytes, {headers});
      } catch {}
    }
    return new Response('', {status:404});
  }
  return {
    respond,
    attach(window) {
      const registered = new Map();
      window.once('closed', () => {
        for (const key of registered.values()) files.delete(key);
      });
      // Only assets selected by the host are registered. Renderer URLs
      // carry opaque IDs, so they never resolve arbitrary local paths.
      function expose(value) {
        if (typeof value === 'string' && value.startsWith('file:')) {
          const file = fileURLToPath(value);
          if (!mime[path.extname(file).toLowerCase()]) return null;
          if (!registered.has(file)) {
            const key = '/' + randomUUID();
            registered.set(file,key);
            files.set(key,file);
          }
          return 'desket-asset://stage' + registered.get(file);
        }
        if (Array.isArray(value)) return value.map(expose);
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,expose(item)]));
        return value;
      }
      return expose;
    },
  };
}

function placementsWithLayout(cast, layout) {
  if (!layout?.seats) {
    const {start, end, floor, height, stance} = layout?.formation ?? {start:0, end:1920, floor:900, height:480, stance:'standing'};
    return cast.map((role,index)=>({...role,seat:{center:start+(end-start)*(index+1)/(cast.length+1),floor,height,stance}}));
  }
  const byCharacter = new Map(layout.seats.map(seat => [seat.characterId, seat]));
  return cast.map(role => ({...role, seat: byCharacter.get(role.characterId)}));
}

function stageDisplayActors(actors,participants,library) {
  return actors.map(actor=>{
    const version=actor.version||participants.find(role=>role.characterId===actor.characterId)?.version;
    const pack=library.resolve(actor.characterId,version);
    return {...actor,localizedNames:require('../character-presentation.cjs').localizedNames(pack.manifest.presentation)};
  });
}

function stageAssets(pack) {
  const {poses, assets} = pack.read('appearance').composition || {};
  const rules = pack.read('appearanceRules');
  const file = relative => pathToFileURL(pack.file(relative)).href;
  function stageLayer(pose, id) {
    const asset = id && assets?.[id];
    if (!asset || asset.restricted) return null;
    const src = file(asset.file);
    if (!asset.width || !asset.height) return src;
    return {src, left:asset.x / pose.width, top:asset.y / pose.height,
      width:asset.width / pose.width, height:asset.height / pose.height, order:asset.order};
  }
  const posesOnStage: Record<string, {width:number; height:number; body:unknown; [part:string]:unknown}> = {};
  const outfits = ['work', 'normal', 'casual', rules?.defaults?.outfit].filter(id=>id && !rules?.restrictedOutfits?.includes(id));
  for (const key of ['sitting', 'standing']) {
    const pose = poses?.[key];
    if (!pose) continue;
    const layer = id => stageLayer(pose,id);
    const outfit = outfits.find(id => layer(pose.bodies?.[id]?.default));
    if (!outfit) continue;
    const body = layer(pose.bodies[outfit].default);
    const face = faceMappings(pose, outfit);
    const accessory = (slot, selected) => {
      const allowed = rules?.[slot+'Outfits']?.[selected];
      return selected && selected !== 'none' && (!allowed || allowed.includes(outfit)) ? layer(pose[slot]?.[selected]) : null;
    };
    const headwear = accessory('headwear', rules?.defaults?.headwear) ||
      (pack.manifest.characterId === 'example-work.tojiro' ? accessory('headwear','towel') : null);
    const parts = (pose.bodies[outfit].parts || []).map(layer).filter(Boolean);
    const waist = accessory('waist', rules?.defaults?.waist);
    if (waist) parts.push(waist);
    const expressions = Object.fromEntries(Object.entries<{eyes:string}>(profiles).flatMap(([emotion, profile]) => {
      const eyes = emotion !== 'sleep' && layer(face.eyes[profile.eyes]);
      return eyes ? [[emotion, eyes]] : [];
    }));
    posesOnStage[key] = {width:pose.width, height:pose.height, body, headwear, parts,
      eyes:layer(face.eyes.neutral), blink:layer(face.eyes.blink), closed:layer(face.eyes.sleep), expressions,
      mouths:(face.mouths.neutral || []).map(layer), eat:(face.mouths.eat || []).map(layer)};
  }
  const placeholder = !Object.keys(posesOnStage).length;
  if (placeholder) posesOnStage.standing = {width:1, height:1, body:file(pack.manifest.presentation.avatar), mouths:[], eat:[]};
  const rear = poses?.['back-sitting'];
  const rearOutfit = outfits.find(id => stageLayer(rear,rear?.bodies?.[id]?.default));
  return {poses:posesOnStage, placeholder, rear:stageLayer(rear,rear?.bodies?.[rearOutfit]?.default),
    voice:pack.manifest.presentation.voice ? file(pack.manifest.presentation.voice) : null};
}

module.exports = {placementsWithLayout, stageAssets, stageDisplayActors, createSceneMedia};
