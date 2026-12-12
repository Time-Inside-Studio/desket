// @ts-nocheck — This adapter uses the existing character runtime contracts.
const { performance } = require('node:perf_hooks');
const fs = require('node:fs/promises');
const Expression = require('./expression.js');
const Playback = require('./appearance-playback.js');
const Anchors = require('./anchors.js');
const DesktopInteraction = require('./desktop-interaction.js');

function createNativePetFrames({ pack, appearance, composition, workshopFile, preloadImages, invoke, receipt }) {
  const player = new Expression.Player({ policy: pack.read('appearanceRules').expressionPolicy });
  const authored = pack.authoredActions();
  const packFiles = new Map();
  function packFile(file) {
    if (!packFiles.has(file)) packFiles.set(file, pack.file(file));
    return packFiles.get(file);
  }
  let state;
  let motion = {};
  let active = true;
  let playing;
  let started = 0;
  let lastFrame;
  let timer;
  let warned;
  let speech;
  let speechAt = 0;
  let preview;
  let sendFrame;
  let pressed;
  let frameReceipt;
  let silent;
  let desktopEvent;
  let droppedAt = -Infinity;
  let edgeFrom = { x: 0, y: 0 };
  let edgeTarget = edgeFrom;
  let edgeAt = 0;

  function edgeSample(now) {
    const progress = 1 - (1 - Math.min(1, Math.max(0, (now - edgeAt) / 180))) ** 3;
    return {
      x: edgeFrom.x + (edgeTarget.x - edgeFrom.x) * progress,
      y: edgeFrom.y + (edgeTarget.y - edgeFrom.y) * progress,
    };
  }
  async function pointer(phase, point) {
    if (phase === 'peek' || phase === 'unpeek') {
      receipt('drag:native-peek', phase === 'peek' ? { restore: point.Restore || null, visible: point.Visible || null, side: point.Side || '' } : null);
      return;
    }
    if (phase === 'press') {
      if (!active || !state || state.interactionLocked || state.settings.focusMode || state.settings.clickThrough) return;
      pressed = true;
      receipt('drag:start', { pose: point.Pose, client: { x: point.X, y: point.Y }, native: point.Local === true });
      return;
    }
    if (!pressed) return;
    if (phase === 'move') {
      receipt('drag:native-move');
      return;
    }
    if (phase === 'pose') {
      receipt('drag:native-pose', point.Pose);
      return;
    }
    if (phase === 'drag' || phase === 'handoff') {
      receipt(phase === 'drag' ? 'drag:native-active' : 'drag:native-handoff');
      return;
    }
    pressed = false;
    await invoke('drag:end', { cancel: point.Canceled, distance: point.Distance,
      ...(point.Event ? { edgeEvent: point.Event, pose: point.Pose } : {}) });
  }
  const playerAPI = new Playback.Client({
    surface: 'desktop',
    getState: () => state,
    isActive: () => active && !!state && !motion.dragging,
    load: async event => {
      const files = new Set();
      // Native manual swaps blend directly into the validated target frame.
      const target = event.manual ? { ...event, transition: null } : event;
      const ready = await Playback.prepare(target, state, appearance, async file => {
        const match = /^desket-asset:\/\/workshop\/(user-[a-f0-9]{32})\.png$/.exec(file);
        const filename = match ? workshopFile(match[1]) : packFile(file);
        if (preloadImages) files.add(filename);
        else await fs.access(filename);
        return filename;
      }, composition);
      try {
        if (files.size) await preloadImages([...files]);
        return ready;
      } catch (error) {
        playerAPI.release(ready);
        throw error;
      }
    },
    commit: data => invoke('appearance:commit', data),
    status: data => invoke('appearance:status', data),
    discard: data => invoke('appearance:discard', data),
    preview: step => {
      // Keep the current character visible through the transition's cover stage.
      if (step?.cover) return;
      preview = step;
      if (sendFrame) draw(sendFrame);
    },
  });

  function draw(send) {
    if (!state || !active) return;
    try {
      const now = performance.now();
      const time = Date.now();
      const { appearanceEdits: edits, sleeping, worldSilent } = state;
      const settings = preview?.rig?.bundle?.settings || state.settings;
      const pose = preview?.rig?.bundle?.pose || (sleeping ? (appearance.composition.poses.sitting ? 'sitting' : composition.defaults.pose) : motion.pose || state.renderPose || settings.pose);
      const selected = composition.poseSettings(edits, settings, pose);
      const bundle = composition.resolve(appearance, selected, pose);
      const allowed = id => settings.adultMode || (!edits?.assetPrivacy?.[id] && !appearance.composition.assets[id]?.restricted);
      const file = id => {
        const asset = appearance.composition.assets[id];
        if (!allowed(id)) return null;
        if (asset) return packFile(asset.file);
        return /^user-[a-f0-9]{32}$/.test(id) ? workshopFile(id) : null;
      };
      let face = player.sample(now, sleeping, state.careEnabled === false ? 100 : state.energy);
      const reaction = Expression.profiles[worldSilent?.emotion];
      if (reaction) face = { ...face, emotion: worldSilent.emotion, eyes: 'eyes-' + reaction.eyes, mouth: 'mouth-' + reaction.mouth, blush: !!reaction.blush, blushVariant: reaction.blushVariant, dialogueActive: true };
      face = Expression.selected(face, bundle.settings);
      const edit = composition.resolveEdit(edits, selected, bundle.settings.outfit, bundle.pose);
      const effects = { ...state.visualEffects, faceUntil: Math.max(state.visualEffects?.faceUntil || 0, face.faceUntil || 0) };
      const tag = motion.dragging && !motion.edgePose ? 'drag' : sleeping ? 'sleep' : motion.walking ? 'walk' : composition.seated(bundle.pose) ? 'sit' : 'idle';
      const custom = settings.mode === 'custom' && state.customPack;
      const customTag = custom && (custom.states[tag] ? tag : 'idle');
      const customFiles = custom && custom.states[customTag];
      const emotion = tag === 'sleep' && face.emotion === 'sleep' ? 'neutral' : face.emotion;
      let action;
      if (settings.mode === 'original' && !edit && !worldSilent && !face.dialogueActive && !settings.expressionEyes && !settings.expressionMouth && !settings.expressionBlush &&
        (!settings.headwear || settings.headwear === 'none') && (!settings.waist || settings.waist === 'none') &&
        (effects.activityUntil || 0) <= time && effects.faceUntil <= time) {
        const matching = authored.filter(row => row.pose === bundle.pose && row.outfit === bundle.settings.outfit && row.expression === emotion);
        action = matching.find(row => row.action === tag);
        if (!action && tag !== 'sleep') action = matching.find(row => row.action === 'idle');
      }
      const source = customFiles || action;
      if (source !== playing) {
        playing = source;
        started = now;
      }
      const frame = {
        width: bundle.info.width, height: bundle.info.height,
        pose: bundle.pose, outfit: bundle.settings.outfit, poseRevision: motion.poseRevision || 0,
        mirror: motion.direction < 0, hidden: !!motion.peek?.hidden,
        peek: motion.peek || null, hideToken: motion.peek?.hideToken || '',
        layers: [],
      };
      frame.substate = bundle.settings.outfitSubstates?.[frame.outfit]?.[bundle.pose] || 'original';
      frame.wardrobe = JSON.stringify([settings.mode, frame.outfit, bundle.settings.headwear, bundle.settings.waist, !!bundle.settings.shoes]);
      frame.transitionKey = JSON.stringify([
        settings.mode, frame.pose, frame.outfit, frame.substate,
        bundle.settings.headwear, bundle.settings.waist, !!bundle.settings.shoes,
        !!sleeping, bundle.settings.expression, bundle.settings.expressionEyes,
        bundle.settings.expressionMouth, !!bundle.settings.expressionBlush,
      ]);
      frame.assetRevision = edits?.revision || 0;
      frame.allowRestricted = !!settings.adultMode;
      frame.contentTop = custom ? 0 : bundle.info.contentTop || 0;
      frame.anchors = Anchors.resolve(appearance, frame);
      if (!frame.peek && !frame.hidden) {
        const transform = DesktopInteraction.sample(desktopEvent, time);
        const squash = edgeSample(now);
        const bob = motion.edgePose ? 0 : motion.dragging ? -4 :
          motion.walking ? Math.sin(now / 160) * 1.3 * Math.min(1, (motion.speed || 0) / 28) :
          now - droppedAt < 320 ? Math.sin((now - droppedAt) / 320 * Math.PI) * 2 :
          motion.worldAction === 'bounce' ? -5 * Math.abs(Math.sin(time / 180)) :
          speech?.animation === 'bounce' && time - speechAt < 6000 ? -5 * Math.abs(Math.sin(now / 150)) : 0;
        frame.motion = {
          x: transform.x, y: transform.y + bob, scale: transform.scale,
          breath: Math.round(Expression.breathingScale(now, sleeping) * 2000) / 2000,
          squashX: squash.x, squashY: squash.y,
          right: edgeTarget.horizontal === 'right', bottom: edgeTarget.vertical === 'bottom',
        };
      }
      if (customFiles?.length && (settings.adultMode || !custom.restricted)) {
        const index = Math.floor((now - started) * (custom.stateFps?.[customTag] || custom.fps || 8) / 1000) % customFiles.length;
        const match = /^desket-asset:\/\/pack\/([a-f0-9]+)\/(frame-\d+\.png)$/.exec(customFiles[index]);
        if (match?.[1] === custom.id && (settings.adultMode || !custom.restricted)) frame.sprite = workshopFile(null, match[1], match[2]);
      } else if (action?.files.length) {
        const index = Math.floor((now - started) * action.fps / 1000);
        frame.sprite = packFile(action.files[action.loop ? index % action.files.length : Math.min(index, action.files.length - 1)]);
      }
      if (!frame.sprite) {
        if (edit) {
          frame.width = edit.width;
          frame.height = edit.height;
          const step = Math.floor(time / 1000 * edit.states[0].fps);
          for (const layer of composition.editLayers(edit, bundle, face)) {
            if (!layer.visible || !layer.frames.length) continue;
            const path = file(layer.frames[step % layer.frames.length]);
            if (path) frame.layers.push({ path, centered: true, x: edit.width / 2 + layer.x, y: edit.height / 2 + layer.y, scale: layer.scale, rotation: layer.rotation, opacity: layer.opacity });
          }
        }
        const items = sleeping || state.bathSession || settings.mode === 'custom' ? [] : composition.effectLayers(appearance, { ...bundle, edit }, effects, time);
        if (!edit) for (const id of [...bundle.ids, ...composition.faceIds(bundle, face)]) items.push({ id, opacity: 1 });
        items.sort((a, b) => appearance.composition.assets[a.id].order - appearance.composition.assets[b.id].order);
        for (const { id, opacity } of items) {
          const path = file(id);
          if (!path) continue;
          const { x, y, width, height } = appearance.composition.assets[id];
          frame.layers.push({ path, x: x * frame.width / bundle.info.width, y: y * frame.height / bundle.info.height, width: width * frame.width / bundle.info.width, height: height * frame.height / bundle.info.height, opacity });
        }
      }
      if (!frame.hidden && !frame.sprite && !frame.layers.length) return;
      const key = JSON.stringify(frame);
      if (key !== lastFrame) {
        send(frame);
        lastFrame = key;
      }
      if (!frame.hidden && !motion.dragging && !pressed) {
        if (face.dialogueActive && player.lineId) {
          const data = { id: player.lineId, version: player.external?.version || 1, emotion: face.emotion };
          const token = JSON.stringify(data);
          if (token !== frameReceipt) {
            frameReceipt = token;
            receipt('desktop:frame', data);
          }
        }
        if (reaction && !edit && !preview && worldSilent?.token) {
          if (silent?.token !== worldSilent.token) silent = { token: worldSilent.token, elapsed: 0 };
          if (silent.last !== undefined) silent.elapsed += Math.min(100, now - silent.last);
          silent.last = now;
          if (!silent.sent && silent.elapsed >= worldSilent.holdMs) {
            silent.sent = true;
            receipt('pet:silent-reaction-receipt', worldSilent.token);
          }
        } else silent = undefined;
      } else if (silent) silent.last = undefined;
      warned = undefined;
    } catch (error) {
      if (warned !== error.message) console.error('Desket native pet frame:', error.message);
      warned = error.message;
    }
  }

  return {
    pointer,
    update(channel, value, send) {
      sendFrame = send;
      const now = performance.now();
      switch (channel) {
        case 'state:update':
          if (state && (state.lastSpeech && !value.lastSpeech || ['expression', 'expressionEyes', 'expressionMouth', 'expressionBlush'].some(key => state.settings[key] !== value.settings[key]))) player.stop();
          state = { ...value, appearanceEdits: value.appearanceEdits ?? state?.appearanceEdits };
          const applied = playerAPI.take(state);
          applied?.rig?.dispose();
          playerAPI.update(state);
          break;
        case 'pet:motion': {
          if (motion.dragging && !value.dragging) droppedAt = now;
          const next = { x: value.edge?.x || 0, y: value.edge?.y || 0, horizontal: value.edge?.horizontal, vertical: value.edge?.vertical };
          if (next.x !== edgeTarget.x || next.y !== edgeTarget.y) {
            edgeFrom = edgeSample(now);
            edgeAt = now;
          }
          edgeTarget = {
            ...next,
            horizontal: next.horizontal || edgeTarget.horizontal,
            vertical: next.vertical || edgeTarget.vertical,
          };
          motion = value;
          break;
        }
        case 'desktop:interaction': desktopEvent = value; break;
        case 'pet:speech':
          speech = value;
          speechAt = Date.now();
          frameReceipt = undefined;
          player.prepare(value);
          if (state) playerAPI.receive(value);
          break;
        case 'speech:page': player.page(value, now); break;
        case 'pet:presentation': player.patch(value.id, value.segments, value.revision + 1, now); break;
        case 'pet:activity': active = value.active; if (!active) playerAPI.cancel('hidden'); break;
        case 'pet:hover':
          if (state) receipt('toolbar:show', !state.settings.focusMode && !state.settings.clickThrough && !state.interactionLocked && (value || state.settings.toolbarAutoHide === false));
          return;
        case 'appearance:cancel': playerAPI.cancel('task-ended'); return;
        case 'appearance:task':
          void runTask(value).catch(error => console.error('Desket appearance task:', error.message));
          return;
        case 'appearance:flush':
          void (async () => {
            try {
              await playerAPI.busy;
              if (speech) await playerAPI.advance(speech, Number.MAX_SAFE_INTEGER);
            } finally {
              receipt('appearance:flushed', value);
            }
          })().catch(error => console.error('Desket appearance flush:', error.message));
          return;
        default: return;
      }
      if (channel === 'state:update' || channel === 'pet:activity') draw(send);
      if (active && state && !timer) {
        timer = setInterval(() => draw(send), 32);
        timer.unref();
      } else if (!active && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    dispose() {
      active = false;
      pressed = undefined;
      clearInterval(timer);
      playerAPI.cancel('closed');
      for (const task of playerAPI.tasks.values()) task.then(ready => playerAPI.release(ready), () => {});
      playerAPI.tasks.clear();
    },
  };

  async function runTask(task) {
    let ok = false;
    try {
      if (state && task.mode === 'preload') ok = await playerAPI.preload(task.events);
      if (state && task.mode === 'advance') {
        await playerAPI.advance(task.line, task.offset);
        ok = Playback.events(task.line).filter(event => event.offset <= task.offset).every(event => playerAPI.done.has(event.id));
      }
    } finally {
      receipt('appearance:task-result', { token: task.token, ok });
    }
  }
}

module.exports = { createNativePetFrames };
