function createFloats({
  roleLog,
  lifecycle,
  worldCoordinator,
  PeekGeometry,
  areaFor,
  G,
  floatingLayout,
  toolbarUI,
  remember,
  runtimeServices,
  DesktopVisibility,
  BrowserWindow,
  prefs,
  secureWindow,
  roleTitle,
  toolbarArtwork,
  conversationColors,
  characterPack,
  sendState,
  snapshot,
  replyInteraction,
  notify,
  nativeUi,
  cancelDesktopInteraction,
  broadcast,
  requestVisibleRole,
  openLongChat,
  recoverEdgePeek,
  showPet,
  revealPanel,
  live,
}) {
  function toolbarHasActions() {
    const actions = toolbarUI?.actions?.();
    return !Array.isArray(actions) || actions.length > 0;
  }
  function authorPoints(b = live.pet?.getBounds()) {
    if (!b || !live.uiAnchors?.points) return {};
    const sx = b.width / live.uiAnchors.frame.width,
      sy = b.height / live.uiAnchors.frame.height;
    return Object.fromEntries(
      Object.entries<{ x: number; y: number }>(live.uiAnchors.points).map(([k, p]) => [
        k,
        { x: b.x + p.x * sx, y: b.y + p.y * sy },
      ]),
    );
  }
  function authorLocal(b) {
    return Object.fromEntries(Object.entries(authorPoints(b)).map(([k, p]) => [k, { x: p.x - b.x, y: p.y - b.y }]));
  }
  function peerBodies(area) {
    if (!live.worldRole) return [];
    const { bodyAt, overlaps } = require('./platform/world-geometry.cjs'),
      id = lifecycle.context.instance.instanceId;
    return worldCoordinator
      .rows()
      .filter((row) => row.id !== id)
      .map((row) => bodyAt(row))
      .filter((body) => overlaps(body, area));
  }
  function raiseObscuredSpeech() {
    if (
      !live.speechWanted ||
      !live.speechWindow ||
      live.speechWindow.isDestroyed() ||
      !live.speechWindow.isVisible() ||
      live.quitting ||
      live.suspended
    )
      return;
    if (peerBodies(live.speechWindow.getBounds()).length) live.speechWindow.moveTop();
  }
  function floatingAnchors(b) {
    if (!live.edgePeek || !live.uiAnchors?.points) return live.uiAnchors;
    const transform = live.edgePeek.transform();
    const points = Object.fromEntries(
      Object.entries<{ x: number; y: number }>(live.uiAnchors.points).map(([name, point]) => {
        if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return [name, point];
        const projected = PeekGeometry.forward(transform, point.x, point.y);
        return [name, { x: projected.x - b.x, y: projected.y - b.y }];
      }),
    );
    return { ...live.uiAnchors, frame: { width: b.width, height: b.height }, points };
  }
  function floatBounds() {
    const b = live.pet.getBounds(),
      area = areaFor(b),
      peekVisible = live.edgePeek?.visible() || live.nativePeek?.visible,
      peekSide = live.edgePeek?.side || live.nativePeek?.side,
      enabled =
        !live.edgePeek?.hidden &&
        live.pet.isVisible() &&
        !live.state.settings.focusMode &&
        !live.state.settings.clickThrough &&
        !live.suspended,
      body = peekVisible
        ? { ...peekVisible, x: peekVisible.x - b.x, y: peekVisible.y - b.y }
        : G.silhouette(live.hit, b);
    const speechVisible = enabled && live.speechWanted,
      speechObstacles = speechVisible ? peerBodies(area) : [];
    const anchors = floatingAnchors(b),
      result = floatingLayout(b, anchors, area, {
        speechHeight: live.speechHeight,
        composerHeight: live.composerHeight,
        body,
        toolbarVisible: false,
        composerVisible: enabled && live.composerWanted,
        speechVisible,
        speechObstacles,
      });
    result.toolbar = toolbarUI.compute(
      { ...body, x: b.x + body.x + result.petShift.x, y: b.y + body.y + result.petShift.y },
      area,
      [...(speechVisible ? [result.speech] : []), ...(enabled && live.composerWanted ? [result.composer] : [])],
      peekSide,
      live.nativePeek ? undefined : authorPoints(b).badge,
      live.nativePeek ? undefined : authorPoints(b).toolbar,
    );
    return result;
  }
  function positionFloat(window, b) {
    if (!window || window.isDestroyed()) return;
    const petBounds = live.pet.getBounds(),
      edge = live.edgePeek
        ? {
            side: live.edgePeek.side,
            progress: live.edgePeek.progress,
            current: live.edgePeek.current,
            visible: live.edgePeek.visible(),
          }
        : live.nativePeek
          ? { side: live.nativePeek.side, visible: live.nativePeek.visible }
          : null;
    const key = JSON.stringify([b, petBounds, areaFor(petBounds), edge]);
    if (window.__placementKey === key) return;
    window.__placementKey = key;
    // The badge changes envelope when opening. Let 桌面宿主 handle the DPI
    // transition as one bounds operation rather than moving this HWND via FFI.
    if (window === live.toolbarWindow) {
      window.setBounds(b);
      window.__layoutSize = { width: b.width, height: b.height };
      return;
    }
    const size = window.__layoutSize;
    if (!size || size.width !== b.width || size.height !== b.height) {
      window.setBounds(b);
      window.__layoutSize = { width: b.width, height: b.height };
    }
    const actual = window.getBounds(),
      area = areaFor(live.pet.getBounds());
    // Respect Windows' physical-pixel sizing at fractional DPI, anchoring the
    // composer's actual bottom rather than repeatedly resizing the native HWND.
    const target = G.clampBounds(
      {
        ...actual,
        x: b.x + (b.width - actual.width) / 2,
        y: b.y + (window === live.mini ? b.height - actual.height : 0),
      },
      { x: area.x + 8, y: area.y + 8, width: area.width - 16, height: area.height - 16 },
    );
    if (actual.x !== target.x || actual.y !== target.y) window.setBounds(target);
  }
  function positionFloats() {
    if (
      !live.pet ||
      live.pet.isDestroyed() ||
      live.drag?.active ||
      (!live.composerWanted && !live.speechWanted && !live.toolbarWanted)
    )
      return;
    let b = floatBounds();
    if (!live.edgePeek && !live.nativePeekBounds && !live.worldRole?.view().seat && (b.petShift.x || b.petShift.y)) {
      const p = live.pet.getBounds(),
        x = Math.round(p.x + b.petShift.x),
        y = Math.round(p.y + b.petShift.y);
      if (live.worldRole) live.worldRole.move({ x, y }, { source: 'layout', push: false });
      else live.pet.setPosition(x, y);
      live.mover.reset(live.pet.getBounds().x);
      remember();
      b = floatBounds();
    }
    if (live.composerWanted) positionFloat(live.mini, b.composer);
    if (live.speechWanted) positionFloat(live.speechWindow, b.speech);
    if (live.toolbarWanted && !live.composerWanted) {
      if (live.toolbarWindow?.__ready) positionFloat(live.toolbarWindow, b.toolbar);
      toolbarUI.publish();
    }
  }
  function syncFloats() {
    if (!live.pet || live.pet.isDestroyed()) return;
    const hasActions = toolbarHasActions();
    if (!hasActions) {
      clearTimeout(live.toolbarTimer);
      live.toolbarTimer = null;
      live.toolbarWanted = false;
      live.toolbarHovered = false;
      toolbarUI.cancel(false);
    }
    positionFloats();
    const enabled =
      !live.quitting &&
      !runtimeServices.windowsHidden() &&
      !live.edgePeek?.hidden &&
      live.pet.isVisible() &&
      !live.state.settings.focusMode &&
      !live.state.settings.clickThrough &&
      !live.suspended &&
      !live.drag?.active;
    if (!enabled || live.composerWanted) {
      live.toolbarHovered = false;
      toolbarUI.cancel(false);
    }
    for (const [w, wanted] of [
      [live.mini, live.composerWanted],
      [live.speechWindow, live.speechWanted],
      [live.toolbarWindow, hasActions && live.toolbarWanted && !live.composerWanted],
    ])
      if (w && !w.isDestroyed() && (w !== live.toolbarWindow || w.__ready)) {
        const top = live.state.settings.alwaysOnTop && !live.state.settings.focusMode;
        if (w.__top !== top) {
          w.__top = top;
          DesktopVisibility.setTopmost(w, top);
        }
        if (enabled && wanted && w.__ready) {
          if (!w.isVisible()) {
            w.showInactive();
            if (top) w.moveTop();
            if (w === live.speechWindow) raiseObscuredSpeech();
          }
        } else if (w.isVisible()) w.hide();
      }
  }
  function floatWindow(bounds, title, useContentSize = false, nativeToolbar = undefined, nativeConversation = '') {
    const w = new BrowserWindow({
      ...bounds,
      title,
      useContentSize,
      transparent: true,
      frame: false,
      thickFrame: false,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
      desketYieldToCapture: true,
      desketPetOwner: live.pet.id,
      webPreferences: prefs(),
      ...(nativeToolbar ? { desketNativeToolbar: true, desketToolbarArtwork: nativeToolbar } : {}),
      ...(nativeConversation ? { desketNativeConversation: nativeConversation,
        desketConversationColors: conversationColors?.(),
        desketNativeVoice: nativeConversation === 'speech' && characterPack?.manifest.presentation.voice
          ? characterPack.file(characterPack.manifest.presentation.voice) : undefined } : {}),
    });
    secureWindow(w);
    return w;
  }
  async function ensureToolbarWindow() {
    if (live.quitting) return;
    if (live.toolbarWindow && !live.toolbarWindow.isDestroyed()) return live.toolbarWindow;
    const w = floatWindow(
      floatBounds().toolbar,
      roleTitle(($) => $['native-window-character-controls']),
      !!live.pet.nativeFrames,
      toolbarArtwork(),
    );
    live.toolbarWindow = w;
    toolbarUI.attach(w);
    w.on('closed', () => {
      if (live.toolbarWindow === w) live.toolbarWindow = null;
    });
    try {
      await w.readyNativeSurface();
    } catch (error) {
      if (live.toolbarWindow === w) live.toolbarWindow = null;
      if (!w.isDestroyed()) w.destroy();
      throw error;
    }
    if (!w.isDestroyed()) {
      w.__ready = true;
      w.__placementKey = '';
      sendState(w, snapshot());
      syncFloats();
    }
    return w;
  }
  function showToolbar(show, delayed = false) {
    if (!toolbarHasActions()) {
      clearTimeout(live.toolbarTimer);
      live.toolbarTimer = null;
      live.toolbarWanted = false;
      live.toolbarHovered = false;
      toolbarUI.cancel(false);
      syncFloats();
      return;
    }
    if (!show && toolbarUI.menuOpen) return;
    if (live.composerWanted || replyInteraction.exclusive()) {
      live.toolbarWanted = false;
      live.toolbarHovered = false;
      syncFloats();
      return;
    }
    if (!show && delayed) {
      if (live.toolbarWanted && live.state.settings.toolbarAutoHide && !toolbarUI.tracking && !live.toolbarTimer) {
        live.toolbarTimer = setTimeout(() => {
          live.toolbarTimer = null;
          if (!toolbarUI.tracking) showToolbar(false);
        }, 700);
      }
      return;
    }
    clearTimeout(live.toolbarTimer);
    live.toolbarTimer = null;
    if (!show) {
      toolbarUI.clearPointer();
      toolbarUI.collapse();
    }
    live.toolbarWanted =
      !live.state.settings.focusMode &&
      !live.state.settings.clickThrough &&
      (show || !live.state.settings.toolbarAutoHide);
    if (live.toolbarWanted)
      ensureToolbarWindow().catch(() => notify(nativeUi(($) => $['native-notice-toolbar-failed'])));
    syncFloats();
  }
  function trackToolbar(cursor, onPet) {
    if (!toolbarHasActions()) {
      if (live.toolbarWanted) showToolbar(false);
      if (onPet !== live.lastHover) {
        live.lastHover = onPet;
        live.pet.webContents.send('pet:hover', onPet);
      }
      return;
    }
    if (toolbarUI.trackPointer(cursor, onPet)) {
      clearTimeout(live.toolbarTimer);
      live.toolbarTimer = null;
      if (
        onPet &&
        !live.toolbarWanted &&
        !live.composerWanted &&
        !replyInteraction.exclusive() &&
        !live.state.settings.focusMode &&
        !live.state.settings.clickThrough
      )
        showToolbar(true);
    } else showToolbar(false, true);
    if (onPet !== live.lastHover) {
      live.lastHover = onPet;
      live.pet.webContents.send('pet:hover', onPet);
    }
  }
  async function ensureSpeechWindow() {
    if (live.quitting) return;
    if (live.speechWindow && !live.speechWindow.isDestroyed()) {
      syncFloats();
      return live.speechWindow;
    }
    live.speechHeight = 90;
    const w = floatWindow(
      floatBounds().speech,
      roleTitle(($) => $['native-window-character-speech']),
      true, undefined, 'speech',
    );
    live.speechWindow = w;
    w.on('closed', () => {
      if (live.speechWindow === w) {
        cancelDesktopInteraction();
        live.speechWindow = null;
        if (replyInteraction.clear('desktop') && !live.quitting) broadcast();
      }
    });
    try { await w.readyNativeSurface(); } catch (error) {
      if (!w.isDestroyed()) w.destroy();
      throw error;
    }
    if (w.isDestroyed()) return;
    w.__ready = true;
    sendState(w, snapshot());
    if (live.lastSpeech) w.webContents.send('pet:speech', live.lastSpeech);
    syncFloats();
    return w;
  }
  function closeMini() {
    live.composerWanted = false;
    if (live.mini && !live.mini.isDestroyed()) live.mini.hide();
    showToolbar(true);
    broadcast();
  }
  function revealMini() {
    const window = live.mini;
    const allowed = () =>
      window === live.mini &&
      !live.quitting &&
      !runtimeServices.windowsHidden() &&
      window &&
      !window.isDestroyed() &&
      window.__ready &&
      live.composerWanted &&
      live.pet?.isVisible() &&
      !live.state.settings.focusMode &&
      !live.state.settings.clickThrough &&
      !live.suspended &&
      !live.drag?.active;
    const focus = () => {
      window.show();
      window.moveTop();
      window.focus();
      window.webContents.send('composer:focus');
    };
    window.__placementKey = '';
    syncFloats();
    if (!allowed()) return;
    focus();
    // SW_HIDE launchers need a retry, but a close/hide during loading must win.
    setImmediate(() => {
      if (allowed() && !window.isVisible()) focus();
    });
  }
  function openMini() {
    if (runtimeServices.windowsHidden()) return requestVisibleRole(openMini);
    if (live.state.settings.focusMode || live.state.settings.clickThrough) return openLongChat();
    recoverEdgePeek();
    if (live.pet && !live.pet.isDestroyed() && !live.pet.isVisible()) showPet();
    live.worldRole?.interrupt('打开私人聊天');
    if (live.quitting || replyInteraction.exclusive()) return;
    if (live.sceneWindow && !live.sceneWindow.isDestroyed()) {
      roleLog?.event('quick-chat.redirect', { module: 'interaction', details: { result: 'scene' } });
      revealPanel(live.sceneWindow);
      live.sceneWindow.webContents.send('composer:focus');
      return;
    }
    clearTimeout(live.toolbarTimer);
    live.toolbarHovered = false;
    live.toolbarWanted = false;
    live.composerWanted = true;
    broadcast();
    if (live.mini && !live.mini.isDestroyed()) {
      roleLog?.event('quick-chat.reuse', { module: 'render', details: { windowId: live.mini.id } });
      revealMini();
      return;
    }
    live.composerHeight = 96;
    const window = floatWindow(
      floatBounds().composer,
      roleTitle(($) => $['native-window-character-quick-chat']),
      true, undefined, 'composer',
    );
    live.mini = window;
    window
      .readyNativeSurface()
      .then(() => {
        roleLog?.event('quick-chat.loaded', { module: 'render', details: { windowId: window.id } });
        if (live.mini === window && !window.isDestroyed() && !window.__ready) {
          window.__ready = true;
          sendState(window, snapshot());
          revealMini();
        }
      })
      .catch((error) => {
        if (live.mini === window && !window.isDestroyed()) {
          roleLog?.event('quick-chat.load.failed', { module: 'render', category: 'error', level: 'error', status: 'failed', error });
          window.destroy();
          notify(nativeUi(($) => $['native-notice-quick-chat-failed']));
        }
      });
    window.on('closed', () => {
      if (live.mini !== window) return;
      live.mini = null;
      const wanted = live.composerWanted;
      live.composerWanted = false;
      if (!live.quitting) {
        if (wanted) showToolbar(true);
        broadcast();
      }
    });
  }

  return {
    syncFloats,
    positionFloats,
    authorLocal,
    openMini,
    trackToolbar,
    closeMini,
    revealMini,
    showToolbar,
    authorPoints,
    ensureSpeechWindow,
    raiseObscuredSpeech,
  };
}
module.exports = { createFloats };
