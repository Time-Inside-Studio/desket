function createWindowSecurity({ owned, roleRoutes, live, platformHost, lifecycle, setRenderActivity, raiseFloats }) {
  function secureWindow(w) {
    owned?.window(w);
    roleRoutes?.window(w);
    // Media events can arrive while BrowserWindow is being destroyed. Never
    // resolve its webContents again from a teardown callback.
    const contents = w.webContents,
      contentsId = contents.id;
    w.on('page-title-updated', (event) => event.preventDefault());

    contents.on('media-started-playing', () => {
      if (!contents.isDestroyed()) roleRoutes?.muteExcept(contentsId);
    });
    contents.on('media-paused', () => roleRoutes?.audioEnded(contentsId));
    contents.on('render-process-gone', () => {
      if (!live.quitting) void platformHost?.stopInstance(lifecycle.context.instance.instanceId);
    });
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (e) => e.preventDefault());
    contents.session.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
    for (const event of ['show', 'hide', 'minimize', 'restore']) w.on(event, setRenderActivity);
    w.on('focus', () => {
      if (w === live.pet || w === live.panel || w === live.sceneWindow) raiseFloats();
    });
  }
  return { secureWindow };
}
module.exports = { createWindowSecurity };
