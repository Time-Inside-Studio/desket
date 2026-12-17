function registerToolbarCommands({
  toolbarUI,
  replyInteraction,
  live,
  Menu,
  desktopMenu,
  handle,
  roleInteraction,
  doAction,
  openMini,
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
  handle('toolbar:command', (event, command) => {
    if (
      event.sender !== live.toolbarWindow?.webContents ||
      !live.toolbarWindow.isVisible() ||
      live.quitting ||
      live.suspended ||
      live.state.settings.focusMode ||
      live.state.settings.clickThrough
    )
      return;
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
        openMini();
        return toolbarUI.collapse();
      case 'hide':
        toolbarUI.collapse();
        return hidePet();
    }
  });
  listen('panel:open', (_e, tab) => openPanel(tab));
  listen('pet:menu', openPetMenu);
}
module.exports = { registerToolbarCommands };
