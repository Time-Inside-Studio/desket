type ChatCreateInput = import('../../shared/contracts/chat-session').SessionCreateInput;
type ChatUpdateFields = import('../../shared/contracts/chat-session').SessionUpdateFields;
const chatContract: typeof import('../../shared/contracts/chat-session') = require('./chat-session-contract.cjs');

type ChatStore = {
  list(): unknown;
  create(input: ChatCreateInput): unknown;
  switchTo(id: string): { id: string };
  update(id: string, patch: ChatUpdateFields): unknown;
  remove(id: string): unknown;
  active(): { id: string };
  readMessages(id?: string): unknown[];
  historyForContext(id?: string, turns?: number): unknown[];
};
type ChatCommands = {
  handle(name: string, handler: (event: { sender: unknown }, input?: unknown) => unknown): void;
  store(): ChatStore;
  readRows(): unknown[];
  revision(): number;
  windowSender(): unknown;
  cancelPending(): void;
  setRows(rows: unknown[]): void;
  setHistory(history: unknown[]): void;
  advanceRevision(): number;
  broadcast(): void;
};

function registerChatCommands(options: ChatCommands) {
  const { handle, store, readRows, revision, windowSender, cancelPending, setRows, setHistory, advanceRevision, broadcast } = options;
  handle('long-chat:session', event => {
    if (!windowSender() || event.sender !== windowSender()) throw Error('无效窗口');
    return { rows: readRows(), revision: revision(), sessions: store().list() };
  });
  handle('session:list', () => store().list());
  handle('session:create', (_event, input = {}) => {
    if (!chatContract.isSessionCreateInput(input)) throw Error('chat-invalid-request');
    cancelPending();
    const current = store(), active = current.create(input);
    setRows([]);
    setHistory([]);
    advanceRevision();
    broadcast();
    return { active, list: current.list() };
  });
  handle('session:switch', (_event, input) => {
    if (!chatContract.isSessionId(input)) throw Error('chat-invalid-request');
    cancelPending();
    const current = store(), active = current.switchTo(input), rows = current.readMessages(active.id);
    setRows(rows);
    setHistory(current.historyForContext(active.id, 12));
    const nextRevision = advanceRevision();
    broadcast();
    return { active, list: current.list(), rows, revision: nextRevision };
  });
  handle('session:update', (_event, input = {}) => {
    if (!chatContract.isSessionUpdateInput(input)) throw Error('chat-invalid-request');
    const { id, patch, ...fields } = input, current = store();
    const active = current.update(id, patch ?? fields);
    broadcast();
    return { active, list: current.list() };
  });
  handle('session:delete', (_event, input) => {
    if (!chatContract.isSessionId(input)) throw Error('chat-invalid-request');
    cancelPending();
    const current = store(), list = current.remove(input), active = current.active(), rows = current.readMessages(active.id);
    setRows(rows);
    setHistory(current.historyForContext(active.id, 12));
    const nextRevision = advanceRevision();
    broadcast();
    return { active, list, rows, revision: nextRevision };
  });
}

module.exports = { registerChatCommands };
