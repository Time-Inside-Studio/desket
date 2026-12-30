type StartupWindow = {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  webContents: { isDestroyed(): boolean; executeJavaScript(expression: string): Promise<unknown> };
};

type WaitOptions = {
  visible?: boolean;
  timeoutMs?: number;
  now?: () => number;
  delay?: (ms: number) => Promise<unknown>;
};

export async function waitForWindow(
  window: StartupWindow,
  expression: string,
  {
    visible = true,
    timeoutMs = 15000,
    now = Date.now,
    delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }: WaitOptions = {},
) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
      throw Object.assign(Error('启动窗口已关闭'), { code: 'update-start-window-closed' });
    }
    if (
      (!visible || (window.isVisible() && !window.isMinimized())) &&
      (await window.webContents.executeJavaScript(expression))
    )
      return;
    await delay(50);
  }
  throw Object.assign(Error('启动窗口尚未就绪'), { code: 'update-start-window-timeout' });
}

export async function ready(
  client?: { request: (action: string) => Promise<unknown> } | null,
  platform?: StartupWindow,
  creative?: StartupWindow,
) {
  if (!client) return;
  if (creative) {
    await waitForWindow(platform, 'window.__platformReady === true', { visible: false });
    await waitForWindow(creative, 'window.__creativeReady === true');
  } else await waitForWindow(platform, 'window.__platformReady === true');
  await client.request('startup-ready');
}
