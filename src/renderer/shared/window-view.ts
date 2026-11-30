import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export function createWindowView<T>(initial: T) {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }
  const read = () => snapshot;
  function publish(next: T) {
    snapshot = next;
    for (const listener of listeners) listener();
  }
  return {
    useSnapshot: (): T => useSyncExternalStore(subscribe, read),
    read,
    publish,
    // Native select and scroll controllers sometimes need the updated layout in the same event.
    publishSync: (next: T) => flushSync(() => publish(next)),
  };
}
