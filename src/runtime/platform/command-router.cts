type PlatformChannel = Exclude<import('../../shared/contracts/platform-command').PlatformChannel, 'platform:diagnostics'>;
type PlatformInput = import('../../shared/contracts/platform-command').PlatformCommandInput;
type Ticket = ReturnType<ReturnType<typeof import('../../platform/activity-gate').createActivityGate>['enter']>;
type Selector = (catalog: Record<string, string>) => string;
type RouterHandler = (event: unknown, command: string, input: PlatformInput, ticket: Ticket) => unknown;
type Diagnostics = {
  event(name: string, details: Record<string, unknown>): unknown;
  operation(module: string, command: string, task: () => Promise<unknown>, scope: Record<string, unknown>): Promise<unknown>;
  context(): { traceId?: string };
};
type RouterOptions = {
  app: { once(name: string, handler: () => void): unknown };
  ipcMain: {
    handle(channel: string, handler: (event: unknown, command: unknown, input?: unknown) => Promise<unknown>): unknown;
    removeHandler(channel: string): unknown;
  };
  trusted(event: unknown): boolean;
  fromEditor(event: unknown): boolean;
  startupCore: Promise<unknown>;
  startupServices: Promise<unknown>;
  activity: { enter(options: { read: boolean; form: boolean }): Ticket };
  diagnostics?: Diagnostics;
  translate(selector: Selector): string;
  stopChatText(): void;
};

const platformContract: typeof import('../../shared/contracts/platform-command') = require('./platform-command-contract.cjs');
const nativeMessages: {
  translateErrorResult(result: unknown, translate: (selector: Selector) => string): unknown;
  translateKnownMessage(message: string, translate: (selector: Selector) => string): string;
} = require('./native-dialog-i18n.cjs');

const formCommands = new Set(['confirm', 'unsaved', 'defaults', 'appearance-mode', 'quick-menu', 'chat-assist-defaults', 'general-save', 'shortcut-save', 'background-import', 'connection-save', 'api-save', 'extensions-save', 'role-save', 'pet-size', 'worldbook-save', 'collection-book-save']);
const reads = new Set(['ui', 'plugins', 'view', 'portrait', 'theme', 'collection-theme', 'immersive-background', 'scenario-backdrop', 'open-external', 'inspect-settings-probe', 'quit', 'status', 'pocket-status', 'qq-scan-status', 'model-usage', 'guide-chat-status']);
const graphReads = new Set(['initialize', 'group', 'view', 'canon-page', 'evidence']);
const passiveCommands = new Set(['view', 'ui', 'status', 'portrait', 'theme', 'collection-theme', 'immersive-background', 'scenario-backdrop', 'open-external', 'inspect-settings-probe', 'ack', 'visibility', 'initialize', 'group', 'canon-page', 'evidence', 'diagnostic-log', 'pocket-status', 'qq-scan-status', 'model-usage', 'guide-chat-status']);
const diagnosticModules: Record<PlatformChannel, string> = {
  'platform:library': 'instance', 'platform:packages': 'package', 'platform:settings': 'settings',
  'platform:chat': 'chat', 'platform:archive': 'storage', 'platform:graph': 'graph',
};

function createPlatformCommandRouter(options: RouterOptions) {
  const { app, ipcMain, trusted, fromEditor, startupCore, startupServices, activity, diagnostics, translate, stopChatText } = options;
  const channels = new Set<PlatformChannel>();
  const traces = new Map<string, { traceId: string | undefined; expires: number }>();
  let closed = false;
  const stopped = () => ({ code: 'platform-stopping', error: translate($ => $['native-platform-stopping']) });

  function bind(channel: PlatformChannel, handler: RouterHandler) {
    ipcMain.handle(channel, async (event, command, request) => {
      const editing = channel === 'platform:packages' && typeof command === 'string' && command.startsWith('character-editor:');
      if (editing ? !fromEditor(event) : !trusted(event)) return { error: translate($ => $['native-use-platform-management-window-action']) };
      if (closed) return stopped();
      if (!platformContract.isPlatformCommand(command, request) || typeof command !== 'string') {
        return { code: 'platform-invalid-request', error: translate($ => $['native-invalid-platform-request']) };
      }
      const input = request ?? {};
      try { await (channel === 'platform:library' && command === 'view' ? startupCore : startupServices); }
      catch (error) {
        if (closed) return stopped();
        const message = error && typeof error === 'object' && 'message' in error ? error.message : undefined;
        return { error: typeof message === 'string' && message || translate($ => $['native-error-platform-operation-failed']) };
      }
      if (closed) return stopped();
      if (channel === 'platform:chat' && command === 'visibility' && input.visible === false) {
        stopChatText();
        return { ok: true };
      }
      const readingGuide = (command === 'operation-guide' || command === 'character-editor:guide') && input.action === 'read';
      const updateStatus = channel === 'platform:library' && command === 'app-update' && input.action === 'status';
      const execute = async () => {
        let ticket: Ticket | undefined;
        try {
          if (closed) return stopped();
          ticket = activity.enter({
            read: updateStatus || readingGuide || reads.has(command) || channel === 'platform:graph' && graphReads.has(command) || channel === 'platform:chat' && command === 'ack',
            form: channel === 'platform:settings' && formCommands.has(command) || channel === 'platform:graph' && command === 'write',
          });
          return nativeMessages.translateErrorResult(await handler(event, command, input, ticket), translate);
        } catch (error) {
          diagnostics?.event('operation.exception', { module: diagnosticModules[channel], category: 'error', level: 'error', status: 'failed', details: { command }, error });
          const details = error && typeof error === 'object' ? error as { message?: unknown; code?: unknown; details?: unknown } : {};
          return { error: typeof details.message === 'string' && details.message
            ? nativeMessages.translateKnownMessage(details.message, translate) : translate($ => $['native-error-platform-operation-failed']),
            ...(details.code ? { code: details.code, details: details.details } : {}) };
        } finally { ticket?.close(); }
      };
      if (!diagnostics || updateStatus || readingGuide || passiveCommands.has(command)) return execute();
      const token = typeof input.token === 'string' ? input.token : undefined;
      const remembered = channel === 'platform:packages' && command === 'install' && token ? traces.get(token) : undefined;
      if (remembered && remembered.expires < Date.now()) traces.delete(token!);
      const scope = { characterId: input.characterId, instanceId: input.instanceId, packageVersion: input.version,
        ...(remembered && remembered.expires >= Date.now() ? { traceId: remembered.traceId } : {}) };
      return diagnostics.operation(diagnosticModules[channel], command, async () => {
        const result = await execute();
        if (channel === 'platform:packages' && command === 'preview' && result && typeof result === 'object' && 'token' in result && typeof result.token === 'string') {
          if (traces.size >= 64) traces.delete(traces.keys().next().value!);
          traces.set(result.token, { traceId: diagnostics.context().traceId, expires: Date.now() + 600000 });
        }
        if (channel === 'platform:packages' && command === 'install' && token) traces.delete(token);
        return result;
      }, scope);
    });
    channels.add(channel);
  }

  app.once('will-quit', () => {
    closed = true;
    for (const channel of channels) ipcMain.removeHandler(channel);
    channels.clear();
    traces.clear();
  });
  return { bind };
}

module.exports = { createPlatformCommandRouter };
