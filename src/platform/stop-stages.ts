type StopStage = () => unknown | PromiseLike<unknown>;

// Keep the cursor on a failed stage so a retry resumes without overlapping work.
export function createStopStages(stages: StopStage[]): () => Promise<void> {
  let next = 0;
  let pending: Promise<void> | null = null;

  return function resume() {
    if (!pending) {
      pending = (async () => {
        while (next < stages.length) {
          await stages[next]();
          next++;
        }
      })().finally(() => {
        pending = null;
      });
    }
    return pending;
  };
}
