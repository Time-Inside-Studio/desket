import { ipcRenderer } from 'desket-host';

export function observeRendererErrors(channel: string) {
  let reportedAt = 0;
  let suppressed = 0;
  function report(kind: 'script' | 'resource' | 'unhandled-rejection') {
    const now = Date.now();
    suppressed++;
    if (now - reportedAt < 10_000) return;
    ipcRenderer.send(channel, { kind, count: suppressed });
    reportedAt = now;
    suppressed = 0;
  }
  window.addEventListener(
    'error',
    (event) => report(typeof ErrorEvent !== 'undefined' && event instanceof ErrorEvent ? 'script' : 'resource'),
    true,
  );
  window.addEventListener('unhandledrejection', () => report('unhandled-rejection'));
}
