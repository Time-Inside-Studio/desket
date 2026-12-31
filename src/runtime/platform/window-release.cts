type ReleasableWindow = {
  hide(): void;
  isDestroyed(): boolean;
  destroy(): void;
  webContents: { executeJavaScript(script: string): Promise<unknown> };
};

// Each window owner cancels the pending draft check on a new open request,
// including requests whose actual display is deferred by desktop visibility.
function createWindowRelease() {
  let revision = 0;
  return {
    cancel() { revision++; },
    async hide(window: ReleasableWindow) {
      const request = ++revision;
      window.hide();
      const idle = await window.webContents.executeJavaScript('window.__desketCanRelease?.() === true')
        .catch(() => false);
      if (idle === true && request === revision && !window.isDestroyed()) window.destroy();
    },
  };
}

export type WindowRelease = ReturnType<typeof createWindowRelease>;
module.exports = { createWindowRelease };
