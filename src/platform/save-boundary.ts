type SaveOperation = () => unknown | PromiseLike<unknown>;
type SaveBoundaryOptions = {
  state: (options: { closing: boolean }) => unknown | PromiseLike<unknown>;
  logs: SaveOperation;
  journal: SaveOperation;
};

export function createSaveBoundary({ state, logs, journal }: SaveBoundaryOptions) {
  let next = 0;
  let pending: Promise<void> | null = null;

  async function backup(groups: string[]) {
    if (groups.includes('state')) await state({ closing: false });
    if (groups.includes('journal')) await journal();
  }

  function close({ commit }: { commit: (operation: SaveOperation) => unknown | PromiseLike<unknown> }) {
    if (!pending) {
      pending = (async () => {
        const stages = [
          () => commit(() => state({ closing: true })),
          () => commit(logs),
          async () => {
            await journal();
            commit(() => {});
          },
        ];
        while (next < stages.length) {
          await stages[next]();
          next++;
        }
      })().finally(() => {
        pending = null;
      });
    }
    return pending;
  }
  return Object.freeze({ backup, close });
}
