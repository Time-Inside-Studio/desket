function createIpc({ pathToFileURL, rendererPage, live, owned, roleIPC, ipcMain }) {
  const webPages = ['panel.html', 'scene.html', 'mini.html', 'speech.html', 'long-chat.html', 'bath.html'];
  const allowed = new Set(webPages.map((f) => pathToFileURL(rendererPage(f)).href));

  function trusted(event) {
    if (live.quitting) return false;
    try {
      if (event.sender.isDestroyed() || event.senderFrame !== event.sender.mainFrame) return false;
      if (
        event.sender === live.wardrobeController?.window()?.webContents &&
        live.wardrobeController.window().nativeWardrobe
      )
        return true;
      if (
        (event.sender === live.pet?.webContents && live.pet.nativeFrames) ||
        (event.sender === live.toolbarWindow?.webContents && live.toolbarWindow.nativeToolbar) ||
        (event.sender === live.mini?.webContents && live.mini.nativeConversation === 'composer') ||
        (event.sender === live.speechWindow?.webContents && live.speechWindow.nativeConversation === 'speech')
      )
        return true;
      return allowed.has(event.senderFrame?.url?.split('#')[0]);
    } catch {
      return false;
    }
  }
  function fromPet(event) {
    return !!live.pet && !live.pet.isDestroyed() && event.sender === live.pet.webContents;
  }
  function handle(name, fn) {
    const handler = (e, ...args) => {
      if (!trusted(e) || (e.sender === live.wardrobeController?.window()?.webContents && name !== 'wardrobe:command'))
        throw new Error('无效窗口');
      if (
        [
          'chat:send',
          'appearance:manual',
          'appearance:normal',
          'pet:action',
          'pet:part',
          'pet:touch',
          'story:run',
        ].includes(name)
      )
        live.worldRole?.interrupt('用户操作');
      return owned
        ? owned.run(() => require('./platform/request-budget.cjs').foreground(() => fn(e, ...args)))
        : fn(e, ...args);
    };
    if (owned) owned.handle(roleIPC, name, handler);
    else ipcMain.handle(name, handler);
  }
  function listen(name, fn) {
    const handler = (e, ...args) => {
      if (trusted(e) && e.sender !== live.wardrobeController?.window()?.webContents) {
        if (owned) owned.run(() => fn(e, ...args)).catch(() => {});
        else fn(e, ...args);
      }
    };
    if (owned) owned.listen(roleIPC, name, handler);
    else ipcMain.on(name, handler);
  }
  return { handle, listen, fromPet };
}
module.exports = { createIpc };
