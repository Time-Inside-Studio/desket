type Activity = { abort: AbortController; done: Promise<void> };

export function createActivityGate({ timeoutMs = 20000 } = {}) {
  const active = new Set<Activity>();
  let mode: 'open' | 'frozen' | 'forms' = 'open';
  let epoch = 0;

  function enter({ form = false, read = false } = {}) {
    if (!read && (mode === 'frozen' || (mode === 'forms' && !form))) {
      throw Error('平台正在准备退出，请完成或重试当前退出操作。');
    }
    const abort = new AbortController();
    const generation = epoch;
    let finish: () => void;
    let closed = false;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const item = { abort, done };
    if (!read) active.add(item);
    return Object.freeze({
      signal: abort.signal,
      check() {
        if (abort.signal.aborted || generation !== epoch) throw Error('操作已因退出而取消，未提交后续变更。');
      },
      close() {
        if (closed) return;
        closed = true;
        active.delete(item);
        finish();
      },
    });
  }

  function freeze() {
    mode = 'frozen';
    epoch++;
    for (const item of active) item.abort.abort();
  }

  async function drain() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all([...active].map((item) => item.done)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('平台仍有未完成的操作，请结束打开的对话框后重试退出。')), timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    enter,
    freeze,
    drain,
    forms() {
      mode = 'forms';
    },
    open() {
      epoch++;
      mode = 'open';
    },
    view: () => ({ mode, pending: active.size }),
  });
}
