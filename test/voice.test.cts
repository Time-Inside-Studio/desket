// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Rhythm}=require('../dist/runtime/voice.js'),S=require('./fixtures/companion.cts').createFixtureState();
const line={id:'voice-test',playbackVersion:1,text:'嗯，今天工作顺利。先坐下来慢慢说。',presentation:[{start:0,end:17,emotion:'amused'}]};
const packet=(offset,extra={})=>({id:line.id,version:1,offset,phase:'play',speaking:true,...extra});
test('voice follows new spoken glyphs, throttles bursts, and ignores punctuation',()=>{
  const r=new Rhythm();r.start(line);
  assert.ok(r.progress(packet(1),0));assert.equal(r.progress(packet(1),500),null);
  assert.equal(r.progress(packet(2),600),null);assert.ok(r.progress(packet(3),700));
  assert.equal(r.progress(packet(4),750),null);assert.ok(r.progress(packet(5),1100));
  assert.equal(r.progress(packet(6,{speaking:false}),1600),null);
});
test('pause, skip, stale packets and mute never produce a delayed syllable',()=>{
  for(const extra of [{phase:'pause'},{phase:'complete',speaking:false},{id:'old'},{version:2}]){
    const r=new Rhythm();r.start(line);assert.equal(r.progress(packet(1,extra),0),null);
  }
  const r=new Rhythm();r.start(line);r.configure({voiceSound:false});assert.equal(r.progress(packet(1),0),null);
  r.configure({voiceSound:true});assert.equal(r.progress(packet(1),600),null);assert.ok(r.progress(packet(3),700));
  r.configure({voiceVolume:0});assert.equal(r.progress(packet(4),1200),null);
  r.configure({voiceVolume:50,focusMode:true});assert.equal(r.progress(packet(5),1800),null);
});
test('hugs use one cue at the live action, rejecting duplicate, expired and unrelated events',()=>{
  const r=new Rhythm();r.start({...line,source:'desktop-hug'});
  assert.equal(r.progress(packet(1),0),null);
  const event={id:line.id,type:'hug',token:1,start:100,duration:2000};
  assert.equal(r.hug({...event,id:'other'},150),null);assert.equal(r.hug(event,99),null);
  assert.equal(r.hug(event,2200),null);assert.equal(r.hug(event,150).kind,'hug');assert.equal(r.hug(event,200),null);
  assert.equal(r.progress(packet(4),1000),null);
});
test('manual button has a single voice and emotion controls modest pitch and gain',()=>{
  const r=new Rhythm();r.configure({voiceVolume:50});r.start({...line,source:'desktop-voice'});
  const cue=r.progress(packet(1),0);assert.equal(cue.emotion,'amused');assert.equal(cue.gain,.5);assert.equal(cue.rate,1.07);
  assert.equal(r.progress(packet(4),1000),null);
});
test('scene sentence offsets select the correct part of the full utterance',()=>{
  const r=new Rhythm();r.start({...line,text:'先坐下来慢慢说。',spokenText:'先坐下来慢慢说。',fullText:line.text,offset:9,playbackVersion:2});
  assert.ok(r.progress(packet(10,{version:2}),0));assert.equal(r.progress(packet(10,{version:2}),600),null);
});
test('old saves get voice defaults and volume is bounded without accepting malformed values',()=>{
  const s=S.normalize({version:4,settings:{}}).settings;assert.equal(s.voiceSound,true);assert.equal(s.voiceVolume,45);
  assert.equal(S.validateSettings({voiceVolume:200},s).voiceVolume,100);
  assert.equal(S.validateSettings({voiceVolume:-5},s).voiceVolume,0);
  assert.equal(S.validateSettings({voiceVolume:'80',voiceSound:'false'},s).voiceVolume,45);
  assert.equal(S.validateSettings({voiceSound:false},s).voiceSound,false);
});
