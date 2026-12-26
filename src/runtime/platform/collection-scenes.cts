// @ts-nocheck
// Scene catalogs and scenery shared by the collection and character formats.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const C = require('./package-contract.cjs');
const P = require('./package-files.cjs');

const FORMAT = 'desket-collection-scenes';
const CHARACTER_FORMAT = 'desket-character-scenes';
const VERSION = 1;
const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const IMAGE = /\.(?:png|jpe?g|webp|gif)$/i;
const AUDIO = /\.(?:ogg|wav|mp3)$/i;

function fail(message) {
  throw C.fault('pkg-collection-scenes', {message});
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(label);
  return value;
}

function text(value, max, label) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max || /[\0\x00-\x1f]/.test(value)) fail(label);
  return value;
}

function id(value, label) {
  if (typeof value !== 'string' || value.length > 100 || !ID.test(value)) fail(label);
  return value;
}

function asset(value, type, label, payload) {
  try {
    const relative = C.relative(value, {payload});
    if (!type.test(relative)) fail(label);
    return relative;
  } catch {
    fail(label);
  }
}

function validateDialogue(value, payload, label) {
  object(value, label);
  if (!Object.keys(value).every(key => ['frame', 'nameplate'].includes(key))) fail(label + '-fields');
  if (typeof value.frame !== 'string' || typeof value.nameplate !== 'string') fail(label + '-pair');
  return {frame:asset(value.frame, IMAGE, label + '-frame', payload), nameplate:asset(value.nameplate, IMAGE, label + '-nameplate', payload)};
}

function validateScenery(value, payload, label = 'scene-scenery') {
  if (value === undefined) return undefined;
  object(value, label);
  const allowed = ['background', 'tables', 'tea', 'food', 'dialogue', 'music', 'ambient'];
  if (!Object.keys(value).every(key => allowed.includes(key))) fail(label + '-fields');
  const result = {};
  for (const key of ['background', 'tables', 'tea', 'food', 'music', 'ambient']) {
    if (value[key] !== undefined) result[key] = asset(value[key], ['music', 'ambient'].includes(key) ? AUDIO : IMAGE, label + '-' + key, payload);
  }
  if (value.dialogue !== undefined) result.dialogue = validateDialogue(value.dialogue, payload, label + '-dialogue');
  return result;
}

function validateBounds(entry, label, allowOverflow = false) {
  if (!Array.isArray(entry) || entry.length !== 4 || !entry.every(Number.isFinite)) fail(label);
  const [x, y, width, height] = entry;
  if (width <= 0 || height <= 0 || width > 100 || height > 100 ||
      (allowOverflow ? Math.abs(x) > 100 || Math.abs(y) > 100 : x < 0 || y < 0 || x + width > 100 || y + height > 100)) fail(label);
}

function validatePresentation(value) {
  const label = 'collection-scene-presentation';
  function fields(entry, keys, suffix) {
    object(entry, label + suffix);
    if (!Object.keys(entry).every(key => keys.includes(key))) fail(label + suffix);
  }
  fields(value, ['canvas', 'portrait', 'dialogue', 'composer'], '');
  if (value.canvas !== undefined) {
    const canvas = value.canvas;
    if (!Array.isArray(canvas) || canvas.length !== 2 || !canvas.every(size => Number.isInteger(size) && size >= 320 && size <= 4096)) fail(label + '-canvas');
    const ratio = canvas[0] / canvas[1];
    if (ratio < 9 / 16 || ratio > 32 / 10) fail(label + '-canvas');
  }
  if (value.portrait !== undefined) validateBounds(value.portrait, label + '-portrait');
  if (value.dialogue !== undefined) {
    const {dialogue} = value;
    fields(dialogue, ['style', 'bounds', 'nameplate', 'text'], '-dialogue');
    if (dialogue.style !== undefined && !['panel', 'fence'].includes(dialogue.style)) fail(label + '-dialogue-style');
    if (dialogue.bounds !== undefined) validateBounds(dialogue.bounds, label + '-dialogue-bounds');
    if (dialogue.nameplate !== undefined) validateBounds(dialogue.nameplate, label + '-dialogue-nameplate', true);
    if (dialogue.text !== undefined) validateBounds(dialogue.text, label + '-dialogue-text');
  }
  if (value.composer !== undefined) {
    const {composer} = value;
    fields(composer, ['edge', 'align', 'width'], '-composer');
    if (composer.edge !== undefined && !['top', 'bottom'].includes(composer.edge)) fail(label + '-composer-edge');
    if (composer.align !== undefined && !['start', 'center', 'end'].includes(composer.align)) fail(label + '-composer-align');
    if (composer.width !== undefined && (!Number.isFinite(composer.width) || composer.width < 35 || composer.width > 100)) fail(label + '-composer-width');
  }
  return structuredClone(value);
}

function validateSceneContext(value) {
  if (value === undefined) return undefined;
  object(value, 'collection-scene-context');
  const allowed = ['description', 'objects', 'exits', 'actions'];
  if (!Object.keys(value).every(key => allowed.includes(key))) fail('collection-scene-context-fields');
  const result = {};
  if (value.description !== undefined) result.description = text(value.description, 1000, 'collection-scene-context-description');
  if (value.objects !== undefined) {
    if (!Array.isArray(value.objects) || value.objects.length > 32) fail('collection-scene-context-objects');
    const seen = new Set();
    result.objects = value.objects.map(item => {
      object(item, 'collection-scene-context-object');
      if (!Object.keys(item).every(key => ['id', 'name', 'description'].includes(key))) fail('collection-scene-context-object-fields');
      const objectId = id(item.id, 'collection-scene-context-object-id');
      if (seen.has(objectId)) fail('collection-scene-context-object-duplicate');
      seen.add(objectId);
      return { id: objectId, name: text(item.name, 120, 'collection-scene-context-object-name'), ...(item.description === undefined ? {} : { description: text(item.description, 500, 'collection-scene-context-object-description') }) };
    });
  }
  if (value.exits !== undefined) {
    if (!Array.isArray(value.exits) || value.exits.length > 32) fail('collection-scene-context-exits');
    const seen = new Set();
    result.exits = value.exits.map(exit => {
      object(exit, 'collection-scene-context-exit');
      if (!Object.keys(exit).every(key => ['sceneId', 'label', 'description'].includes(key))) fail('collection-scene-context-exit-fields');
      const sceneId = id(exit.sceneId, 'collection-scene-context-exit-id');
      if (seen.has(sceneId)) fail('collection-scene-context-exit-duplicate');
      seen.add(sceneId);
      return { sceneId, label: text(exit.label, 120, 'collection-scene-context-exit-label'), ...(exit.description === undefined ? {} : { description: text(exit.description, 500, 'collection-scene-context-exit-description') }) };
    });
  }
  if (value.actions !== undefined) {
    if (!Array.isArray(value.actions) || value.actions.length > 32 || !value.actions.every(action => require('../dialogue-plan.cjs').sceneActions.includes(action))) fail('collection-scene-context-actions');
    result.actions = [...new Set(value.actions)];
  }
  return result;
}

function mergePresentation(defaults, override) {
  if (!defaults || !override) return override || defaults;
  const result = {...defaults, ...override};
  if (override.dialogue) result.dialogue = {...defaults.dialogue, ...override.dialogue};
  if (override.composer) result.composer = {...defaults.composer, ...override.composer};
  return result;
}

function validateScene(value, shared) {
  object(value, 'collection-scene');
  const allowed = ['id', 'group', 'name', 'opening', 'scenery', 'presentation', 'context', ...(shared ? ['layout', 'script'] : ['location'])];
  if (!Object.keys(value).every(key => allowed.includes(key))) fail('collection-scene-fields');
  const result = {
    id: id(value.id, 'collection-scene-id'),
    group: text(value.group ?? (shared ? '集合场景' : '角色场景'), 80, 'collection-scene-group'),
    name: text(value.name, 120, 'collection-scene-name'),
    opening: text(value.opening ?? value.name, 500, 'collection-scene-opening'),
  };
  const scenery = validateScenery(value.scenery, shared);
  if (!scenery?.background) fail('collection-scene-background');
  result.scenery = scenery;
  if (value.presentation !== undefined) result.presentation = validatePresentation(value.presentation);
  if (value.context !== undefined) result.context = validateSceneContext(value.context);
  if (value.location !== undefined) result.location = id(value.location, 'character-scene-location');
  if (value.layout !== undefined) {
    object(value.layout, 'collection-scene-layout');
    if (!Object.keys(value.layout).every(key => ['seats', 'formation', 'beatsPerRound'].includes(key))) fail('collection-scene-layout-fields');
    if (value.layout.formation !== undefined) {
      const formation = object(value.layout.formation, 'collection-scene-formation');
      if (!Object.keys(formation).every(key => ['start', 'end', 'floor', 'height', 'stance'].includes(key)) ||
          ![formation.start, formation.end, formation.floor, formation.height].every(Number.isFinite) ||
          formation.start < 0 || formation.end > 1920 || formation.start >= formation.end ||
          formation.floor < 0 || formation.floor > 1080 || formation.height <= 0 || formation.height > 1080 ||
          !['standing', 'sitting'].includes(formation.stance)) fail('collection-scene-formation');
    }
    if (value.layout.beatsPerRound !== undefined && (!Number.isInteger(value.layout.beatsPerRound) || value.layout.beatsPerRound < 1 || value.layout.beatsPerRound > 3)) fail('collection-scene-layout-beats');
    if (value.layout.seats !== undefined) {
      if (!Array.isArray(value.layout.seats) || value.layout.seats.length < 2 || value.layout.seats.length > 5) fail('collection-scene-layout-seats');
      const assigned = new Set();
      for (const seat of value.layout.seats) {
        object(seat, 'collection-scene-seat');
        if (!Object.keys(seat).every(key => ['characterId','center','floor','height','stance','near','facePlayer'].includes(key))) fail('collection-scene-seat-fields');
        id(seat.characterId, 'collection-scene-seat-character');
        if (assigned.has(seat.characterId)) fail('collection-scene-seat-duplicate');
        assigned.add(seat.characterId);
        if (![seat.center, seat.floor, seat.height].every(Number.isFinite) ||
          seat.center < 0 || seat.center > 1920 || seat.floor < 0 || seat.floor > 1080 || seat.height <= 0 || seat.height > 1080) fail('collection-scene-seat-position');
        if (!['standing', 'sitting'].includes(seat.stance)) fail('collection-scene-seat-stance');
        if (['near','facePlayer'].some(key => seat[key] !== undefined && typeof seat[key] !== 'boolean')) fail('collection-scene-seat-flags');
      }
    }
    result.layout = structuredClone(value.layout);
  }
  if (value.script !== undefined) result.script = validateScript(value.script, result.layout?.seats);
  return result;
}

function validateScript(value, seats) {
  if (!Array.isArray(value) || !value.length || value.length > 80) fail('collection-scene-script-length');
  const {profiles} = require('../expression.js');
  const steps = value.map(step => {
    object(step, 'collection-scene-script-step');
    if (!Object.keys(step).every(key => ['speaker', 'text', 'action', 'motion', 'emotion', 'camera', 'stance', 'waitFor', 'voice'].includes(key))) fail('collection-scene-script-fields');
    id(step.speaker, 'collection-scene-script-speaker');
    if (step.text !== undefined) text(step.text, 500, 'collection-scene-script-text');
    if (step.action !== undefined) text(step.action, 500, 'collection-scene-script-action');
    if (![step.text, step.action].some(entry => entry?.trim())) fail('collection-scene-script-empty-step');
    if (step.voice !== undefined) {
      id(step.voice, 'collection-scene-script-voice');
      if (!step.text?.trim()) fail('collection-scene-script-voice-text');
    }
    const options = {
      motion:['none', 'nod', 'eat'], emotion:Object.keys(profiles), camera:['wide', 'speaker'],
      stance:['standing', 'sitting'], waitFor:['continue'],
    };
    for (const [key, choices] of Object.entries(options)) {
      if (step[key] !== undefined && !choices.includes(step[key])) fail('collection-scene-script-' + key);
    }
    return {...step};
  });
  const speakers = new Set(steps.map(step => step.speaker));
  if (speakers.size > (seats?.length ?? 3) || seats && [...speakers].some(speaker => !seats.some(seat => seat.characterId === speaker))) fail('collection-scene-script-cast');
  return steps;
}

function validateCatalog(value, format, ownerKey, ownerId) {
  object(value, 'collection-scenes');
  const fields = ['format','version',ownerKey,'presentation','dialogue','scenes'];
  if (format === FORMAT) fields.push('rolePortraits');
  if (!Object.keys(value).every(key => fields.includes(key))) fail('collection-scenes-fields');
  if (value.format !== format || value.version !== VERSION) fail('collection-scenes-version');
  if (value[ownerKey] !== ownerId) fail('collection-scenes-identity');
  if (!Array.isArray(value.scenes) || value.scenes.length === 0 || value.scenes.length > 128) fail('collection-scenes-list');
  const scenes = value.scenes.map(scene => validateScene(scene, format === FORMAT)), seen = new Set(), locations = new Set();
  for (const scene of scenes) {
    if (seen.has(scene.id)) fail('collection-scene-duplicate');
    seen.add(scene.id);
    if (scene.location) {
      if (locations.has(scene.location)) fail('character-scene-location-duplicate');
      locations.add(scene.location);
    }
  }
  const presentation = value.presentation === undefined ? undefined : validatePresentation(value.presentation);
  const dialogue = value.dialogue === undefined ? undefined : validateDialogue(value.dialogue, format === FORMAT, 'collection-scenes-dialogue');
  const rolePortraits = value.rolePortraits;
  if (rolePortraits !== undefined) {
    const label = 'collection-scenes-role-portraits';
    for (const [role, portraits] of Object.entries(object(rolePortraits, label))) {
      id(role, label);
      for (const [scene, bounds] of Object.entries(object(portraits, label))) {
        id(scene, label);
        validateBounds(bounds, label);
      }
    }
  }
  return {format, version: VERSION, [ownerKey]:ownerId, ...(presentation ? {presentation} : {}),
    ...(dialogue ? {dialogue} : {}), ...(rolePortraits ? {rolePortraits:structuredClone(rolePortraits)} : {}), scenes};
}

function validate(value, collectionId) {
  return validateCatalog(value, FORMAT, 'collectionId', collectionId);
}

function characterScenes(pack) {
  const {characterId, entrypoints} = pack.manifest;
  if (!Object.hasOwn(entrypoints, 'scenes')) return [];
  const document = validateCatalog(pack.read('scenes'), CHARACTER_FORMAT, 'characterId', characterId);
  return materializeCatalog(document, relative => pack.file(relative), C.LIMITS.character.file).scenes;
}

function withDefaults(scene, defaults, characterId) {
  if (!defaults) return scene;
  const portraits = characterId && Object.hasOwn(defaults.rolePortraits || {},characterId) && defaults.rolePortraits[characterId];
  const portrait = portraits && Object.hasOwn(portraits,scene.id) && portraits[scene.id];
  const presentation = mergePresentation(portrait ? {...defaults.presentation,portrait} : defaults.presentation, scene.presentation);
  const dialogue = scene.scenery.dialogue ?? defaults.dialogue;
  return {...scene, scenery:{...scene.scenery, ...(dialogue ? {dialogue} : {})}, ...(presentation ? {presentation} : {})};
}

function materializeCatalog(document, resolveFile, limit) {
  const url = relative => {
    const file = resolveFile(relative);
    try {
      P.safe(file);
      const stat = fs.statSync(file);
      if (stat.isFile() && stat.size > 0 && stat.size <= limit) return pathToFileURL(file).href;
    } catch {}
    fail('collection-scene-resource-file');
  };
  const dialogue = value => ({frame:url(value.frame), nameplate:url(value.nameplate)});
  const defaults = {presentation:document.presentation, dialogue:document.dialogue && dialogue(document.dialogue), rolePortraits:document.rolePortraits};
  const scenes = document.scenes.map(scene => {
    const scenery = Object.fromEntries(Object.entries(scene.scenery).map(([key,value]) =>
      [key, key === 'dialogue' ? dialogue(value) : url(value)]));
    return withDefaults({...scene, scenery}, defaults);
  });
  return {scenes, defaults};
}

function resolve(root, document, index) {
  return resolveCatalogPayload(path.join(root, 'payload'), document, index).scenes;
}

function resolveCatalogPayload(source, document, index) {
  const indexed = index && new Set(index.map(entry => entry.path));
  return materializeCatalog(document, relative => {
    if (indexed && !indexed.has(relative)) fail('collection-scene-resource-index');
    return path.join(source, C.relative(relative).slice('payload/'.length));
  }, C.LIMITS.collection.file);
}

module.exports = {FORMAT, VERSION, validate, resolve, resolveCatalogPayload, characterScenes, withDefaults};
