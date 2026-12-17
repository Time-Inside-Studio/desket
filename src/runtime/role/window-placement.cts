function createWindowPlacement({
  live,
  screen,
  G,
  positionFloats,
  compatiblePose,
  scheduleTouchLibrary,
  syncFloats,
  notify,
  nativeUi,
  authorLocal,
  clock = Date.now,
}) {
  function refreshDisplays() {
    live.displays = screen.getAllDisplays();
  }
  function displayForPet(b) {
    const shape = G.silhouette(live.hit, b);
    const body = { x: b.x + shape.x, y: b.y + shape.y, width: shape.width, height: shape.height };
    return (
      live.displays.find((d) => String(d.id) === live.state?.settings.displayId) ||
      G.displayForBounds(live.displays, body) ||
      screen.getDisplayMatching(b)
    );
  }
  function areaFor(b) {
    return displayForPet(b).workArea;
  }
  function place(b) {
    const area = areaFor(b),
      visible = G.silhouette(live.hit, b);
    return G.clampVisible(
      {
        ...b,
        ...(live.state?.settings.activityArea === 'bottom' && !live.headSeatVisual
          ? { y: area.y + area.height - visible.y - visible.height }
          : {}),
      },
      area,
      visible,
    );
  }
  function motionView(result, b = live.pet.getBounds()) {
    return {
      ...result,
      pose: live.edgePeek?.pose || live.headSeatVisual?.pose || result.pose,
      peek: live.edgePeek?.view(b) || null,
      viewport: G.viewport(b, areaFor(b)),
    };
  }
  function movePetRaw(x, y, floats = true) {
    const b = live.pet.getBounds(),
      size = G.sizeFor(live.state.settings.height, areaFor({ ...b, x, y }));
    live.pet.setBounds({ ...size, x: Math.round(x), y: Math.round(y) });
    if (floats) positionFloats();
  }
  function movePet(x, y) {
    if (live.worldRole) {
      live.worldRole.move({ x, y }, { source: live.drag?.active ? 'drag' : 'movement' });
      positionFloats();
      return;
    }
    movePetRaw(x, y);
  }
  function publishMotion(result) {
    result = { ...result, pose: compatiblePose(result.pose) };
    const signature = JSON.stringify({ ...result, speed: Math.round(result.speed) });
    if (signature !== live.lastMotion) {
      live.lastMotion = signature;
      live.pet.webContents.send('pet:motion', result);
      if (live.portraitPose !== result.pose) {
        live.portraitPose = result.pose;
        scheduleTouchLibrary();
        for (const w of [live.panel, live.sceneWindow])
          if (w && !w.isDestroyed()) w.webContents.send('pet:motion', result);
      }
      syncFloats();
    }
  }
  function remember() {
    if (live.pet && !live.pet.isDestroyed()) {
      const { x, y } =
        live.nativePeekBounds || (live.edgePeek ? place(live.edgePeek.restored()) : live.pet.getBounds());
      live.state.bounds = { x, y };
    }
  }
  function setAnchoredBounds(next) {
    const before = live.pet.getBounds();
    live.pet.setBounds(next);
    const actual = live.pet.getBounds();
    // Windows can snap a requested size to physical pixels at fractional DPI.
    const fixed = place({
      ...actual,
      x: next.x + (next.width - actual.width) / 2,
      y: next.y + next.height - actual.height,
    });
    if (actual.x !== fixed.x || actual.y !== fixed.y) movePet(fixed.x, fixed.y);
    if (live.worldRole && !live.worldRole.reconcile()) {
      live.pet.setBounds(before);
      live.resizeAnimation = null;
      notify(nativeUi(($) => $['native-notice-character-space']));
    }
  }
  function fitPet(animate = false) {
    const b = live.pet.getBounds();
    const area = areaFor(b);
    const size = G.sizeFor(live.state.settings.height, area);
    const to = place(G.anchoredResize(b, size, area, G.silhouette(live.hit, { ...b, ...size }), authorLocal(b).feet));
    if (animate) live.resizeAnimation = { from: b, to, start: clock() };
    else {
      live.resizeAnimation = null;
      setAnchoredBounds(to);
      live.mover.reset(live.pet.getBounds().x);
    }
    remember();
  }
  return {
    remember,
    areaFor,
    fitPet,
    motionView,
    place,
    movePet,
    publishMotion,
    setAnchoredBounds,
    movePetRaw,
    displayForPet,
    refreshDisplays,
  };
}
module.exports = { createWindowPlacement };
