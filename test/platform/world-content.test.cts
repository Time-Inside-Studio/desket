// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {contactContent}=require('../../dist/runtime/platform/world-content.cjs');
const upper={id:'upper',characterId:'example-work.tojiro'},lower={id:'lower',characterId:'example-work.bunji'};
test('canonical contact cannot leak to reverse pair, strangers or an unbound relationship',()=>{
  assert.equal(contactContent('above-pressure',[upper,lower],()=>false),null);
  assert.equal(contactContent('above-pressure',[lower,upper],()=>true),null);
  assert.equal(contactContent('below-pressure',[upper,lower],()=>true),null);
  assert.equal(contactContent('above-pressure',[upper,{...lower,characterId:'someone.else'}],()=>true),null);
  let n=0;assert.equal(contactContent('above-pressure',[upper,lower],()=>++n===1),null);
});
