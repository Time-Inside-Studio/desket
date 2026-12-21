// @ts-nocheck — Legacy browser script or shared CommonJS module.
'use strict';

const el = id => document.getElementById(id);
const command = (name, input) => window.scene.command(name, input);
const message = error => error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
const tr = (value, values = {}) => typeof value === 'function' ? window.sceneTranslate?.(value, values) ?? '' : String(value ?? '');
const displayName = role => role?.localizedNames?.[window.desketI18n?.language] || role?.name || '';
const segmenter = new Intl.Segmenter('zh-CN', {granularity:'grapheme'});
const glyphs = text => Array.from(segmenter.segment(text), glyph => glyph.segment);
const sceneWidth = 1920;
const sceneHeight = 1080;

function layer(img, source) {
  if (img.hidden !== !source) img.hidden = !source;
  if (!source || img.stageSource === source) return;
  img.stageSource = source;
  if (typeof source === 'object') {
    Object.assign(img.style, {left:`${source.left * 100}%`, top:`${source.top * 100}%`,
      width:`${source.width * 100}%`, height:`${source.height * 100}%`, zIndex:String(source.order), objectFit:'fill'});
    source = source.src;
  } else if (img.dataset.layer) {
    for (const key of ['left','top','width','height','zIndex','objectFit']) img.style[key] = '';
  }
  if (img.getAttribute('src') !== source) {
    img.crossOrigin = 'anonymous';
    img.src = source;
  }
}

function buildActor(role, index) {
  const node = document.querySelector('.actor[data-role="' + CSS.escape(role.characterId) + '"]');
  const layers = node.querySelector('.layers');
  const [body, eyes, mouth, headwear] = layers.querySelectorAll('img');
  const actor = {role, node, layers, body, eyes, mouth, headwear, front:true, phase:index * 630};
  setPose(actor, role.seat.stance);
  return actor;
}

function setPose(actor, stance) {
  const pose = actor.role.poses[stance] || Object.values(actor.role.poses)[0];
  actor.stance = actor.role.poses[stance] ? stance : Object.keys(actor.role.poses)[0];
  actor.pose = pose;
  actor.node.dataset.pose = actor.stance;
  const seat = actor.role.seat;
  const placement = seat.posePlacements?.[actor.stance];
  const height = placement?.height ?? seat.poseHeights?.[actor.stance] ?? (seat.scale ? pose.height * seat.scale : seat.height);
  actor.center = (placement?.center ?? seat.center) / sceneWidth;
  actor.floor = (placement?.floor ?? seat.floor) / sceneHeight;
  positionActor(actor);
  actor.node.style.setProperty('--height', `${height / sceneHeight * 100}%`);
  actor.node.style.setProperty('--ratio', pose.width / pose.height);
  faceActor(actor, actor.front);
}

function positionActor(actor) {
  const [x, y] = actor.position ?? [0, 0];
  actor.node.classList.add('scene-stage-actor-position');
  actor.node.style.left = `${(actor.center + x) * 100}%`;
  actor.node.style.bottom = `${(1 - actor.floor - y) * 100}%`;
}

function faceActor(actor, front) {
  const rear = actor.pose.back ? actor.pose.body : !front && !actor.role.seat.facePlayer && actor.role.seat.near && actor.stance === 'sitting' && actor.role.rear;
  actor.front = !rear;
  actor.node.dataset.facing = rear ? 'rear' : 'front';
  layer(actor.body, rear || actor.pose.body);
  const parts = rear ? [] : actor.pose.parts || [];
  actor.parts ??= [];
  while (actor.parts.length > parts.length) actor.parts.pop().remove();
  parts.forEach((source, index) => {
    if (!actor.parts[index]) {
      const image = new Image();
      image.draggable = false;
      image.alt = '';
      image.dataset.layer = 'part';
      actor.layers.insertBefore(image, actor.eyes);
      actor.parts.push(image);
    }
    layer(actor.parts[index], source);
  });
  drawExpression(actor);
  layer(actor.mouth, rear ? null : actor.pose.mouths[0]);
  layer(actor.headwear, rear ? null : actor.pose.headwear);
  actor.refreshLook?.();
  actor.refreshManualControls?.();
}

function drawExpression(actor) {
  const emotion = actor.manualEmotion ?? actor.weatherEmotion ?? actor.emotion;
  const eyes = actor.pose.expressions?.[emotion];
  const closed = actor.chewing && actor.manualEmotion == null ? actor.pose.closed : null;
  const blink = actor.blinking ? actor.pose.blink : null;
  const shownEmotion = actor.front && eyes ? emotion : 'neutral';
  if (actor.node.dataset.emotion !== shownEmotion) actor.node.dataset.emotion = shownEmotion;
  layer(actor.eyes, actor.front ? closed || blink || eyes || actor.pose.eyes : null);
}

function drawIdleMotion(actor, now) {
  const time = now + actor.phase;
  actor.blinking = window.DesketExpression.isBlinking(time);
  actor.layers.style.scale = `1 ${window.DesketExpression.breathingScale(time)}`;
  drawExpression(actor);
}

function upperBodyCamera(actor, width, height) {
  const {left, right, top, bottom} = actor.pose.closeup;
  const node = actor.node;
  const headTop = node.offsetTop + top * node.offsetHeight;
  const torsoBottom = node.offsetTop + bottom * node.offsetHeight;
  const center = node.offsetLeft + ((left + right) / 2 - .5) * node.offsetWidth;
  return frameUpperBody({width,height,headTop,torsoBottom,center,bodyWidth:(right - left) * node.offsetWidth});
}

async function stage() {
  el('stage').hidden = false;
  const {state:initial, actors:roles, scenery, presentation, layout, appearance:theme, title, adjustableVoice, completeVoice, environmentOptions, manualActors, alternateSharedSlots, travelOptions, onlineScenario} = await command('boot');
  if (theme && !window.windowAppearance) document.documentElement.dataset.platformAppearance = theme;
  el('stage-caption').textContent = title;
  const dialogue = el('dialogue');
  window.setScenePresentation(el('view'), dialogue, el('group-composer'), presentation, roles.some(role => role.characterId === 'example-work.bunji'));
  window.createStageEnvironment?.({options:environmentOptions,scenery,command});
  const travel = window.createStageTravel?.({options:travelOptions, roles, command,
    prefersRain:() => scenery.environment?.weather === 'rain'});
  el('stage-topic').textContent = initial.topic;
  layer(el('room'), scenery.background);
  const fill = roles.some(role => Object.values(role.poses).some(pose => pose.closeup));
  window.scenarioStageView.stage({roles, scenery, fill});
  if (fill) {
    const syncFill = () => layer(el('view').querySelector('.camera-fill'), el('room').getAttribute('src'));
    new MutationObserver(syncFill).observe(el('room'), {attributes:true,attributeFilter:['src']});
    syncFill();
  }
  layer(el('tables'), scenery.tables);
  const tea = [...el('props').querySelectorAll('[data-scenery=tea]')];
  const food = el('props').querySelector('[data-scenery=food]');
  const actors = new Map(roles.map((role,index) => [role.characterId, buildActor(role,index)]));
  const foregroundActor = [...actors.values()].find(actor => actor.role.seat.near);
  let state = initial, display = null, frame = 0, idleFrame = 0, lastIdleFrame = -Infinity;
  let muted = false, wide = false, audio, activeSound, acting = false;
  const resetPosition = el('scene-position-reset');
  let layoutEditor;
  if (layout) {
    el('camera').toggleAttribute('data-editable-layers',true);
    const sceneryLayers = [
      ['background', [el('room')], ($)=>$['scene-layer-background'], scenery.background],
      ['foreground', [el('tables')], ($)=>$['scene-layer-foreground'], scenery.tables],
      ['tea', tea, ($)=>$['scene-layer-props'], scenery.tea],
      ['food', [food], ($)=>$['scene-layer-food'], scenery.food],
    ].filter(([, , , source])=>source).map(([id, nodes, label])=>({
      id:'scenery:'+id,label:tr(label),nodes,apply:value=>nodes.forEach(node=>window.moveSceneElement(node,value)),
    }));
    const actorLayers = [...actors.values()].map(actor=>({
      id:actor.role.characterId, label:displayName(actor.role), nodes:[actor.node], thumbnail:actor.body.getAttribute('src'), apply:value=>{
        actor.position=value.position;
        actor.scale=value.scale;
        positionActor(actor);
        actor.node.style.scale=String(value.scale);
        updateResetPosition();
      },
    }));
    function updateResetPosition(){
      resetPosition.hidden=![...actors.values()].some(actor=>actor.position?.some(value=>value!==0)||actor.scale!==1&&actor.scale!==undefined);
    }
    const stageOrder = [
      ...actorLayers.filter(layer=>actors.get(layer.id).role.seat.near).reverse(),
      ...sceneryLayers.filter(layer=>layer.id!=='scenery:background').reverse(),
      ...actorLayers.filter(layer=>!actors.get(layer.id).role.seat.near).reverse(),
      ...sceneryLayers.filter(layer=>layer.id==='scenery:background'),
    ];
    layoutEditor=window.installSceneLayers(stageOrder,layout,value=>command('layout',{layout:value}));
    for (const actor of actors.values()) {
      const id=actor.role.characterId;
      const apply=actorLayers.find(layer=>layer.id===id).apply;
      actor.node.addEventListener('click',()=>window.selectSceneLayer(id));
      window.bindSceneDrag({figure:actor.node,coordinates:el('camera'),position:()=>actor.position,
        canStart:event=>!!event.target.closest('.layers,.actor.placeholder')&&!acting&&!display&&!layoutEditor.locked(id,'position'),
        bounds:()=>[.12-actor.center,.88-actor.center,.33-actor.floor,1-actor.floor],
        move:position=>apply({position:position||[0,0],scale:actor.scale}),
        save:position=>{layoutEditor.transform(id,{position,scale:actor.scale});focus();},
      });
    }
    resetPosition.onclick=()=>{for (const actor of actors.values()) layoutEditor.reset(actor.role.characterId);focus();};
  }
  function animateIdle(now) {
    if (now - lastIdleFrame >= 30) {
      for (const actor of actors.values()) drawIdleMotion(actor, now);
      lastIdleFrame = now;
    }
    idleFrame = requestAnimationFrame(animateIdle);
  }
  function syncIdleMotion() {
    cancelAnimationFrame(idleFrame);
    if (!document.hidden) idleFrame = requestAnimationFrame(animateIdle);
  }
  const backgroundAudio = [scenery.music, scenery.ambient].filter(Boolean).map(source => {
    const track = new Audio(source);
    track.loop = true;
    track.volume = .2;
    return track;
  });
  function syncBackgroundAudio() {
    for (const track of backgroundAudio) {
      if (muted || document.hidden) track.pause();
      else if (track.paused) void track.play().catch(() => {
        if (!muted && !document.hidden) el('audio-error').textContent = tr((($) => $['scene-voice-effect-playback-failed']));
      });
    }
  }
  const appearance = window.createStageActorStates?.({actors, setPose:(actor, stance) => {
    setPose(actor, stance);
    if (actor.pose.closeup && display?.line.speaker === actor.role.characterId) focus();
  }, layer, command, onlineScenario,
    report:text => { el('status').textContent = text; }});
  const rain = onlineScenario && window.createStageRain?.({actors,command,appearance,drawExpression,text:tr,displayName:actor=>displayName(actor.role)});
  let stageVolume = Number(el('voice-volume').value) / 100, previewTimer, previewVoice;
  const activeVoices = new Set();
  let slotSequence = 0;

  function showSharedSlots() {
    if (!alternateSharedSlots) return;
    const occupied = new Set();
    const order = [...actors.values()].sort((first, second) => (second.slotTurn ?? 0) - (first.slotTurn ?? 0));
    for (const actor of order) {
      const seat = actor.role.seat;
      const placement = seat.posePlacements?.[actor.stance];
      const slot = placement?.original?.slot ?? seat.original?.slot;
      actor.node.style.visibility = occupied.has(slot) ? 'hidden' : '';
      if (slot != null) occupied.add(slot);
    }
  }

  function focus() {
    showSharedSlots();
    const box = el('view');
    const cue = display?.line.cue;
    const actor = !wide && display && cue?.camera !== 'wide' ? actors.get(display.line.speaker) : null;
    let zoom = 1;
    if (actor && display.line.speech) zoom = display.line.toPlayer ? 2.6 : actor.role.seat.near ? 1.12 : 1.21;
    if (actor && display.eating && !display.line.toPlayer) zoom = 1.6;
    if (actor && cue?.camera === 'speaker') zoom = 2.6;
    let center = actor?.node.offsetLeft || 0;
    let face = actor ? actor.node.offsetTop + actor.node.offsetHeight * .26 : 0;
    if (actor && zoom === 2.6 && actor.stance === actor.role.seat.stance && actor.role.seat.eyes) {
      const [eyeX, eyeY] = actor.role.seat.eyes;
      center += (eyeX / actor.pose.width - .5) * actor.node.offsetWidth;
      face = actor.node.offsetTop + eyeY / actor.pose.height * actor.node.offsetHeight;
    }
    const closeup = actor?.pose.closeup && zoom === 2.6 && box.clientHeight && box.clientWidth;
    const framing = closeup ? upperBodyCamera(actor,box.clientWidth,box.clientHeight) : {
      x:Math.max(box.clientWidth * (1 - zoom), Math.min(0, box.clientWidth * .5 - center * zoom)),
      y:Math.max(box.clientHeight * (1 - zoom), Math.min(0, box.clientHeight * .32 - face * zoom)),
      zoom,
    };
    el('camera').style.transform = `translate(${framing.x}px, ${framing.y}px) scale(${framing.zoom})`;
    el('camera').dataset.zoom = framing.zoom;
    el('camera').dataset.framing = closeup ? 'upper-body' : 'default';
  }

  function silence() {
    activeSound?.();
    activeSound = null;
    for (const voice of activeVoices) voice.pause();
    activeVoices.clear();
    previewVoice = null;
  }

  function voicePlaying(voice) {
    return voice && !voice.paused && !voice.ended && !voice.error;
  }

  function hasVoicePlaying() {
    for (const voice of activeVoices) if (voicePlaying(voice)) return true;
    return false;
  }

  function pulse(actor) {
    if (!completeVoice) silence();
    if (muted || document.hidden || !(adjustableVoice ? stageVolume : actor.volume)) return;
    const rate = (90 + Math.floor(Math.random() * 21)) / 100;
    if (adjustableVoice) {
      const voice = completeVoice ? actor.voices.find(sample => !sample.error && !voicePlaying(sample)) : actor.voice;
      if (!voice) return;
      voice.volume = stageVolume;
      voice.currentTime = 0;
      voice.playbackRate = rate;
      if (completeVoice) activeVoices.add(voice);
      else activeSound = () => voice.pause();
      void voice.play().catch(error => {
        if (error.name !== 'AbortError') el('audio-error').textContent = tr((($) => $['scene-voice-effect-playback-failed']), {name:displayName(actor.role)});
      });
      return voice;
    }
    if (actor.voice && !actor.voice.error) {
      const voice = actor.voice;
      voice.currentTime = 0;
      voice.playbackRate = rate;
      void voice.play().catch(() => {});
      activeSound = () => voice.pause();
      return;
    }
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
    const oscillator = audio.createOscillator(), volume = audio.createGain(), now = audio.currentTime;
    oscillator.type = 'triangle';
    oscillator.frequency.value = actor.pitch * rate;
    volume.gain.setValueAtTime(.0001, now);
    volume.gain.exponentialRampToValueAtTime(Math.max(.0001, .24 * actor.volume), now + .014);
    volume.gain.exponentialRampToValueAtTime(.0001, now + .07);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + .08);
    activeSound = () => volume.disconnect();
  }

  function mouth(actor, index = 0, eating = false) {
    if (!actor.front) return;
    const frames = eating ? actor.pose.eat : actor.pose.mouths;
    layer(actor.mouth, frames[index] || frames[0] || actor.pose.mouths[0]);
  }

  function followVoice(actor) {
    const clip = display?.clip;
    if (clip) {
      mouth(actor, voicePlaying(clip) ? window.DesketExpression.mouthFrame(clip.currentTime * 1000) : 0);
      return;
    }
    let latest = Infinity;
    for (const voice of actor.voices) {
      if (voice !== previewVoice && voicePlaying(voice)) latest = Math.min(latest, voice.currentTime);
    }
    mouth(actor, Number.isFinite(latest) ? window.DesketExpression.mouthFrame(latest * 1000) : 0);
  }

  function setExpression(actor, emotion) {
    if (!actor) return;
    actor.emotion = emotion;
    drawExpression(actor);
  }

  function showExpressions(line, offset) {
    if (!line.faces) return false;
    const current = line.faces.segments.find(segment => offset < segment.end);
    setExpression(actors.get(line.speaker), (current || line.faces.segments.at(-1))?.emotion || 'neutral');
    for (const reaction of line.faces.listeners) {
      if (offset >= reaction.start) setExpression(actors.get(reaction.actor), reaction.emotion);
    }
    return true;
  }

  function stopDisplay(keepVoice = false) {
    cancelAnimationFrame(frame);
    clearInterval(previewTimer);
    if (!keepVoice) silence();
    if (display) {
      const actor = actors.get(display.line.speaker);
      actor.chewing = false;
      mouth(actor);
      if (!appearance) actor.emotion = 'neutral';
      drawExpression(actor);
      actor.node.classList.remove('motion');
      if (display.line.faces) for (const member of actors.values()) setExpression(member, 'neutral');
    }
    appearance?.cancel();
    food.hidden = true;
    display = null;
  }

  function showSubtitle(text: string, reset = false) {
    const subtitle = el('subtitle');
    if (!reset && subtitle.textContent === text) return;
    subtitle.textContent = text;
    const viewport = el('subtitle-viewport');
    viewport.scrollTop = reset ? 0 : viewport.scrollHeight;
  }

  function receipts() {
    if (!display || display.acknowledged) return;
    el('next').disabled = true;
    if (completeVoice && hasVoicePlaying()) {
      display.finishRequested = true;
      showSubtitle(display.line.text);
      return;
    }
    display.acknowledged = true;
    const current = display;
    void Promise.resolve(appearance?.finish(current.line)).then(() => {
      if (display === current) void send('ack', {id:current.line.id});
    });
  }

  function renderAddress(line){
    el('address').textContent=tr(line.toPlayer?(($) => $['scene-to-you']):line.speech?(($) => $['scene-companion-chat']):(($) => $['scene-action']));
    if(line.faces)el('address').textContent+=' · '+tr(({demo:(($) => $['scene-full-turn-expression-demo']),model:(($) => $['scene-model-expression'])})[line.faces.source]||(($) => $['scene-local-expression']));
  }
  function play(line) {
    stopDisplay(completeVoice && !display);
    const actor = actors.get(line.speaker);
    const cue = line.cue;
    if (line.stageMark) layoutEditor?.go(line.speaker,line.stageMark,false);
    if (cue?.stance) setPose(actor, cue.stance);
    if (alternateSharedSlots) actor.slotTurn = ++slotSequence;
    const spoken = line.speech || '';
    const prefix = spoken ? line.text.slice(0, -spoken.length) : line.text;
    const hasFood = cue ? cue.motion === 'eat' : /吃了|嚼了/u.test(prefix);
    food.hidden = !hasFood || !scenery.food;
    const eating = hasFood && actor.pose.eat.some(Boolean);
    let duration = 0;
    const speechParts = completeVoice ? /[^，、；：。！？…—,.!?;:\n]+|[，、；：。！？…—,.!?;:\n]+/gu
      : /[^，、；：。！？…,.!?;:\n]+|[，、；：。！？…,.!?;:\n]+/gu;
    const parts = spoken.match(speechParts)?.map(part => {
      const chars = glyphs(part), pause = !/[\p{L}\p{N}]/u.test(part), begin = duration;
      if (!pause) duration += chars.length * 40;
      else if (completeVoice) duration += /[…—\n]|\.{2,}/u.test(part) ? 550 : 250;
      else duration += /[。！？…\n.!?]/u.test(part) ? 240 : 160;
      return {chars, pause, begin, end:duration};
    }) || [];
    display = {line, eating, acknowledged:false};
    if (cue?.voice) {
      display.clip = new Audio(cue.voice);
      display.clip.preload = 'auto';
    }
    if (cue?.emotion) setExpression(actor, cue.emotion);
    appearance?.begin(line);
    actor.volume = line.volume ?? 1;
    if (actor.voice && !adjustableVoice) actor.voice.volume = actor.volume * .3;
    if (foregroundActor) faceActor(foregroundActor, actor === foregroundActor && (line.toPlayer || cue?.camera === 'speaker'));
    el('speaker').textContent = displayName(actor.role) || line.name;
    dialogue.hidden = false;
    renderAddress(line);
    showSubtitle(prefix, true);
    el('next').disabled = false;
    if (cue ? cue.motion === 'nod' : prefix || line.motion === 'nod' || line.motion === 'bounce') actor.node.classList.add('motion');
    focus();
    const begin = performance.now(), lead = eating ? 720 : 0;
    const hold = Math.min(3900, 1100 + glyphs(line.text).length * 40);
    const pace = Math.max(1, duration / 9000);
    let previousPulse = -Infinity, partIndex = 0, shown = '';
    function tick(now) {
      if (!display || display.line.id !== line.id || display.acknowledged) return;
      if (display.finishRequested) {
        actor.chewing = false;
        if (!hasVoicePlaying()) { receipts(); return; }
        followVoice(actor);
      } else if (now - begin < lead) {
        actor.chewing = true;
        mouth(actor, window.DesketExpression.mouthFrame(now - begin), true);
      } else {
        actor.chewing = false;
        const elapsed = (now - begin - lead) * pace;
        const clip = display.clip;
        if (clip && !display.clipStarted) {
          display.clipStarted = true;
          if (!muted && !document.hidden && stageVolume) {
            clip.volume = stageVolume;
            activeVoices.add(clip);
            void clip.play().catch(error => {
              if (error.name !== 'AbortError') el('audio-error').textContent = tr(($) => $['scene-voice-effect-playback-failed'], {name:displayName(actor.role)});
            });
          }
        }
        while (parts[partIndex]?.end <= elapsed) {
          shown += parts[partIndex++].chars.join('');
          if (!completeVoice) previousPulse = -Infinity;
        }
        const part = parts[partIndex];
        const text = !part ? line.text : prefix + shown + part.chars.slice(0, part.pause ? undefined : 1 + Math.floor((elapsed - part.begin) / 40)).join('');
        showSubtitle(text);
        if (!showExpressions(line, spoken ? Math.max(0, text.length - prefix.length - 1) : 0) && actor.front) {
          drawExpression(actor);
        }
        appearance?.advance(line, spoken ? Math.max(0, text.length - prefix.length - 1) : 0);
        if (clip && voicePlaying(clip)) followVoice(actor);
        else if (part && !part.pause) {
          if (!clip && (!completeVoice || !voicePlaying(previewVoice)) && now - previousPulse >= 100) {
            pulse(actor);
            previousPulse = now;
          }
          mouth(actor, window.DesketExpression.mouthFrame(elapsed + 115));
        } else if (completeVoice) followVoice(actor);
        else {
          silence();
          mouth(actor);
        }
        if (now - begin >= lead + duration / pace + hold) {
          receipts();
          if (display.acknowledged) return;
        }
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  async function send(name, input) {
    try { return await command(name, input); }
    catch (error) { el('status').textContent = message(error); return false; }
  }

  function controls() {
    const waiting = state?.phase === 'waiting';
    const scripted = !!state?.scripted;
    el('talk').hidden = scripted;
    el('group-composer').hidden = scripted;
    if (scripted) el('nudge').textContent = state.scriptComplete
      ? tr(($) => $['scene-finish-and-return-to-stories'])
      : tr(($) => $['scene-continue']);
    rain?.(state?.rain,waiting && !acting);
    travel?.setWaiting(waiting && !acting);
    el('nudge').disabled = el('send').disabled = acting || !waiting;
    el('pause').disabled = acting || waiting || !state;
    el('pause').hidden = scripted || waiting || !state;
    el('voice-preview').disabled = !waiting || muted || !stageVolume;
    el('retry').hidden = !state?.failure;
    el('retry').disabled = acting || !waiting;
  }

  function renderStatus(next) {
    el('status').textContent = !next ? tr((($) => $['scene-this-scene-has-ended'])) : next.failure || tr(({waiting:(($) => $['scene-waiting-for-a-turn']), generating:(($) => $['scene-preparing-this-turn']), presenting:(($) => $['scene-scene-in-progress'])}[next.phase] || ''));
  }

  function render(next) {
    const previousLines = state?.lines;
    state = next;
    controls();
    renderStatus(next);
    if (next?.live && next.live.id !== display?.line.id) play(next.live);
    if (!next?.live && display) {
      showSubtitle(display.line.text);
      stopDisplay();
      if (foregroundActor) faceActor(foregroundActor, false);
      el('next').disabled = true;
      focus();
    }
    if (next && next.lines !== previousLines) window.scenarioStageView.history(next.lines);
  }

  window.scenarioStageView.history(initial?.lines ?? []);
  const stanceActions = [];
  const refreshStances = () => window.scenarioStageView.stances(stanceActions.map(({actor, change}) => ({
    id: actor.role.characterId,
    label: tr((($) => $['scene-message']),{name:displayName(actor.role),pose:tr(actor.stance.startsWith('back-')?(actor.stance.endsWith('sitting')?(($) => $['scene-sitting-back-view']):(($) => $['scene-standing-back-view'])):(actor.stance.endsWith('sitting')?(($) => $['scene-sitting']):(($) => $['scene-standing'])))}),
    disabled: actor.role.seat.lockedStance || Object.keys(actor.role.poses).length < 2,
    change,
  })));
  window.desketI18n?.on('languageChanged', () => { controls(); renderStatus(state); refreshStances(); if(display){const actor=actors.get(display.line.speaker);if(actor)el('speaker').textContent=displayName(actor.role)||display.line.name;renderAddress(display.line);} });
  for (const [id, actor] of actors) {
    actor.pitch = 124 + (Array.from(id).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 13) * 9;
    if (adjustableVoice) {
      actor.voices = Array.from({length:completeVoice ? 4 : 1}, () => {
        const voice = createStageVoice(actor.role.voice, actor.pitch, () => {
          el('audio-error').textContent = tr((($) => $['scene-voice-effect-could-not-play']), {name:displayName(actor.role)});
        }, !actor.role.exactVoice);
        if (completeVoice) voice.preservesPitch = false;
        return voice;
      });
      actor.voice = actor.voices[0];
    } else if (actor.role.voice) { actor.voice = new Audio(actor.role.voice); actor.voice.volume = .3; }
    if (manualActors || initial?.scripted) continue;
    stanceActions.push({actor, change() {
      setPose(actor, actor.stance === 'sitting' ? 'standing' : 'sitting');
      if (actor === foregroundActor) faceActor(actor, display?.line.speaker === id && display.line.toPlayer);
      if (actor.emotion) setExpression(actor, actor.emotion);
      refreshStances(); focus();
    }});
  }
  refreshStances();
  if (manualActors) window.createStageManualActors({actors, appearance, drawExpression, focus});

  async function operate(name, input) {
    if (acting) return false;
    acting = true;
    controls();
    try { return await send(name, input) !== false; }
    finally { acting = false; controls(); }
  }

  el('talk').onsubmit = async event => {
    event.preventDefault();
    const text = el('words').value, action = el('action').value;
    if (!text.trim() && !action.trim()) { el('status').textContent = tr((($) => $['scene-enter-dialogue-or-an-action'])); return; }
    if (await operate('turn', {text, action, target:el('target').value, follow:el('follow').checked})) el('words').value = el('action').value = '';
  };
  el('next').onclick = receipts;
  el('nudge').onclick = () => void operate(state?.scriptComplete ? 'finish-script' : 'nudge');
  el('pause').onclick = () => void operate('pause');
  el('retry').onclick = () => void operate('retry');
  el('exit').onclick = () => void send('exit');
  el('wide').onclick = () => { wide = !wide; el('wide').ariaPressed = String(wide); focus(); };
  el('sound').onclick = () => {
    muted = !muted;
    el('sound').ariaPressed = String(!muted);
    if (muted) { clearInterval(previewTimer); silence(); }
    syncBackgroundAudio();
    controls();
  };
  if (adjustableVoice) {
    el('voice-controls').hidden = false;
    el('voice-volume').oninput = () => {
      stageVolume = Number(el('voice-volume').value) / 100;
      el('voice-level').value = `${el('voice-volume').value}%`;
      if (!stageVolume) { clearInterval(previewTimer); silence(); }
      for (const actor of actors.values()) {
        for (const voice of actor.voices) voice.volume = stageVolume;
      }
      if (display?.clip) display.clip.volume = stageVolume;
      controls();
    };
    el('voice-preview').onclick = () => {
      const actor = actors.get(el('target').value) || [...actors.values()].find(actor => !actor.role.voice) || actors.values().next().value;
      el('audio-error').textContent = '';
      clearInterval(previewTimer);
      if (completeVoice) {
        if (!hasVoicePlaying()) previewVoice = pulse(actor);
        return;
      }
      pulse(actor);
      let remaining = 3;
      previewTimer = setInterval(() => {
        pulse(actor);
        if (!--remaining) clearInterval(previewTimer);
      }, 150);
    };
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearInterval(previewTimer); silence(); }
    syncIdleMotion();
    syncBackgroundAudio();
  });
  window.addEventListener('pagehide', () => {
    cancelAnimationFrame(idleFrame);
    backgroundAudio.forEach(track => track.pause());
  });
  new ResizeObserver(focus).observe(el('view'));
  window.scene.onState(render);
  if (foregroundActor) faceActor(foregroundActor, false);
  render(initial);
  showSharedSlots();
  const visibleArt = [el('room'), el('tables'), ...tea, food, ...[...actors.values()].map(actor => actor.body)].filter(asset => asset.hasAttribute('src'));
  await Promise.all([...visibleArt.map(asset => asset.decode()), window.setSceneDialogueArt(dialogue, scenery.dialogue)]);
  window.setSceneLoading(false);
  await command('ready');
  syncIdleMotion();
  syncBackgroundAudio();
}

void stage().catch(error => {
  window.setSceneLoading(false);
  el('status').textContent = message(error);
  el('exit').onclick = () => void command('exit');
  for (const id of ['next', 'nudge', 'pause', 'send']) el(id).disabled = true;
  void command('failed').catch(() => {});
});
