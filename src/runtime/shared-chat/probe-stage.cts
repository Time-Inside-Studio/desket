// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const assert = require('node:assert/strict');
const {BrowserWindow} = require('desket-host');
const {Store} = require('./store.cjs');
const {scenarioLayout} = require('../scenario-stage/layout.cjs');
const {localStageVoices} = require('../scenario-stage/original-audio.cjs');

async function run({check,chat,click,js,until,calls,service,controller,store}) {
  const guest = 'example-work.kitanomon';
  const ids = scenarioLayout('break').seats;
  await click('input[name="inline-chat-mode"][value="scenario"]');
  await chat('preferences',{windowSelection:ids.slice(0,3)});
  await until(() => js("document.querySelectorAll('#inline-chat input[data-character]:checked').length===3"),'base cast selected');
  for (const id of ids.slice(3)) {
    const selector = `#inline-chat input[data-character="${id}"]`;
    await until(() => js(`!!document.querySelector(${JSON.stringify(selector+':enabled')})`),'guest installed and selectable');
    await click(selector);
  }
  await until(() => js("document.querySelectorAll('#inline-chat input[data-character]:checked').length===5 && !!document.querySelector('#chat-start:enabled')"),'five installed roles selected');
  await assert.rejects(chat('start',{surface:'window',ids,topic:'人数校验'}),/2–4/);
  await assert.rejects(chat('start',{surface:'window',ids,topic:'人数校验',backdropId:'office'}),/2–3/);
  await assert.rejects(chat('start',{surface:'window',ids:[...ids.slice(0,3),'test.guest'],topic:'名单校验',backdropId:'break'}),/固定站位/);
  check('higher capacity is scoped to the original rainy-room cast',!service.active && calls.length===0);
  await click('#chat-start');
  const find = () => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('/scenario-stage/index.html'));
  await until(() => find()?.isVisible() && service.active?.live,'stage and API-backed opening');
  const stage = find();
  const stageJs = source => stage.webContents.executeJavaScript(source);
  const send = (name,input) => stageJs(`window.scene.command(${JSON.stringify(name)},${JSON.stringify(input)})`);
  const bunjiFacesPlayer = () => stageJs(`document.querySelector('[data-role="${ids[0]}"]').dataset.facing === 'front'`);
  const sceneCast = await stageJs("Array.from(document.querySelectorAll('.actor'), actor => [actor.dataset.role, actor.querySelector('img').naturalWidth])");
  check('platform entry opens a stage with all five installed roles',sceneCast.length===5&&sceneCast.every(([id,width])=>ids.includes(id)&&width>0)&&await stageJs("document.getElementById('room').naturalWidth>0"));
  const geometry = await stageJs(`Array.from(document.querySelectorAll('.actor'), actor => [actor.dataset.role,
    Math.round(parseFloat(actor.style.left)*19.2), Math.round(1080-parseFloat(actor.style.bottom)*10.8), actor.parentElement.id])`);
  const seatGeometry = new Map(geometry.map(([id,...position])=>[id,position]));
  assert.deepEqual(ids.map(id=>seatGeometry.get(id)),[[778,944,'near-actors'],[960,714,'actors'],[600,784,'actors'],[1268,729,'actors'],[1580,721,'actors']]);
  check('five roles keep the original seat coordinates and depth',seatGeometry.size===5);
  check('ExampleCharacter faces the player on entry',await bunjiFacesPlayer());
  if (process.env.JURODO_ART_ROOT) check('local foreground layer is loaded',await stageJs("document.getElementById('tables').naturalWidth>0"));
  if (process.argv.includes('--original-dialogue-probe')) {
    const dialogue = await stageJs(`(() => {
      const box = document.getElementById('dialogue');
      const frame = document.getElementById('dialogue-frame'), nameplate = document.getElementById('dialogue-nameplate');
      const next = document.getElementById('next');
      return {visible:box.classList.contains('original-frame') && !frame.hidden && !nameplate.hidden,
        sources:[frame.src.split('/').at(-1), nameplate.src.split('/').at(-1)],
        widths:[frame.naturalWidth, nameplate.naturalWidth], outsideCamera:!document.getElementById('camera').contains(box),
        arrow:next.getAttribute('aria-label') === '下一句' && getComputedStyle(next,'::after').clipPath !== 'none'};
    })()`);
    assert.deepEqual(dialogue.sources, ['System_message_window_fence.png', 'System_message_name_fence.png']);
    assert.deepEqual(dialogue.widths, [1968, 596]);
    check('original dialogue frame and nameplate render outside camera with next arrow', dialogue.visible && dialogue.outsideCamera && dialogue.arrow);
  }
  const request = index => JSON.parse(calls[index].messages.at(-1).content);
  check('stage opening includes all present roles but requests only three speakers once',calls.length===1 && request(0).scene.place.includes('休息室') && request(0).participants.length===5 && request(0).speakerOrder.length===3);
  const line = service.active.live.id;
  await chat('ack',{id:line});
  check('platform text panel cannot acknowledge a stage line',service.active.live?.id===line && service.active.row.lines.length===0);
  await until(() => js("!!document.querySelector('#chat-focus-stage')"),'return-to-stage button');
  await chat('visibility',{visible:false});
  check('closing the text panel keeps stage chat active',!!service.active && stage.isVisible());
  async function finishRound(total, count = 3) {
    for (let index=total-count+1;index<=total;index++) {
      await until(() => stageJs("!document.getElementById('next').disabled"),'stage line available');
      await stageJs("document.getElementById('next').click()");
      await until(() => service.active?.row.lines.length===index,'stage receipt recorded');
    }
    await until(() => service.active?.stage==='waiting'&&!service.active.batch,'stage ready for next round');
  }
  await finishRound(3);
  check('stage receipts save the round in the order sent to the model',JSON.stringify(service.active.row.lines.map(value=>value.speaker))===JSON.stringify(request(0).speakerOrder));
  await send('nudge');
  await finishRound(6);
  check('two three-beat rounds cover all five and retain all actors',calls.length===2 && request(1).speakerOrder.length===3 && new Set(service.active.row.lines.map(value=>value.speaker)).size===5 && await stageJs("document.querySelectorAll('.actor').length===5"));
  const size = (id,name) => stageJs(`(async () => {
    const actor=document.querySelector('[data-role="${id}"]'), baseline=actor.style.getPropertyValue('--height');
    const toggle=Array.from(document.querySelectorAll('#stances button')).find(button=>button.textContent.startsWith('${name}'));
    toggle.click();await actor.querySelector('img').decode();
    const alternate=actor.style.getPropertyValue('--height');
    toggle.click();await actor.querySelector('img').decode();
    return [baseline,alternate].map(height=>Math.round(parseFloat(height)*10.8));
  })()`);
  check('formal stage retains both guests’ accepted pose proportions',JSON.stringify(await size(guest,'北野门'))==='[515,405]' && JSON.stringify(await size(ids.at(-1),'笹吉'))==='[390,495]');

  check('stage exposes volume and preview controls', await stageJs('!document.getElementById("voice-controls").hidden'));
  const voices = localStageVoices(process.env.JURODO_GAME_ROOT, ids.map(characterId => ({characterId})));
  await stageJs(`(() => {
    window.voiceProbe = [];
    const playback = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const clips = window.voiceProbe;
      const clip = {overlap:clips.some(other => !other.ended), volume:this.volume};
      clips.push(clip);
      this.addEventListener('ended', () => { clip.ended = this.currentTime >= this.duration - .02; }, {once:true});
      return playback.call(this).then(() => { clip.source = this.currentSrc; });
    };
    const slider = document.getElementById('voice-volume');
    slider.value = '65';
    slider.dispatchEvent(new Event('input'));
  })()`);
  const resetVoice = () => stageJs('void (window.voiceProbe = [])');
  const readVoice = () => stageJs('window.voiceProbe');
  for (const [index,id] of ids.entries()) {
    await resetVoice();
    await send('turn',{text:'请回一句。',target:id,follow:false});
    await until(() => stage.webContents.isCurrentlyAudible(),`${id} audio output`,10000);
    assert.equal(service.active.live?.speaker,id);
    assert.ok(await bunjiFacesPlayer());
    if (index === 0) {
      await until(() => service.active?.stage === 'waiting' && service.active.row.lines.length === 8,'long reply ends naturally');
      const clips = await readVoice();
      check('long reply plays overlapping clips to completion', clips.length > 3 && clips.some(clip => clip.overlap) && clips.every(clip => clip.ended));
    } else await finishRound(8+index*2,1);
    const clips = await readVoice();
    assert.ok(clips.length && clips.every(clip => clip.ended && clip.volume === .65 && clip.source && (!voices[id] || clip.source === voices[id])),`${id} complete clips and correct source`);
  }
  check('five speakers output stage audio and ExampleCharacter remains front-facing',await bunjiFacesPlayer()&&calls.length===7);
  await resetVoice();
  await send('turn',{text:'短句验收',target:ids[0],follow:false});
  await until(() => service.active?.stage === 'waiting' && service.active.row.lines.length === 18,'short reply ends naturally');
  const short = await readVoice();
  check('short reply plays one complete clip', short.length === 1 && short[0].ended);
  await until(() => stageJs('!document.getElementById("voice-preview").disabled'),'preview button ready',5000);
  await resetVoice();
  await stageJs(`document.getElementById('target').value = ${JSON.stringify(ids.at(-1))}; document.getElementById('voice-preview').click()`);
  await until(() => stageJs('window.voiceProbe[0]?.ended'),'preview ends',5000);
  const preview = await readVoice();
  check('preview plays the chosen role at the selected volume',preview.length === 1 && preview[0].volume === .65 && (!voices[ids.at(-1)] || preview[0].source === voices[ids.at(-1)]) && calls.length === 8);
  const repliesBeforeClose = service.active.row.lines.length;
  await send('turn',{text:'请给我一杯茶。',target:guest,follow:false});
  await until(() => stageJs("document.getElementById('camera').dataset.zoom==='2.6' && document.getElementById('speaker').textContent==='北野门'"),'guest close-up');
  check('installed guest responds to the player in a close-up',service.active?.live?.speaker===guest && service.active.live.toPlayer && calls.length===9);
  stage.close();
  await until(() => !service.active&&!find(),'stage closed and session released');
  const closed = store.data.sessions.at(-1);
  const reopened = new Store(require('node:path').dirname(store.root));
  check('exit saves completed lines and reloads the five-person archive',!reopened.fatal&&reopened.session(closed.id).participants.length===5&&closed.status==='cancelled'&&closed.lines.length===repliesBeforeClose+1&&closed.lines.at(-1).kind==='user'&&controller.view().instances.length===0);
  await chat('visibility',{visible:true});
  await chat('start',{surface:'window',ids:ids.slice(0,2),topic:'办公室测试',backdropId:'office'});
  check('the Office scene retains inline chat',service.active?.backdrop.id==='office'&&!find()&&calls.length===9);
  await chat('stop');
  assert.ok(!service.active);
}

module.exports = {run};
