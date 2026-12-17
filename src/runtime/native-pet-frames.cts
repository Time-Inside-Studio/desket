// @ts-nocheck — This adapter uses the existing character runtime contracts.
const { performance } = require('node:perf_hooks');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const Expression = require('./expression.js');
const Playback = require('./appearance-playback.js');
const Anchors = require('./anchors.js');

function createNativePetFrames({ pack, appearance, composition, preloadImages, invoke, receipt }) {
  const player = new Expression.Player({ policy: pack.read('appearanceRules').expressionPolicy });
  const packFiles = new Map();
  function packFile(file) {
    if (!packFiles.has(file)) packFiles.set(file, pack.file(file));
    return packFiles.get(file);
  }
  let state;
  let motion = {};
  let localPeekPose;
  let active = true;
  let lastFrame;
  let warned;
  let speech;
  let speechAt = 0;
  let preview;
  let sendFrame;
  let pressed;
  let desktopEvent;
  let emotionLine;
  const emotionCandidates = new Set();
  let expressionCacheKey;
  let expressionCache;
  let expressionRevision = 0;
  let sentExpressionRevision = -1;
  let lastDescription;
  let speechPhase = 'prepare';
  let stageWait;
  const preparations = new Map();
  const nativeReady = new Map();
  const activations = new Map();
  const presentationFailures = new Map();
  let pendingActivation;
  let lastStableDescription;
  let activePresentation;
  let inFlightActivation;
  let refreshAfterActivation = false;
  async function pointer(phase, point) {
    if (phase === 'peek' || phase === 'unpeek') {
      localPeekPose = phase === 'peek' ? localPeekPose || motion.pose || state?.renderPose || state?.settings.pose : undefined;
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
    if (phase !== 'release') return;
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
        const filename = packFile(file);
        if (preloadImages) files.add(filename);
        else await fs.access(filename);
        return filename;
      }, composition);
      try {
        if (files.size) await preloadImages([...files]);
        if (ready) {
          const frame = draw(null, ready);
          if (!frame) throw Error('原生造型未能准备');
          const transaction = { sessionId: event.sessionId, epoch: event.epoch, revision: event.revision, eventId: event.id, token: randomUUID() };
          await prepareNative(transaction, frame);
          ready.nativeTransaction = transaction;
        }
        return ready;
      } catch (error) {
        playerAPI.release(ready);
        throw error;
      }
    },
    commit: async data => {
      const run = playerAPI.run;
      const transaction = run?.ready?.nativeTransaction;
      const activation = transaction ? waitForActivation(transaction) : null;
      if (run && transaction) run.nativeActivationToken = transaction.token;
      const result = await invoke('appearance:commit', data);
      if (result?.ok && activation) await activation.promise;
      return result;
    },
    status: async data => {
      const result = await invoke('appearance:status', data);
      const activation = activations.get(playerAPI.run?.nativeActivationToken);
      if (result?.ok && activation) await activation.promise;
      return result;
    },
    discard: data => {
      releaseNative(playerAPI.run?.ready);
      const token = playerAPI.run?.nativeActivationToken;
      const payload = nativeReady.get(token);
      if (payload && sendFrame) sendFrame({ transaction: payload.transaction }, 'discard');
      nativeReady.delete(token);
      return invoke('appearance:discard', data);
    },
    onRunning: (running, event) => {
      if (running) return;
      let restore = false;
      for (const [token, activation] of activations) if (activation.transaction.eventId === event.id) {
        clearTimeout(activation.timer);
        if (!activation.settled) { activation.settled = true; activation.reject(Error('造型切换已结束')); }
        if (inFlightActivation?.transaction.token === token) {
          inFlightActivation = undefined;
          refreshAfterActivation = false;
          lastDescription = lastStableDescription;
          restore = true;
        }
        activations.delete(token);
      }
      if (restore && sendFrame) { lastFrame = undefined; draw(sendFrame); }
    },
    waitStage: (run, durationMs) => new Promise((resolve, reject) => {
      if (!sendFrame) return reject(Error('原生动画尚未就绪'));
      const token = randomUUID();
      stageWait = { run, token, durationMs, resolve, reject };
      sendFrame({ token, operation: 'start', durationMs }, 'action');
    }),
    cancelStage: run => finishStage(run, false),
    finishStage: run => finishStage(run, true),
    preview: step => {
      // Keep the current character visible through the transition's cover stage.
      if (step?.cover) return;
      preview = step;
      if (sendFrame) draw(sendFrame);
    },
  });
  const release = playerAPI.release.bind(playerAPI);
  playerAPI.release = ready => { releaseNative(ready); release(ready); };

  function draw(send, preparedPreview, staticCandidate = false) {
    const capturing = arguments.length > 1;
    const visiblePreview = capturing ? preparedPreview : preview;
    if (!state) return;
    if (!capturing && inFlightActivation) { refreshAfterActivation = true; return; }
    try {
      const time = Date.now();
      const { appearanceEdits: edits } = state;
      const sleeping = staticCandidate ? false : state.sleeping;
      const worldSilent = staticCandidate ? null : state.worldSilent;
      const previewSettings = visiblePreview?.rig?.bundle?.settings;
      const settings = previewSettings ? { ...previewSettings, adultMode: !!previewSettings.adultMode && !!state.settings.adultMode } : state.settings;
      const peekPose = !staticCandidate && (localPeekPose || (motion.peek && motion.pose));
      const pose = visiblePreview?.rig?.bundle?.pose || peekPose || (sleeping ? (appearance.composition.poses.sitting ? 'sitting' : composition.defaults.pose) : motion.pose || state.renderPose || settings.pose);
      const selected = composition.poseSettings(edits, settings, pose);
      const bundle = composition.resolve(appearance, selected, pose);
      const allowed = id => settings.adultMode || (!edits?.assetPrivacy?.[id] && !appearance.composition.assets[id]?.restricted);
      const file = id => {
        const asset = appearance.composition.assets[id];
        if (!allowed(id)) return null;
        return asset ? packFile(asset.file) : null;
      };
      const energy = state.careEnabled === false || !Number.isFinite(state.energy) ? 100 : state.energy;
      const external = staticCandidate ? null : player.external;
      const idleEmotion = sleeping ? 'sleep' : energy < 18 ? 'tired' : 'neutral';
      const idleProfile = Expression.profiles[idleEmotion];
      let face = { emotion: idleEmotion, eyes: 'eyes-' + idleProfile.eyes, mouth: 'mouth-' + idleProfile.mouth,
        blush: !!idleProfile.blush, blushVariant: idleProfile.blushVariant, dialogueActive: false, speaking: false, active: false };
      const reaction = Expression.profiles[worldSilent?.emotion];
      if (reaction) face = { ...face, emotion: worldSilent.emotion, eyes: 'eyes-' + reaction.eyes, mouth: 'mouth-' + reaction.mouth, blush: !!reaction.blush, blushVariant: reaction.blushVariant, dialogueActive: true, speaking: false };
      face = Expression.selected(face, bundle.settings);
      const edit = composition.resolveEdit(edits, selected, bundle.settings.outfit, bundle.pose);
      const effects = { ...state.visualEffects, faceUntil: Math.max(state.visualEffects?.faceUntil || 0, face.faceUntil || 0) };
      const effectItems = [];
      if (!staticCandidate && !sleeping && !state.bathSession) {
        const candidates = new Map();
        const addEffects = (kind, until, expressionFace = false) => {
          if (!(until > time) && !expressionFace) return;
          const probeUntil = expressionFace ? Math.max(until || 0, time + 2000) : until;
          const probe = kind === 'face' ? { faceUntil: probeUntil } : { activityUntil: probeUntil };
          for (const { id } of composition.effectLayers(appearance, { ...bundle, edit }, probe, time)) {
            const item = candidates.get(id) || { id, opacity: 1, dynamic: true, effect: {} };
            if (until > time) item.effect[kind + 'Until'] = until;
            if (expressionFace) item.effect.expressionFace = true;
            if (kind === 'face' && bundle.info.runtimeEffects?.[bundle.settings.outfit]) item.effect.suppressFaceUntil = effects.activityUntil || 0;
            candidates.set(id, item);
          }
        };
        addEffects('face', effects.faceUntil, !!external && !external.ended && !!player.presentation?.some(segment => segment.sweat === 'face'));
        addEffects('activity', effects.activityUntil);
        effectItems.push(...candidates.values());
      }
      const frame = {
        width: bundle.info.width, height: bundle.info.height,
        pose: bundle.pose, outfit: bundle.settings.outfit, poseRevision: motion.poseRevision || 0,
        mirror: motion.direction < 0, hidden: !staticCandidate && !!motion.peek?.hidden,
        peek: staticCandidate ? null : motion.peek || null, hideToken: staticCandidate ? '' : motion.peek?.hideToken || '',
        performanceMode: state.settings.performanceMode || 'balanced',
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
      frame.contentTop = bundle.info.contentTop || 0;
      frame.anchors = Anchors.resolve(appearance, frame);
      if (!staticCandidate && !frame.peek && !frame.hidden) {
        frame.nativeAnimation = {
          sleeping: !!sleeping, walking: !!motion.walking, dragging: !!motion.dragging,
          edgePose: !!motion.edgePose, speed: motion.speed || 0,
          edge: { x: motion.edge?.x || 0, y: motion.edge?.y || 0, horizontal: motion.edge?.horizontal || '', vertical: motion.edge?.vertical || '' },
          worldAction: motion.worldAction || '', speechAnimation: speech?.animation || '', speechStartedAt: speechAt || 0,
          interaction: desktopEvent ? { type: desktopEvent.type, start: desktopEvent.start } : null,
          mouth: { active: false, elapsed: 0,
            seq: player.external?.seq ?? 0, id: player.lineId || '', version: player.external?.version || 0 },
          faceActive: !!face.active || !!reaction, energy,
          performanceMode: state.settings.performanceMode || 'balanced',
          dialogueId: face.dialogueActive && !reaction ? player.lineId || '' : '',
          dialogueVersion: player.external?.version || 1,
          dialogueEmotion: face.emotion,
          silentToken: reaction ? worldSilent?.token || '' : '',
          silentHoldMs: reaction ? worldSilent?.holdMs || 0 : 0,
          silentVisible: !!reaction && !edit && !visiblePreview,
          ...(external ? { expression: {
            id: player.lineId || '', version: external.version, seq: external.seq, elapsed: external.elapsed, offset: external.offset,
            active: !!player.held || external.elapsed < player.until, dialogue: !!player.dialogue, speaking: !!external.speaking,
            silent: !!player.silent, ended: !!external.ended, policy: !!player.policy,
            minimumMs: Number.isFinite(player.policy?.minimumMs) ? Math.max(0, player.policy.minimumMs) : 0,
            priority: player.expressionPriority || '', phase: speechPhase, enter: player.enter, settle: player.settle, segments: player.presentation || [],
          } } : {}),
        };
      }
      if (edit) { frame.width = edit.width; frame.height = edit.height; }
      function layersFor(selectedFace) {
        const layers = [];
        if (edit) {
          for (const layer of composition.editLayers(edit, bundle, selectedFace)) {
            if (!layer.visible || !layer.frames.length) continue;
            const paths = layer.frames.map(id => file(id) || '');
            const path = paths.find(Boolean);
            if (path) layers.push({ path, ...(paths.length > 1 ? { frames: paths, fps: edit.states[0].fps } : {}), centered: true, x: edit.width / 2 + layer.x, y: edit.height / 2 + layer.y, scale: layer.scale, rotation: layer.rotation, opacity: layer.opacity, dynamic: paths.length > 1 || layer.follow && ['eyes', 'mouth', 'blush'].includes(layer.slot) });
          }
        }
        const items = [...effectItems];
        if (!edit) {
          for (const id of bundle.ids) items.push({ id, opacity: 1, dynamic: false });
          for (const id of composition.faceIds(bundle, selectedFace)) items.push({ id, opacity: 1, dynamic: true });
        }
        items.sort((a, b) => appearance.composition.assets[a.id].order - appearance.composition.assets[b.id].order);
        for (const { id, opacity, dynamic, effect } of items) {
          const path = file(id);
          if (!path) continue;
          const { x, y, width, height } = appearance.composition.assets[id];
          layers.push({ path, x: x * frame.width / bundle.info.width, y: y * frame.height / bundle.info.height, width: width * frame.width / bundle.info.width, height: height * frame.height / bundle.info.height, opacity, dynamic, ...(effect ? { effect } : {}) });
        }
        return layers;
      }
      frame.layers = layersFor(face);
      if (staticCandidate) {
        if (!edit && !bundle.info.back) {
          const faceAssets = composition.faceIds(bundle, face).filter(id => allowed(id)).map(id => appearance.composition.assets[id]).filter(asset => asset && asset.width > 0 && asset.height > 0);
          if (faceAssets.length) {
            const left = Math.min(...faceAssets.map(asset => asset.x)), top = Math.min(...faceAssets.map(asset => asset.y));
            const right = Math.max(...faceAssets.map(asset => asset.x + asset.width)), bottom = Math.max(...faceAssets.map(asset => asset.y + asset.height));
            const margin = Math.max(right - left, bottom - top) * 0.4;
            frame.previewCrop = { Min: { X: Math.max(0, Math.floor(left - margin)), Y: Math.max(0, Math.floor(top - margin)) }, Max: { X: Math.min(frame.width, Math.ceil(right + margin)), Y: Math.min(frame.height, Math.ceil(bottom + margin)) } };
          } else {
            frame.previewCrop = { Min: { X: 0, Y: 0 }, Max: { X: frame.width, Y: Math.max(1, Math.ceil(frame.height * 0.58)) } };
          }
        }
        if (!frame.previewCrop && !bundle.info.back) frame.previewCrop = { Min: { X: 0, Y: 0 }, Max: { X: frame.width, Y: Math.max(1, Math.ceil(frame.height * 0.58)) } };
        return frame.layers.length ? frame : undefined;
      }
      if (external && !external.ended && !sleeping && !reaction && !frame.hidden && !frame.peek) {
        for (const emotion of [player.enter, player.settle, ...(player.presentation || []).map(segment => segment.emotion)]) {
          if (Expression.profiles[emotion]) emotionCandidates.add(emotion);
        }
        const names = [...emotionCandidates].sort();
        const cacheKey = JSON.stringify([frame.width, frame.height, frame.pose, frame.assetRevision, frame.allowRestricted,
          bundle.ids, bundle.settings, edit, effectItems, names, !!player.dialogue, player.animation]);
        if (cacheKey !== expressionCacheKey) {
          expressionCache = {};
          for (const emotion of names) {
            const profile = Expression.profiles[emotion];
            const selectedFace = Expression.selected({ emotion, eyes: 'eyes-' + profile.eyes, mouth: 'mouth-' + profile.mouth,
              blush: !!profile.blush, blushVariant: profile.blushVariant, dialogueActive: !!player.dialogue, active: true }, bundle.settings);
            const speakingFace = player.animation === 'eat' ? Expression.selected({ ...selectedFace, mouth: 'mouth-eat' }, bundle.settings) : selectedFace;
            expressionCache[emotion] = {
              layers: layersFor(selectedFace), blinkLayers: layersFor({ ...selectedFace, eyes: 'eyes-blink' }),
              speakingLayers: layersFor(speakingFace), speakingBlinkLayers: layersFor({ ...speakingFace, eyes: 'eyes-blink' }),
              mouthLayers: [1, 2].map(index => layersFor({ ...speakingFace, mouth: speakingFace.mouth + '-' + index })),
              blinkMouthLayers: [1, 2].map(index => layersFor({ ...speakingFace, eyes: 'eyes-blink', mouth: speakingFace.mouth + '-' + index })),
            };
          }
          expressionCacheKey = cacheKey;
          expressionRevision++;
        }
        frame.expressions = expressionCache;
      }
      frame.expressionRevision = frame.expressions ? expressionRevision : 0;
      if (!sleeping && !frame.hidden && !frame.peek) {
        const blinkLayers = layersFor({ ...face, eyes: 'eyes-blink' });
        if (JSON.stringify(blinkLayers) !== JSON.stringify(frame.layers)) frame.blinkLayers = blinkLayers;
        if (face.speaking) {
          frame.mouthLayers = [1, 2].map(index => layersFor({ ...face, mouth: face.mouth + '-' + index }));
          frame.blinkMouthLayers = [1, 2].map(index => layersFor({ ...face, eyes: 'eyes-blink', mouth: face.mouth + '-' + index }));
        }
        if (!face.active && !reaction && (state.careEnabled === false || !Number.isFinite(state.energy) || state.energy >= 18)) {
          frame.gazeLayers = ['look-left', 'look-right'].map(eyes => layersFor({ ...face, eyes: 'eyes-' + eyes }));
        }
      }
      if (!frame.hidden && !frame.layers.length) return;
      if (capturing) return frame;
      const delta = { ...frame };
      delete delta.expressions;
      const transaction = visiblePreview && playerAPI.run?.ready?.nativeTransaction;
      const key = JSON.stringify([delta, transaction?.token || '', pendingActivation?.token || '']);
      if (key !== lastFrame) {
        if (pendingActivation) {
          inFlightActivation = { transaction: pendingActivation, frame };
          send(inFlightActivation, 'activate');
          pendingActivation = undefined;
          activePresentation = undefined;
        } else if (transaction) {
          send({ transaction, frame }, 'preview');
          activePresentation = { transaction, frame };
        } else {
          send(sentExpressionRevision === frame.expressionRevision ? delta : frame,
            sentExpressionRevision === frame.expressionRevision ? 'state' : 'describe');
          activePresentation = undefined;
          lastStableDescription = frame;
        }
        sentExpressionRevision = frame.expressionRevision;
        lastDescription = frame;
        lastFrame = key;
      }
      warned = undefined;
    } catch (error) {
      if (warned !== error.message) console.error('Desket native pet frame:', error.message);
      warned = error.message;
    }
  }

  return {
    pointer,
    candidate(settings, pose) {
      if (!state || !settings || typeof pose !== 'string') return;
      const safe = { ...state.settings, ...settings, pose, adultMode: !!state.settings.adultMode };
      return draw(null, { rig: { bundle: { settings: safe, pose } } }, true);
    },
    resync() {
      if (sendFrame) sendFrame({ frame: (activePresentation || inFlightActivation ? lastStableDescription : lastDescription) || null, active,
        action: stageWait ? { token: stageWait.token, operation: 'start', durationMs: stageWait.durationMs } : null }, 'resync');
      for (const payload of nativeReady.values()) if (sendFrame) sendFrame(payload, 'prepare');
      for (const pending of preparations.values()) if (sendFrame) sendFrame(pending.payload, 'prepare');
      if (activePresentation && sendFrame) sendFrame(activePresentation, 'preview');
      if (inFlightActivation && sendFrame) sendFrame(inFlightActivation, 'activate');
    },
    preparationFinished(token, ok, message) {
      const pending = preparations.get(token);
      if (!pending) {
        const stale = !ok && nativeReady.get(token);
        if (stale) {
          nativeReady.delete(token);
          const tx = stale.transaction, run = playerAPI.run?.event;
          if (run?.id === tx.eventId && run.sessionId === tx.sessionId && run.epoch === tx.epoch) playerAPI.cancel('native-preparation-stale');
          else {
            const task = playerAPI.tasks.get(tx.eventId);
            if (task?.event.sessionId === tx.sessionId && task.event.epoch === tx.epoch) {
              playerAPI.tasks.delete(tx.eventId);
              task.then(ready => playerAPI.release(ready), () => {});
              const session = playerAPI.session();
              if (session?.id === tx.sessionId && session.epoch === tx.epoch) playerAPI.failed.add(tx.eventId);
            }
          }
        }
        return;
      }
      preparations.delete(token);
      clearTimeout(pending.timer);
      if (ok) { nativeReady.set(token, pending.payload); pending.resolve(); }
      else pending.reject(Error(message || '原生造型准备失败'));
    },
    stageFinished(token) {
      if (stageWait?.token !== token) return;
      const stage = stageWait;
      stageWait = undefined;
      stage.resolve();
    },
    presentationFinished: finishPresentation,
    update(channel, value, send) {
      sendFrame = send;
      switch (channel) {
        case 'state:update':
          if (state && (state.lastSpeech && !value.lastSpeech || ['expression', 'expressionEyes', 'expressionMouth', 'expressionBlush'].some(key => state.settings[key] !== value.settings[key]))) player.stop();
          {
            const transaction = inFlightActivation?.transaction || pendingActivation;
            const candidate = inFlightActivation?.frame || nativeReady.get(transaction?.token)?.frame;
            const revision = value.appearanceEdits?.revision ?? state?.appearanceEdits?.revision ?? 0;
            if (transaction && candidate && (candidate.assetRevision !== revision || candidate.allowRestricted && !value.settings.adultMode)) {
              if (sendFrame) sendFrame({ transaction }, 'discard');
              nativeReady.delete(transaction.token);
              pendingActivation = undefined;
              finishPresentation(transaction.token, false, '造型素材范围已变化');
            }
          }
          state = { ...value, appearanceEdits: value.appearanceEdits ?? state?.appearanceEdits };
          const applied = playerAPI.take(state);
          if (applied?.nativeTransaction) {
            pendingActivation = applied.nativeTransaction;
            applied.nativeTransaction = null;
            preview = null;
          }
          applied?.rig?.dispose();
          playerAPI.update(state);
          break;
        case 'pet:motion': motion = value; break;
        case 'desktop:interaction': desktopEvent = value; break;
        case 'pet:speech':
          if (speech && (speech.id !== value.id || (speech.playbackVersion || 1) !== (value.playbackVersion || 1))) cancelLinePreparations(speech);
          speech = value;
          speechAt = Date.now();
          if (emotionLine !== value.id) { emotionLine = value.id; emotionCandidates.clear(); expressionCacheKey = undefined; }
          if (player.prepare(value)) speechPhase = 'prepare';
          if (state) playerAPI.receive(value);
          break;
        case 'speech:page':
          if (value.version) { if (player.progress(value)) speechPhase = value.phase; }
          else if (value.phase === 'complete' || value.phase === 'end' || value.phase === 'close') player.stop();
          break;
        case 'pet:presentation': player.patch(value.id, value.segments, value.revision + 1, performance.now()); break;
        case 'pet:activity': active = value.active; send({ active }, 'activity'); if (!active) playerAPI.cancel('hidden'); break;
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
      if (['state:update', 'pet:activity', 'pet:motion', 'desktop:interaction', 'pet:speech', 'speech:page', 'pet:presentation'].includes(channel)) draw(send);
    },
    dispose() {
      active = false;
      pressed = undefined;
      playerAPI.cancel('closed');
      if (pendingActivation && sendFrame) sendFrame({ transaction: pendingActivation }, 'discard');
      pendingActivation = undefined;
      if (playerAPI.swap?.ready) playerAPI.release(playerAPI.swap.ready);
      for (const payload of nativeReady.values()) if (sendFrame) sendFrame({ transaction: payload.transaction }, 'discard');
      nativeReady.clear();
      for (const pending of preparations.values()) { clearTimeout(pending.timer); pending.reject(Error('桌宠已关闭')); }
      preparations.clear();
      for (const activation of activations.values()) { clearTimeout(activation.timer); if (!activation.settled) activation.reject(Error('桌宠已关闭')); }
      activations.clear();
      presentationFailures.clear();
      for (const task of playerAPI.tasks.values()) task.then(ready => playerAPI.release(ready), () => {});
      playerAPI.tasks.clear();
    },
  };

  function prepareNative(transaction, frame) {
    return new Promise((resolve, reject) => {
      if (!sendFrame) return reject(Error('原生动画尚未就绪'));
      const payload = { transaction, frame };
      const timer = setTimeout(() => { preparations.delete(transaction.token); reject(Error('原生造型准备超时')); }, 8000);
      timer.unref?.();
      preparations.set(transaction.token, { payload, timer, resolve, reject });
      sendFrame(payload, 'prepare');
    });
  }

  function cancelLinePreparations(line) {
    const events = Playback.events(line);
    const matches = event => !!event && events.some(item => item.id === event.id && item.sessionId === event.sessionId && item.epoch === event.epoch);
    if (matches(playerAPI.run?.event)) playerAPI.cancel('dialogue-replaced');
    for (const [id, task] of playerAPI.tasks) if (matches(task.event)) {
      playerAPI.tasks.delete(id);
      task.then(ready => playerAPI.release(ready), () => {});
    }
    for (const [token, pending] of preparations) {
      const tx = pending.payload.transaction;
      if (!events.some(event => event.id === tx.eventId && event.sessionId === tx.sessionId && event.epoch === tx.epoch)) continue;
      preparations.delete(token);
      clearTimeout(pending.timer);
      if (sendFrame) sendFrame({ transaction: tx }, 'discard');
      pending.reject(Error('对白已替换'));
    }
  }

  function finishPresentation(token, ok, message) {
    const activation = activations.get(token);
    if (!activation || activation.settled) return;
    activation.settled = true;
    clearTimeout(activation.timer);
    if (inFlightActivation?.transaction.token === token) {
      if (ok) lastStableDescription = inFlightActivation.frame;
      else lastDescription = lastStableDescription;
      inFlightActivation = undefined;
    }
    if (ok) { nativeReady.delete(token); activation.resolve(); }
    else { presentationFailures.set(activation.transaction.eventId, 'render-failed'); activation.reject(Error(message || '原生造型切换失败')); }
    if (ok && refreshAfterActivation && sendFrame) { refreshAfterActivation = false; draw(sendFrame); }
    else refreshAfterActivation = false;
  }

  function waitForActivation(transaction) {
    if (activations.has(transaction.token)) return activations.get(transaction.token);
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    promise.catch(() => {});
    const activation = { transaction, promise, resolve, reject, settled: false };
    activation.timer = setTimeout(() => {
      if (!activation.settled) {
        activation.settled = true;
        if (inFlightActivation?.transaction.token === transaction.token) {
          inFlightActivation = undefined;
          refreshAfterActivation = false;
          lastDescription = lastStableDescription;
        }
        presentationFailures.set(transaction.eventId, 'timeout');
        activation.reject(Error('原生造型切换超时'));
      }
    }, 8000);
    activation.timer.unref?.();
    activations.set(transaction.token, activation);
    return activation;
  }

  function releaseNative(ready) {
    const transaction = ready?.nativeTransaction;
    if (!transaction) return;
    ready.nativeTransaction = null;
    nativeReady.delete(transaction.token);
    if (sendFrame) sendFrame({ transaction }, 'discard');
  }

  function finishStage(run, skipped) {
    if (stageWait?.run !== run) return;
    const stage = stageWait;
    stageWait = undefined;
    if (sendFrame) sendFrame({ token: stage.token, operation: 'cancel' }, 'action');
    if (skipped) stage.resolve(); else stage.reject(Error('appearance cancelled'));
  }

  async function runTask(task) {
    let ok = false;
    try {
      if (state && task.mode === 'preload') ok = await playerAPI.preload(task.events);
      if (state && task.mode === 'advance') {
        await playerAPI.advance(task.line, task.offset);
        ok = Playback.events(task.line).filter(event => event.offset <= task.offset).every(event => playerAPI.done.has(event.id));
      }
    } finally {
      const events = task.mode === 'advance' ? Playback.events(task.line) : task.events || [];
      const failure = events.map(event => presentationFailures.get(event.id)).find(Boolean);
      for (const event of events) presentationFailures.delete(event.id);
      receipt('appearance:task-result', { token: task.token, ok, ...(failure ? { failure } : {}) });
    }
  }
}

module.exports = { createNativePetFrames };
