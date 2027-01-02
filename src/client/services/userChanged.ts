import { dropKeptValues } from "./keptValue";

/**
 * Says that this device has become another user without a sign-in, as a handover makes it, to
 * whatever shows something of the one before.
 */

const listeners = new Set<() => void>();

export function onUserChanged(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function tellUserChanged(): void {
  dropKeptValues();
  for (const listener of listeners) {
    listener();
  }
}
