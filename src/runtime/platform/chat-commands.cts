type ChatCreateInput = import('../../shared/contracts/chat-session').SessionCreateInput;
type ChatUpdateFields = import('../../shared/contracts/chat-session').SessionUpdateFields;
const chatContract: typeof import('../../shared/contracts/chat-session') = require('./chat-session-contract.cjs');

type ChatStore = {
  list(): object;
  create(input: ChatCreateInput): { id: string };
  switchTo(id: string): { id: string };
  update(id: string, patch: ChatUpdateFields): unknown;
  remove(id: string): unknown;
  active(): { id: string };
  readMessages(id?: string): unknown[];
  historyForContext(id?: string, turns?: number, storyKey?: string): unknown[];
};
type ChatCommands = {
  currentStory?(): { choices: { key: string; label: string }[] } | null;
  handle(name: string, handler: (event: { sender: unknown }, input?: unknown) => unknown): void;
  store(): ChatStore;
  readRows(): unknown[];
  revision(): number;
  windowSender(): unknown;
  cancelPending(): void;
  clearSessionMemories?(id: string, removeSaved: boolean): void;
  setRows(rows: unknown[]): void;
  setHistory(history: unknown[]): void;
  advanceRevision(): number;
  broadcast(): void;
  onSessionUsed?(id: string): unknown;
  onContextChanged?(id: string): void;
  activeSession?(): unknown;
  activeSessionMode?(): 'last-used' | 'manual';
  setActiveSession?(id: string | null, mode: 'last-used' | 'manual'): unknown;
  botSession?(): { id: string | null; mode: 'last-used' | 'manual' } | undefined;
  setBotSession?(id: string | null, mode: 'last-used' | 'manual'): unknown;
};

function registerChatCommands(options: ChatCommands) {
  const { handle, store, readRows, revision, windowSender, cancelPending, setRows, setHistory, advanceRevision, broadcast } = options;
  function listSessions() {
    const current = store();
    const list = current.list() as {activeSessionId?:string; sessions?:{id:string;storyKey?:string}[]};
    const session = list.sessions?.find(row => row.id === list.activeSessionId);
    // Count eligible history only. Never send its content as sidebar metadata.
    const contextMessages = session ? current.historyForContext(session.id, 12, session.storyKey).length : undefined;
    const activeMessageSessionId = options.activeSession?.();
    const activeFields = activeMessageSessionId === undefined
      ? {}
      : { activeMessageSessionId, ...(options.activeSessionMode ? { activeMessageSessionMode: options.activeSessionMode() } : {}) };
    const bot = options.botSession?.();
    const summary = {
      ...list, ...activeFields,
      ...(contextMessages === undefined ? {} : { contextMessages }),
      ...(bot && { botSessionId: bot.id, botSessionMode: bot.mode, botAvailable: true }),
    };
    try {
      const story = options.currentStory?.();
      if (story) return { ...summary, storyChoices: story.choices };
    } catch {
      return { ...summary, storyError: true };
    }
    return summary;
  }
  handle('long-chat:session', event => {
    if (!windowSender() || event.sender !== windowSender()) throw Error('无效窗口');
    return { rows: readRows(), revision: revision(), sessions: listSessions() };
  });
  handle('session:list', listSessions);
  function setTarget(input: unknown, set: ChatCommands['setActiveSession']) {
    if (!set) throw Error('chat-invalid-request');
    const current = store();
    const request = (input && typeof input === 'object' ? input : {}) as { id?: string | null; mode?: string };
    if (request.mode !== undefined && request.mode !== 'manual' && request.mode !== 'last-used') throw Error('chat-invalid-request');
    if (request.mode === 'last-used' || (request.mode === undefined && request.id === null)) {
      const id = current.active().id;
      set(id, 'last-used');
    } else {
      if (!chatContract.isSessionId(request.id)) throw Error('chat-invalid-request');
      if (!(current.list() as { sessions?: { id: string }[] }).sessions?.some(row => row.id === request.id)) throw Error('chat-invalid-request');
      set(request.id, 'manual');
    }
    broadcast();
  }
  handle('session:active', (_event, input) => {
    setTarget(input, options.setActiveSession);
    return options.activeSession?.() || null;
  });
  handle('session:bot', (_event, input) => {
    if (!options.botSession?.()) throw Error('chat-invalid-request');
    setTarget(input, options.setBotSession);
    return options.botSession()?.id || null;
  });
  handle('session:story', (_event, input) => {
    const current = store();
    const { id, key } = (input ?? {}) as { id?: string; key?: string | null };
    if (!id || current.active().id !== id || (key !== null && !options.currentStory?.()?.choices.some(row => row.key === key))) {
      throw Error('chat-invalid-story');
    }
    cancelPending();
    options.onContextChanged?.(id);
    current.update(id, { storyKey: key });
    advanceRevision();
    broadcast();
    return listSessions();
  });
  handle('session:create', (_event, input = {}) => {
    if (!chatContract.isSessionCreateInput(input)) throw Error('chat-invalid-request');
    cancelPending();
    const current = store(), active = current.create(input);
    options.onSessionUsed?.(active.id);
    setRows([]);
    setHistory([]);
    advanceRevision();
    broadcast();
    return { active, list: listSessions() };
  });
  handle('session:switch', (_event, input) => {
    if (!chatContract.isSessionId(input)) throw Error('chat-invalid-request');
    cancelPending();
    const current = store(), active = current.switchTo(input), rows = current.readMessages(active.id);
    options.onSessionUsed?.(active.id);
    setRows(rows);
    setHistory(current.historyForContext(active.id, 12));
    const nextRevision = advanceRevision();
    broadcast();
    return { active, list: listSessions(), rows, revision: nextRevision };
  });
  handle('session:update', (_event, input = {}) => {
    if (!chatContract.isSessionUpdateInput(input)) throw Error('chat-invalid-request');
    const { id, patch, ...fields } = input, current = store();
    const changes = patch ?? fields;
    if (changes.memoryPolicy) {
      cancelPending();
      options.onContextChanged?.(id);
      if (changes.memoryPolicy === 'isolated') options.clearSessionMemories?.(id, false);
    }
    const active = current.update(id, changes);
    broadcast();
    return { active, list: listSessions() };
  });
  handle('session:delete', (_event, input) => {
    const request = input as {id?: string; forget?: boolean};
    const id = typeof input === 'string' ? input : request?.id;
    if (!chatContract.isSessionId(id)) throw Error('chat-invalid-request');
    cancelPending();
    const current = store();
    if (options.clearSessionMemories) {
      const list = current.list() as {sessions: {id:string}[]};
      if (list.sessions.length < 2 || !list.sessions.some(session => session.id === id)) throw Error('chat-invalid-request');
      options.clearSessionMemories(id, request?.forget === true);
    }
    current.remove(id);
    const active = current.active(), rows = current.readMessages(active.id);
    options.onSessionUsed?.(active.id);
    const list = listSessions();
    setRows(rows);
    setHistory(current.historyForContext(active.id, 12));
    const nextRevision = advanceRevision();
    broadcast();
    return { active, list, rows, revision: nextRevision };
  });
}

module.exports = { registerChatCommands };
