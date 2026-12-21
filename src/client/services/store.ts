/** State that lives outside React, in the shape `useSyncExternalStore` reads. */
export interface Store<Value> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => Value;
}

export interface WritableStore<Value> extends Store<Value> {
  update: (change: (previous: Value) => Value) => void;
}

/**
 * Holds one value and tells its subscribers when it changes. `start` runs when the first one
 * subscribes, such as when a page mounts, and the function it returns runs when the last one
 * leaves. A store that gains a subscriber again starts again.
 */
export function createStore<Value>(
  initial: Value,
  start: () => () => void = () => () => undefined,
): WritableStore<Value> {
  const listeners = new Set<() => void>();
  let value = initial;
  let stop: (() => void) | null = null;

  return {
    subscribe(listener) {
      // Wrapped, so one function subscribed twice counts as two subscribers.
      const entry = (): void => {
        listener();
      };
      listeners.add(entry);
      stop ??= start();

      return () => {
        listeners.delete(entry);
        if (listeners.size === 0) {
          stop?.();
          stop = null;
        }
      };
    },
    getSnapshot: () => value,
    update(change) {
      const next = change(value);
      if (Object.is(next, value)) {
        return;
      }

      value = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}
