import { onSessionChange } from "./sessionToken";

/**
 * What a page last showed, kept while another page is open. A browser takes the home page away when
 * a story opens, so without it every way back would start from an empty page.
 */
export interface KeptValue<Value> {
  get: () => Value | null;
  keep: (value: Value) => void;
  drop: () => void;
}

const drops = new Set<() => void>();

const dropListeners = new Set<() => void>();

let timesDropped = 0;

// What is kept was one user's to see.
onSessionChange(dropAll);

/**
 * Drops all that is kept, as a session that starts or ends does. Call it on hearing the server refuse
 * a session, as this browser may still hold that one.
 */
export function dropKeptValues(): void {
  dropAll();
  for (const listener of dropListeners) {
    listener();
  }
}

/**
 * Calls `listener` when `dropKeptValues` is called, for a page that still shows what was dropped, such
 * as the home page under a story in the store apps. `onSessionEnd` tells of a session that ends.
 */
export function onKeptValuesDropped(listener: () => void): () => void {
  dropListeners.add(listener);

  return () => {
    dropListeners.delete(listener);
  };
}

/** Returns a check that stays true until all that is kept is next dropped. */
export function watchForDrop(): () => boolean {
  const before = timesDropped;

  return () => timesDropped === before;
}

function dropAll(): void {
  timesDropped += 1;
  for (const drop of drops) {
    drop();
  }
}

export function createKeptValue<Value>(): KeptValue<Value> {
  let kept: Value | null = null;
  const drop = (): void => {
    kept = null;
  };
  drops.add(drop);

  return {
    get: () => kept,
    keep: (value) => {
      kept = value;
    },
    drop,
  };
}
