// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {rainState,changeWet,withConditions,validateLook} = require('../dist/runtime/scenario-stage/rain.cjs');

const actor = {characterId:'example-work.bunji',name:'示例角色',seat:{stance:'standing',center:450,floor:700}};
const variants = [{weather:'rain'},{weather:'unspecified'}];
const outdoors = {view:{id:'genba/Background_genba_shizaiokiba',variants},actors:[actor]};
const indoors = {view:{id:'genba/Background_genba_tsumeshonai',variants},actors:[actor]};
const rain = {environment:{weather:'rain'}};
const clear = {environment:{weather:'unspecified'}};

test('rain exposure and wet clothing are independent across scene and weather changes', () => {
  const wet = new Set(), exposed = rainState(outdoors,rain,wet);
  assert.equal(exposed.actors[0].exposed,true);
  changeWet(exposed,wet,actor.characterId,'soak');
  assert.throws(() => changeWet(rainState(outdoors,rain,wet),wet,actor.characterId,'dry'),/无法/);
  const sheltered = rainState(indoors,rain,wet);
  assert.equal(sheltered.actors[0].exposed,false);
  assert.equal(sheltered.actors[0].wet,true);
  const afterRain = rainState(indoors,clear,wet);
  const context=withConditions({name:'休息室'},afterRain).conditions;
  assert.deepEqual(context.bodyState,{characterId:actor.characterId,name:actor.name,surface:'wet',exposed:false});
  assert.deepEqual(context.bodyStates,[context.bodyState]);
  changeWet(afterRain,wet,actor.characterId,'dry');
  assert.equal(wet.size,0);
});

test('unreviewed locations and absent actors cannot change wet state', () => {
  const wet=new Set(), other = {...outdoors,view:{id:'genba/other',variants}};
  const unknown=rainState(other,rain,wet);
  assert.equal(unknown.region,null);
  assert.equal(unknown.area,'unreviewed');
  assert.throws(() => changeWet(unknown,wet,actor.characterId,'soak'),/无法/);
  const noExampleCharacter = rainState({...outdoors,actors:[]},rain,wet);
  assert.equal(withConditions({},noExampleCharacter).conditions.bodyState,undefined);
  assert.throws(() => changeWet(noExampleCharacter,wet,actor.characterId,'soak'),/无法/);
});

test('partial rain affects only the checked region; original wet art follows real outfits and poses',()=>{
  const peer={...actor,characterId:'peer',seat:{...actor.seat,center:1500},wardrobe:{initial:'work',looks:{work:{poses:{standing:{substates:[{id:'original',surface:'dry'},{id:'wet',surface:'wet',effect:'original.png'}]}}}}}};
  const partial={view:{id:'konbini/Background_konbini_genba',variants},actors:[actor,peer]};
  const wet=new Set(),looks=new Map();
  const state=rainState(partial,rain,wet,looks);
  assert.deepEqual(state.region,[0,46,49,100]);
  assert.deepEqual(state.actors.map(member=>member.exposed),[true,false]);
  changeWet(state,wet,actor.characterId,'soak');
  assert.equal(wet.has(peer.characterId),false);
  looks.set(peer.characterId,validateLook(peer,{outfit:'work',pose:'standing',substate:'wet'}));
  assert.throws(()=>validateLook(peer,{outfit:'work',pose:'standing',substate:'made-up'}),/无效/);
  const [,selected]=rainState(partial,clear,wet,looks).actors;
  assert.equal(selected.manualWet,true);
  assert.equal(selected.heldWet,false);
  assert.equal(selected.original,'wet');
});
