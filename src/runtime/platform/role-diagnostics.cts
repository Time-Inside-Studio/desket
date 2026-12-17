type ModelPrice = import('../../shared/contracts/model-log').ModelPrice;
type ModelLogLevel = import('../../shared/contracts/model-log').ModelLogLevel;
type RoleDiagnostics = {
  handle(name: string, handler: (event: { sender: unknown }, command?: unknown, input?: unknown) => unknown): void;
  panelSender(): unknown;
  version(): string;
  about(version: string): unknown;
  logs: {
    view(): unknown;
    setPrice(input: ModelPrice): unknown;
    setLevel(level: ModelLogLevel): unknown;
    clear(): unknown;
    export(ids: string[]): string;
  };
  writeClipboard(text: string): void;
  translate(selector: (catalog: Record<string, string>) => string): string;
};

const modelLogContract: typeof import('../../shared/contracts/model-log') = require('./model-log-contract.cjs');

function registerRoleDiagnostics({ handle, panelSender, version, about, logs, writeClipboard, translate }: RoleDiagnostics) {
  let aboutInfo: unknown;
  const checkPanel = (event: { sender: unknown }) => {
    const sender = panelSender();
    if (!sender || event.sender !== sender) throw Error('Invalid panel window');
  };
  handle('app:about', event => {
    checkPanel(event);
    try { return aboutInfo ||= about(version()); }
    catch { return { error: translate($ => $['native-about-unavailable']) }; }
  });
  handle('model-log:run', (event, command, input) => {
    checkPanel(event);
    if (!modelLogContract.isModelLogRequest(command, input)) {
      return { code: 'model-log-invalid-request', error: translate($ => $['native-invalid-model-log-request']) };
    }
    try {
      if (command === 'view') return logs.view();
      if (command === 'price') return logs.setPrice(input as ModelPrice);
      if (command === 'level') return logs.setLevel(input as ModelLogLevel);
      if (command === 'clear') return logs.clear();
      if (command === 'copy') { writeClipboard(logs.export(input as string[])); return { ok: true }; }
    } catch (error) {
      return { error: error instanceof Error ? error.message : translate($ => $['native-invalid-model-log-request']) };
    }
  });
}

module.exports = { registerRoleDiagnostics };
