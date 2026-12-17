interface RoleStartupState {
  settings: { autoSleep: boolean };
  history: unknown[];
  recoveryNotice?: string;
}

interface RoleStateContext {
  defaults(): RoleStartupState;
  load(file: string): RoleStartupState;
  normalize(state: RoleStartupState): RoleStartupState;
  startSession(state: RoleStartupState): RoleStartupState;
}

interface RoleStartupOptions {
  stateContext: RoleStateContext;
  stateFile: string;
  sharedSettings?: { state(state: RoleStartupState): RoleStartupState } | null;
  smoke?: boolean;
  persistentSmoke?: boolean;
  restored: string;
}

function initializeRoleState({ stateContext, stateFile, sharedSettings, smoke, persistentSmoke, restored }: RoleStartupOptions): RoleStartupState {
  const initial = smoke && !persistentSmoke
    ? stateContext.defaults()
    : stateContext.normalize(sharedSettings ? sharedSettings.state(stateContext.load(stateFile)) : stateContext.load(stateFile));
  const state = stateContext.startSession(initial);
  if (restored) state.recoveryNotice = restored;
  if (smoke) state.settings.autoSleep = false;
  return state;
}

function restoreRoleHistory(state: RoleStartupState, sessionStore: { historyForContext(): unknown[] }): void {
  state.history = sessionStore.historyForContext();
}

module.exports = { initializeRoleState, restoreRoleHistory };
