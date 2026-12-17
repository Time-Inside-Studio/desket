type DisconnectApp = {
  emit(event: string): unknown;
  quit(): void;
};

export function beginHostDisconnect(app: DisconnectApp, onTimeout: () => void, timeoutMs = 30_000) {
  const timer = setTimeout(onTimeout, timeoutMs);
  app.emit('desket:host-disconnected');
  app.quit();
  return () => clearTimeout(timer);
}
