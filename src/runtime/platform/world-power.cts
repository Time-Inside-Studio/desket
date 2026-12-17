type PowerEvents = Pick<import('node:events').EventEmitter, 'on' | 'removeListener'>;
type World = { pause(): void; resume(): void; close(): void };

function bindWorldPower(app: { once(event: 'will-quit', listener: () => void): void; whenReady(): Promise<unknown> }, monitor: PowerEvents, world: World) {
  let closed = false;
  let resumeTimer: NodeJS.Timeout | undefined;
  const paused = new Set<string>();

  function update(reason: string, active: boolean) {
    if (closed) return;
    clearTimeout(resumeTimer);
    if (active) {
      if (!paused.size) world.pause();
      paused.add(reason);
    } else {
      paused.delete(reason);
      if (!paused.size) resumeTimer = setTimeout(() => world.resume(), 80);
    }
  }

  const listeners = {
    suspend: () => update('sleep', true),
    resume: () => update('sleep', false),
    'lock-screen': () => update('lock', true),
    'unlock-screen': () => update('lock', false),
  };
  app.once('will-quit', () => {
    closed = true;
    clearTimeout(resumeTimer);
    for (const [event, listener] of Object.entries(listeners)) monitor.removeListener(event, listener);
    world.close();
  });
  return app.whenReady().then(() => {
    if (!closed) for (const [event, listener] of Object.entries(listeners)) monitor.on(event, listener);
  });
}

module.exports = { bindWorldPower };
