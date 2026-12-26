/** Says that the user's data has been deleted, to whatever holds some of it on this device. */

const listeners = new Set<() => void>();

export function onDataDeleted(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function tellDataDeleted(): void {
  for (const listener of listeners) {
    listener();
  }
}
