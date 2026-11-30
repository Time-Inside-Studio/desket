// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {expressions}=require('../../dist/runtime/platform/generic-interaction/capabilities.cjs');
test('expression capabilities reflect current pose and require all expression layers',()=>{
 const standing={runtimeEyes:{neutral:'eye',happy:'smile',shy:'shy'},runtimeMouths:{neutral:['mouth'],happy:['smile-mouth']},runtimeBlush:'blush'};
 const sitting={runtimeEyes:{neutral:'eye'},runtimeMouths:{neutral:['mouth'],happy:[]}};
 const appearance={composition:{poses:{standing,sitting,back:{back:true}}}};
 assert.ok(expressions(appearance,'standing').includes('amused'));assert.ok(expressions(appearance,'standing').includes('shy'));assert.ok(!expressions(appearance,'sitting').includes('amused'));assert.deepEqual(expressions(appearance,'back'),[]);assert.deepEqual(expressions(appearance,'missing'),[]);
 standing.runtimeBlush=null;assert.ok(!expressions(appearance,'standing').includes('shy'));standing.expressionBlush={'脸红':'variant'};assert.ok(expressions(appearance,'standing').includes('flushed'));assert.ok(!expressions(appearance,'standing').includes('sleep'));
});
