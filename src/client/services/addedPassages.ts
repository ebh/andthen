import type { AddedPassage } from "../logic/withPassageAdded";

const listeners = new Set<(added: AddedPassage) => void>();

/** Tells the story's page about a passage the server has accepted, before the story loads again. */
export function tellPassageAdded(added: AddedPassage): void {
  for (const listener of listeners) {
    listener(added);
  }
}

export function onPassageAdded(listener: (added: AddedPassage) => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}
