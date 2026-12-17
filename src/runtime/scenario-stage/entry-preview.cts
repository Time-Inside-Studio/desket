'use strict';

function entryPreview(library,input,{characterLibrary,participants=[]}:{characterLibrary?:unknown;participants?:Array<{characterId:string;version:string}>}={}) {
  const view = library.catalog.views.get(input?.view);
  if (!view || !view.variants.some(variant => variant.id === input.variant) || !Array.isArray(input.ids)) throw Error('预览选项无效');
  if (!input.ids.length) {
    const {background,tables} = library.catalog.scenery(view,input.variant);
    return {background,tables,actors:[]};
  }
  if (library.configurations.get(input.id)?.viewId !== view.id) throw Error('配置不属于此取景');
  const {actors,scenery} = library.select(input.id,input.ids,input.variant);
  const references=actors.map(actor=>({characterId:actor.characterId,version:actor.version||participants.find(role=>role.characterId===actor.characterId)?.version}));
  const presented=characterLibrary?require('../character-presentation.cjs').projectParticipants(references,characterLibrary):[];
  const foreground = actors.find(actor => actor.seat.near);
  return {background:scenery.background,tables:scenery.tables,actors:actors.map(actor => {
    const {seat} = actor;
    const pose = actor.poses[seat.stance] || Object.values(actor.poses)[0];
    const rear = pose.back || actor === foreground && seat.stance === 'sitting' && !seat.facePlayer && actor.rear;
    const layers = rear ? [pose.back ? pose.body : actor.rear] : [pose.body,pose.eyes,pose.mouths[0],pose.headwear];
    return {id:actor.characterId,name:actor.name,localizedNames:presented.find(role=>role.characterId===actor.characterId)?.localizedNames||{},slot:seat.original?.slot ?? null,near:!!seat.near,center:seat.center/1920,floor:seat.floor/1080,
      height:(seat.poseHeights?.[seat.stance] ?? (seat.scale ? pose.height * seat.scale : seat.height))/1080,
      ratio:pose.width/pose.height,layers:layers.filter(Boolean)};
  })};
}

module.exports = {entryPreview};
