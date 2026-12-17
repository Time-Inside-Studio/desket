const crypto = require('node:crypto');
function createWorld({
  worldCoordinator,
  lifecycle,
  G,
  areaFor,
  characterPack,
  settingsVersion,
  characterAppearance,
  currentPose,
  authorPoints,
  displayForPet,
  roleInteraction,
  S,
  canEdgePose,
  seatPoseReady,
  appearanceTasks,
  replyInteraction,
  movePetRaw,
  remember,
  positionFloats,
  recoverEdgePeek,
  peekMotion,
  broadcast,
  publishMotion,
  motionView,
  settleSeatPose,
  poseHold,
  behavior,
  worldPressure,
  platformSettings,
  notify,
  worldSpeechReceipts,
  discardLineAppearance,
  cancelDesktopInteraction,
  speak,
  speechLayerRefreshers,
  raiseObscuredSpeech,
  owned,
  live,
}) {
  function registerWorldRole() {
    if (!worldCoordinator || live.worldRole) return;
    const id = lifecycle.context.instance.instanceId;
    live.worldRole = worldCoordinator.register(id, {
      read() {
        if (live.quitting || !live.pet || live.pet.isDestroyed()) return null;
        const bounds = live.pet.getBounds(),
          v = G.silhouette(live.hit, bounds),
          area = areaFor(bounds);
        const shown = live.edgePeek?.visible() || live.nativePeek?.visible,
          shape = shown
            ? {
                x: shown.x - bounds.x,
                y: shown.y - bounds.y,
                width: Math.max(1, shown.width),
                height: Math.max(1, shown.height),
              }
            : {
                x: Math.floor(v.x),
                y: Math.floor(v.y),
                width: Math.ceil(v.x + v.width) - Math.floor(v.x),
                height: Math.ceil(v.y + v.height) - Math.floor(v.y),
              };
        return {
          name: characterPack.manifest.name,
          characterId: characterPack.manifest.characterId,
          version: settingsVersion,
          capabilities: {
            expressions: require('./platform/generic-interaction/capabilities.cjs').expressions(
              characterAppearance,
              currentPose(),
            ),
          },
          bounds,
          shape,
          area,
          anchors: authorPoints(bounds),
          displayId: String(displayForPet(bounds).id),
          visible: !live.edgePeek?.hidden && live.pet.isVisible() && !live.pet.isMinimized() && !live.sceneWindow,
          enabled:
            roleInteraction.enabled &&
            !live.suspended &&
            !live.state.settings.focusMode &&
            !live.state.settings.clickThrough,
          sleeping: S.sleeping(live.state),
          dragging: !!live.drag?.active,
          locked: !!live.state.settings.lockPosition || !!live.edgePeek || !!live.nativePeekBounds,
          bottomOnly:
            live.state.settings.activityArea === 'bottom' &&
            !live.edgePeek &&
            !live.nativePeekBounds &&
            !live.headSeatVisual,
          peek: !!live.edgePeek || !!live.nativePeekBounds,
          canSit: canEdgePose('sitting'),
          pose: currentPose(),
          poseReady: seatPoseReady(currentPose()),
          seatReady: live.headSeatVisual?.ready === true,
          busy: !!(
            live.chatController ||
            live.composerWanted ||
            live.resizeAnimation ||
            appearanceTasks.size ||
            roleInteraction.bathSession ||
            roleInteraction.touchWaiter.pending ||
            replyInteraction.exclusive() ||
            (live.speechWanted && !String(live.lastSpeech?.source || '').startsWith('world-'))
          ),
        };
      },
      apply(bounds, { source }: { source?: string } = {}) {
        if (live.quitting || !live.pet || live.pet.isDestroyed()) return;
        movePetRaw(Math.round(bounds.x), Math.round(bounds.y), false);
        live.mover.reset(live.pet.getBounds().x);
        live.roamAnchor = live.pet.getBounds().x;
        if (source === 'push') remember();
        queueMicrotask(() => {
          if (!live.quitting && live.pet && !live.pet.isDestroyed()) positionFloats();
        });
      },
      areaAt(target) {
        return areaFor({ ...live.pet.getBounds(), ...target });
      },
      interrupted(reason) {
        if (!['用户拖动角色', '用户操作', '角色执行其他动作'].includes(reason)) recoverEdgePeek();
      },
      seatHold(token, pose) {
        live.headSeatVisual = { token, pose, ready: false };
        peekMotion();
        broadcast();
      },
      seatPrepare(token) {
        if (!canEdgePose('sitting')) return Promise.reject(Error('没有可用坐姿'));
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            if (live.headSeatWaiter?.token === token) {
              live.headSeatWaiter = null;
              reject(Error('坐姿加载超时'));
            }
          }, 2500);
          live.headSeatWaiter = { token, resolve, reject, timer };
          live.headSeatVisual = { token, pose: 'sitting', ready: false };
          publishMotion(
            motionView({
              walking: false,
              direction: live.direction,
              speed: 0,
              pose: 'sitting',
              dragging: false,
              edge: null,
              edgePose: true,
            }),
          );
          broadcast();
          settleSeatPose();
        });
      },
      seatClear(token, pose) {
        if (live.headSeatVisual?.token !== token) return;
        live.headSeatVisual = null;
        if (live.headSeatWaiter?.token === token) {
          clearTimeout(live.headSeatWaiter.timer);
          live.headSeatWaiter.reject(Error('承托已取消'));
          live.headSeatWaiter = null;
        }
        if (pose) {
          live.settledAuthorFoot = null;
          if (live.state.settings.behaviorMode === 'free') poseHold.set(pose, Date.now());
        }
        if (!live.quitting && live.pet && !live.pet.isDestroyed()) {
          peekMotion();
          broadcast();
        }
      },
      control(value) {
        if (live.quitting) return;
        const pose = !value.preservePose && canEdgePose('standing') ? 'standing' : currentPose();
        live.worldVisual = { ...live.worldVisual, ...value, pose };
        broadcast();
      },
      restore(token) {
        if (live.worldVisual?.token !== token) return;
        live.worldVisual = null;
        if (live.pet && !live.pet.isDestroyed()) {
          live.mover.reset(live.pet.getBounds().x);
          behavior.reset(Date.now());
          remember();
        }
        if (!live.quitting) broadcast();
      },
      pressure(value) {
        if (!value.amount) worldPressure.delete(value.key);
        else worldPressure.set(value.key, value);
      },
      knows(ids) {
        const own = platformSettings?.series
          ?.snapshot()
          .find((r) => r.characterId === characterPack.manifest.characterId);
        return ids.every((other) => own?.relations.some((r) => r.characterId === other && !r.warning));
      },
      notice: notify,
      silent({ emotion, holdMs, signal }) {
        if (
          signal.aborted ||
          live.worldSilentWaiter ||
          !require('./platform/generic-interaction/capabilities.cjs')
            .expressions(characterAppearance, currentPose())
            .includes(emotion)
        )
          return Promise.resolve({ status: 'unavailable' });
        return new Promise((resolve) => {
          const token = crypto.randomUUID();
          let done = false,
            timer;
          const abort = () => finish('cancelled');
          function finish(status) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            if (live.worldSilentWaiter?.token === token) {
              live.worldSilentWaiter = null;
              live.worldSilent = null;
              if (!live.quitting) broadcast();
            }
            resolve({ status });
          }
          live.worldSilent = { token, emotion, holdMs: Math.max(1000, Math.min(5000, holdMs)) };
          live.worldSilentWaiter = { token, finish };
          signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => finish('timeout'), 12000);
          if (signal.aborted) abort();
          else broadcast();
        });
      },
      say({ id: lineId, text, source, sourceId, excerpt, signal, sessionId, presentation, face }) {
        if (signal.aborted) return Promise.resolve({ status: 'cancelled' });
        return new Promise((resolve) => {
          let timer,
            done = false;
          const abort = () => finish('cancelled');
          function finish(status) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            worldSpeechReceipts.delete(lineId);
            if (live.lastSpeech?.id === lineId) {
              live.speechWanted = false;
              live.speechHovered = false;
              replyInteraction.clear('desktop');
              discardLineAppearance(live.lastSpeech);
              live.lastSpeech = null;
              cancelDesktopInteraction();
              if (!live.quitting) broadcast();
            }
            resolve({ status });
          }
          worldSpeechReceipts.set(lineId, { finish });
          signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(
            () => finish('timeout'),
            require('./platform/world-speech-timing.cjs').receiptTimeout(text),
          );
          const receipt = speak({
            id: lineId,
            text,
            source,
            presentation,
            face,
            worldSourceId: sourceId || null,
            worldExcerpt: !!excerpt,
            worldSessionId: sessionId,
            worldSpeaker: characterPack.manifest.name,
            provenance:
              source === 'world-ai-chat'
                ? 'AI共同聊天；非原作事实'
                : sourceId
                  ? '原作对白：' + sourceId
                  : '本地共同互动',
          });
          if (receipt?.status !== 'awaiting-receipt') finish('deferred');
        });
      },
    });
    speechLayerRefreshers.add(raiseObscuredSpeech);
    owned.own(() => {
      speechLayerRefreshers.delete(raiseObscuredSpeech);
      live.worldSilentWaiter?.finish('cancelled');
      const receipts = [...worldSpeechReceipts.values()];
      for (const receipt of receipts) receipt.finish('cancelled');
      live.worldRole?.release();
      live.worldRole = null;
      worldPressure.clear();
    });
  }
  return { registerWorldRole };
}
module.exports = { createWorld };
