// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {scenarioLayout} = require('./layout.cjs');
const {profiles} = require('../expression.js');

const seats = {
  bunji: {center:778, floor:944, scale:.84 * 1236 * .5 / 596, stance:'sitting', eyes:[227,283], near:true, facePlayer:true},
  tojiro: {center:960, floor:714, scale:.60 * 1128 * .5 / 524, stance:'sitting', eyes:[266,279]},
  kumade: {center:600, floor:784, scale:.68 * 1256 * .5 / 560, stance:'sitting', eyes:[260,239]},
  kitanomon: {center:1268, floor:729, height:515, stance:'standing', eyes:[356,88], poseHeights:{sitting:405}},
  sasakichi: {center:1580, floor:721, height:373, stance:'sitting', eyes:[490,148], poseHeights:{standing:495, sitting:390}},
};
const tables = [seats.kumade, seats.tojiro, seats.kitanomon, seats.sasakichi];

function placements(cast) {
  const prefix = 'example-work.';
  const assigned = cast.map(({characterId}) => {
    const key = characterId.slice(prefix.length);
    return characterId.startsWith(prefix) && Object.hasOwn(seats, key) ? seats[key] : null;
  });
  if (cast.length > 3 && (cast.length > scenarioLayout('break').seats.length || assigned.some(seat => !seat) || new Set(assigned).size !== cast.length)) {
    throw Error('四或五位同场时，请选择雨天休息室有固定站位的角色');
  }
  const free = tables.filter(seat => !assigned.includes(seat));
  return cast.map((role, index) => {
    const seat = assigned[index];
    if (seat) return {...role, seat};
    const {center, floor} = free.shift();
    return {...role, seat:{center, floor, height:470, stance:'sitting'}};
  });
}

function roomArt(root) {
  if (!root) return {background:pathToFileURL(path.join(__dirname, '../../../src/scenario-art/break.jpg')).href};
  const room = '03_场景背景/genba/Background_genba_tsumeshonai_ame';
  const get = relative => {
    const file = path.resolve(root, relative);
    if (!fs.existsSync(file)) throw Error(`找不到雨天休息室素材「${path.basename(relative)}」，请检查此前使用的场景素材目录。`);
    return pathToFileURL(file).href;
  };
  return {background:get(`${room}.png`), tables:get(`${room}_temae.png`),
    tea:get('04_道具/Item_yunomi_ocha.png'), food:get('04_道具/Item_bentou_yakiniku.png')};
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
  const file = relative => pathToFileURL(pack.file(relative)).href;
  const layer = id => id && assets?.[id] && !assets[id].restricted ? file(assets[id].file) : null;
  const posesOnStage = {};
  for (const key of ['sitting', 'standing']) {
    const pose = poses?.[key];
    const body = layer(pose?.bodies?.work?.default || pose?.bodies?.normal?.default || pose?.bodies?.casual?.default);
    if (!body) continue;
    const headwear = pack.manifest.characterId === 'example-work.tojiro' ? layer(pose.headwear?.towel) : null;
    const expressions = Object.fromEntries(Object.entries(profiles).flatMap(([emotion, profile]) => {
      const eyes = emotion !== 'sleep' && layer(pose.runtimeEyes?.[profile.eyes]);
      return eyes ? [[emotion, eyes]] : [];
    }));
    posesOnStage[key] = {width:pose.width, height:pose.height, body, headwear,
      eyes:layer(pose.runtimeEyes?.neutral), closed:layer(pose.runtimeEyes?.sleep), expressions,
      mouths:(pose.runtimeMouths?.neutral || []).map(layer), eat:(pose.runtimeMouths?.eat || []).map(layer)};
  }
  const placeholder = !Object.keys(posesOnStage).length;
  if (placeholder) posesOnStage.standing = {width:1, height:1, body:file(pack.manifest.presentation.avatar), mouths:[], eat:[]};
  return {poses:posesOnStage, placeholder, rear:layer(poses?.['back-sitting']?.bodies?.work?.default),
    voice:pack.manifest.presentation.voice ? file(pack.manifest.presentation.voice) : null};
}

module.exports = {roomArt, placements, stageAssets, stageDisplayActors};
