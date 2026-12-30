function registerToolbarCommands({
  roleLog,
  toolbarUI,
  replyInteraction,
  live,
  Menu,
  desktopMenu,
  handle,
  roleInteraction,
  doAction,
  openMini,
  openLongChat,
  hidePet,
  listen,
  openPanel,
}) {
  async function openPetMenu(event) {
    if (
      toolbarUI.menuOpen ||
      replyInteraction.exclusive() ||
      !live.pet ||
      live.pet.isDestroyed() ||
      !live.pet.isVisible()
    )
      return;
    if (event.sender !== live.pet.webContents && event.sender !== live.toolbarWindow?.webContents) return;
    const owner =
      event.sender === live.toolbarWindow?.webContents && live.toolbarWindow.isVisible()
        ? live.toolbarWindow
        : live.pet;
    toolbarUI.menuOpen = true;
    try {
      await Menu.buildFromTemplate(desktopMenu()).popup({ window: owner });
    } finally {
      toolbarUI.menuOpen = false;
      toolbarUI.collapse();
      if (live.wardrobeRequest) {
        const tab = live.wardrobeRequest;
        live.wardrobeRequest = null;
        setImmediate(() => {
          if (!live.quitting) void live.wardrobeController?.open(tab);
        });
      }
    }
  }
  handle('wardrobe:command', (event, input) => live.wardrobeController?.command(event.sender, input));
  handle('scene:wardrobe', async (event) => {
    const scene = live.sceneWindow, controller = live.wardrobeController;
    if (!scene || event.sender !== scene.webContents || !live.sceneSession || !controller || live.suspended ||
        !scene.isVisible() || scene.isMinimized()) return false;
    await controller.open('outfit');
    return live.sceneWindow === scene && !!controller.window()?.isVisible();
  });
  handle('toolbar:command', (event, command) => {
    if (event.sender !== live.toolbarWindow?.webContents) return;
    const blocked = !live.toolbarWindow.isVisible() ? 'hidden' : live.quitting ? 'quitting' : live.suspended ? 'suspended'
      : live.state.settings.focusMode ? 'focus-mode' : live.state.settings.clickThrough ? 'click-through' : '';
    if (command === 'chat') {
      const reason = blocked || (!toolbarUI.expanded ? 'collapsed' : replyInteraction.exclusive() ? 'exclusive' : 'accepted');
      roleLog?.event('quick-chat.toolbar', { module: 'interaction', category: 'action',
        status: reason === 'accepted' ? 'started' : 'rejected', details: { reason } });
    }
    if (blocked) return;
    if (command === 'menu') return openPetMenu(event);
    if (command === 'toggle' || command === 'collapse') return toolbarUI.command(command);
    if (!toolbarUI.expanded || replyInteraction.exclusive()) return;
    switch (command) {
      case 'feed':
      case 'rest':
        if (!roleInteraction.enabled) return;
        toolbarUI.collapse();
        return doAction(command);
      case 'chat':
        try { openMini(); } catch (error) {
          roleLog?.event('quick-chat.open.failed', { module: 'interaction', category: 'error', level: 'error', status: 'failed', error });
          throw error;
        }
        return toolbarUI.collapse();
      case 'longChat':
        toolbarUI.collapse();
        return openLongChat?.();
      case 'wardrobe':
        toolbarUI.collapse();
        if (live.wardrobeController) return live.wardrobeController.open('outfit');
        return openPetMenu(event);
      case 'journal':
        toolbarUI.collapse();
        return openPanel('companion');
      case 'hide':
        toolbarUI.collapse();
        return hidePet();
    }
  });
  listen('panel:open', (_e, tab) => openPanel(tab));
  listen('pet:menu', openPetMenu);
}
module.exports = { registerToolbarCommands };
