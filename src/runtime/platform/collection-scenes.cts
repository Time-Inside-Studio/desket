// @ts-nocheck
// Collection-owned shared scene resources. Character packages remain responsible
// for the actor artwork and voice assets used inside these scenes.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const C = require('./package-contract.cjs');
const P = require('./package-files.cjs');

const FORMAT = 'desket-collection-scenes';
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

function asset(value, type, label) {
  try {
    const relative = C.relative(value);
    if (!type.test(relative)) fail(label);
    return relative;
  } catch {
    fail(label);
  }
}

function validateScenery(value, label = 'scene-scenery') {
  if (value === undefined) return undefined;
  object(value, label);
  const allowed = ['background', 'tables', 'tea', 'food', 'dialogue', 'music', 'ambient'];
  if (!Object.keys(value).every(key => allowed.includes(key))) fail(label + '-fields');
  const result = {};
  for (const key of ['background', 'tables', 'tea', 'food', 'music', 'ambient']) {
    if (value[key] !== undefined) result[key] = asset(value[key], ['music', 'ambient'].includes(key) ? AUDIO : IMAGE, label + '-' + key);
  }
  if (value.dialogue !== undefined) {
    object(value.dialogue, label + '-dialogue');
    if (!Object.keys(value.dialogue).every(key => ['frame', 'nameplate'].includes(key))) fail(label + '-dialogue-fields');
    if (typeof value.dialogue.frame !== 'string' || typeof value.dialogue.nameplate !== 'string') fail(label + '-dialogue-pair');
    result.dialogue = {};
    for (const key of ['frame', 'nameplate']) result.dialogue[key] = asset(value.dialogue[key], IMAGE, label + '-dialogue-' + key);
  }
  return result;
}

function validateScene(value) {
  object(value, 'collection-scene');
  const allowed = ['id', 'group', 'name', 'opening', 'scenery', 'layout', 'script'];
  if (!Object.keys(value).every(key => allowed.includes(key))) fail('collection-scene-fields');
  const result = {
    id: id(value.id, 'collection-scene-id'),
    group: text(value.group ?? '集合场景', 80, 'collection-scene-group'),
    name: text(value.name, 120, 'collection-scene-name'),
    opening: text(value.opening ?? value.name, 500, 'collection-scene-opening'),
  };
  const scenery = validateScenery(value.scenery);
  if (!scenery?.background) fail('collection-scene-background');
  result.scenery = scenery;
  if (value.layout !== undefined) {
    object(value.layout, 'collection-scene-layout');
    if (!Object.keys(value.layout).every(key => ['seats', 'beatsPerRound'].includes(key))) fail('collection-scene-layout-fields');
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

function validate(value, collectionId) {
  object(value, 'collection-scenes');
  if (!Object.keys(value).every(key => ['format','version','collectionId','scenes'].includes(key))) fail('collection-scenes-fields');
  if (value.format !== FORMAT || value.version !== VERSION) fail('collection-scenes-version');
  if (value.collectionId !== collectionId) fail('collection-scenes-identity');
  if (!Array.isArray(value.scenes) || value.scenes.length === 0 || value.scenes.length > 128) fail('collection-scenes-list');
  const scenes = value.scenes.map(validateScene), seen = new Set();
  for (const scene of scenes) {
    if (seen.has(scene.id)) fail('collection-scene-duplicate');
    seen.add(scene.id);
  }
  return {format: FORMAT, version: VERSION, collectionId, scenes};
}

function materialize(source, scene, indexed) {
  const url = relative => {
    if (indexed && !indexed.has(relative)) fail('collection-scene-resource-index');
    const file = path.join(source, C.relative(relative).slice('payload/'.length));
    try {
      P.safe(file);
      const stat = fs.statSync(file);
      if (stat.isFile() && stat.size > 0 && stat.size <= C.LIMITS.collection.file) return pathToFileURL(file).href;
    } catch {}
    fail('collection-scene-resource-file');
  };
  const scenery = Object.fromEntries(Object.entries(scene.scenery).map(([key,value]) =>
    [key, key === 'dialogue' ? {frame:url(value.frame), nameplate:url(value.nameplate)} : url(value)]));
  return {...scene, scenery};
}

function resolve(root, document, index) {
  return resolvePayload(path.join(root, 'payload'), document, index);
}

function resolvePayload(source, document, index) {
  const indexed = index && new Set(index.map(entry => entry.path));
  return document.scenes.map(scene => materialize(source, scene, indexed));
}

module.exports = {FORMAT, VERSION, validate, resolve, resolvePayload};
