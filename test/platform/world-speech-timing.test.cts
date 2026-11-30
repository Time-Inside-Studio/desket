// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {ReplyClock}=require('../../dist/runtime/playback.js'),{receiptTimeout}=require('../../dist/runtime/platform/world-speech-timing.cjs');
function playback(text){const clock=new ReplyClock({id:'line',text});let time=0,fullyVisibleAt=null;for(let step=0;step<7000;step++){clock.advance(100);time+=100;if(!clock.hasNext&&clock.textComplete&&fullyVisibleAt===null)fullyVisibleAt=time;if(clock.ended){if(clock.hasNext){clock.next();continue;}return {time,fullyVisibleAt,pages:clock.pages.length};}}throw Error('playback did not finish');}
test('long and multi-sentence speech gets enough time for the real playback clock',()=>{for(const text of ['字'.repeat(100),'字'.repeat(240),('好。').repeat(160),'你好。请坐。'+('谢'.repeat(120))]){const actual=playback(text);assert.ok(actual.time>20000,'case must exceed the former timeout');assert.ok(receiptTimeout(text)>actual.time,'watchdog must outlast active playback');}});
test('normal speech already has a reading beat before its end packet',()=>{const r=playback('别乱动。');assert.ok(r.time-r.fullyVisibleAt>=2500);assert.ok(receiptTimeout('别乱动。')>=20000);});
test('watchdog stays finite for unexpectedly large text',()=>{assert.equal(receiptTimeout('字'.repeat(5000)),600000);});
