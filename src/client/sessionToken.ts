export interface SessionSource {
  /** Whether Clerk has finished loading and so knows if anyone is signed in. */
  isLoaded: boolean;
  /** Whether someone is signed in. Meaningful once `isLoaded`. */
  isSignedIn: boolean | undefined;
  /** Clerk's `getToken`: the signed-in session's token, or null when signed out. */
  getToken: (options?: { skipCache?: boolean }) => Promise<string | null>;
}

// Long enough for a slow clerk-js download, short enough that a blocked or down Clerk delays an
// anonymous reader's first request by a few seconds and no more.
export const SIGN_IN_STATE_WAIT_MS = 3000;

let source: SessionSource | null = null;
let gaveUpWaiting = false;
const waiting = new Set<() => void>();
const signedInListeners = new Set<() => void>();
const loadedListeners = new Set<() => void>();

/** Called by the component inside `ClerkProvider` each time Clerk's auth state changes. */
export function setSessionSource(next: SessionSource | null): void {
  const previous = source;
  source = next;
  if (next?.isLoaded === true && previous?.isLoaded !== true) {
    for (const listener of loadedListeners) {
      listener();
    }
  }
  if (becameSignedIn(previous, next)) {
    for (const listener of signedInListeners) {
      listener();
    }
  }
  if (source?.isLoaded === true) {
    for (const wake of waiting) {
      wake();
    }
  }
}

/**
 * Calls `listener` when requests may start going out as a signed-in user after going out
 * anonymous: someone signs in while the page is open, or Clerk finishes loading signed in after
 * the wait for it ran out.
 */
export function onSignedIn(listener: () => void): () => void {
  signedInListeners.add(listener);

  return () => {
    signedInListeners.delete(listener);
  };
}

/**
 * Whether Clerk has loaded, waiting up to `SIGN_IN_STATE_WAIT_MS` for it. Use it before a request
 * that must not go out as anonymous when someone is signed in. False means the wait ran out.
 */
export function sessionIsLoaded(): Promise<boolean> {
  return clerkIsLoaded();
}

/** Calls `listener` once, when Clerk next finishes loading. The returned function cancels it. */
export function onSessionLoaded(listener: () => void): () => void {
  const once = (): void => {
    loadedListeners.delete(once);
    listener();
  };
  loadedListeners.add(once);

  return () => {
    loadedListeners.delete(once);
  };
}

function becameSignedIn(previous: SessionSource | null, next: SessionSource | null): boolean {
  if (next?.isLoaded !== true || next.isSignedIn !== true) {
    return false;
  }

  return previous?.isLoaded === true ? previous.isSignedIn !== true : gaveUpWaiting;
}

/**
 * The session token to send, or null to send the request anonymously. Never cached: Clerk's
 * tokens last a minute, and Clerk's own `getToken` renews them.
 *
 * Waits for Clerk to load, so a signed-in device never goes out as anonymous. The wait is
 * bounded, and once it has run out later calls don't wait again, so a blocked Clerk costs one
 * delay per page load. A token that can't be fetched counts as no token: anonymous use must work
 * without Clerk.
 *
 * `fresh` skips Clerk's cache, for a retry after the Worker rejected the token.
 */
export async function getSessionToken(options: { fresh?: boolean } = {}): Promise<string | null> {
  if (!(await clerkIsLoaded()) || source === null) {
    return null;
  }

  try {
    return await source.getToken(options.fresh === true ? { skipCache: true } : undefined);
  } catch {
    return null;
  }
}

function clerkIsLoaded(): Promise<boolean> {
  if (source?.isLoaded === true) {
    return Promise.resolve(true);
  }
  if (gaveUpWaiting) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    const finish = (loaded: boolean): void => {
      clearTimeout(timer);
      waiting.delete(wake);
      resolve(loaded);
    };
    const wake = (): void => {
      finish(true);
    };
    const timer = setTimeout(() => {
      gaveUpWaiting = true;
      finish(false);
    }, SIGN_IN_STATE_WAIT_MS);
    waiting.add(wake);
  });
}
