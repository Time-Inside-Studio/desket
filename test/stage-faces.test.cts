// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {castOptions,localFaces,validateFaces}=require('../dist/runtime/shared-chat/stage-faces.cjs');

test('stage expression plans preserve dialogue spans and limit listeners to in-scene supported eyes',()=>{
  const cast=castOptions([{characterId:'first',poses:{standing:{expressions:{concern:'eye-a'}}}},
    {characterId:'second',wardrobe:{looks:{work:{poses:{standing:{expressions:{puzzled:'eye-b'}}}}}}}]);
  const beats=[{id:'beat',speaker:'first',text:'当心。没事吧？'}];
  const local=localFaces(beats,cast);
  assert.equal(local[0].segments.length,2);
  assert.equal(local[0].listeners[0].actor,'second');
  const segments=[{start:0,end:3,emotion:'concern'},{start:3,end:7,emotion:'neutral'}];
  const item={id:'beat',speaker:'first',segments,listeners:[{actor:'first',start:0,emotion:'concern'},
    {actor:'missing',start:0,emotion:'puzzled'},{actor:'second',start:1,emotion:'puzzled'},{actor:'second',start:3,emotion:'puzzled'}]};
  const [result]=validateFaces([item],beats,cast,local);
  assert.equal(result.source,'model');
  assert.deepEqual(result.listeners,[{actor:'second',start:3,emotion:'puzzled'}]);
  assert.deepEqual(validateFaces([{...item,speaker:'second'}],beats,cast,local),local);
  assert.deepEqual(validateFaces([{...item,segments:segments.slice(1)}],beats,cast,local),local);
});
