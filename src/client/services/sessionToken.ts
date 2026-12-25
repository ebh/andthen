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
let session: number | null = null;
let latestSession = 0;
let gaveUpWaiting = false;
const waiting = new Set<() => void>();
const sessionListeners = new Set<() => void>();
const loadedListeners = new Set<() => void>();

/** Called by the account session each time Clerk's auth state changes. */
export function setSessionSource(next: SessionSource | null): void {
  const previous = source;
  source = next;
  if (next?.isLoaded === true && previous?.isLoaded !== true) {
    for (const listener of loadedListeners) {
      listener();
    }
  }
  if (updateSession(previous, next)) {
    for (const listener of sessionListeners) {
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
 * Tells one signed-in session from the next, or null while nobody is known to be signed in. A session
 * that Clerk drops while it loads and then reports again counts as a new one, because it may be
 * another account's.
 */
export function currentSession(): number | null {
  return session;
}

/**
 * Calls `listener` when a signed-in session appears, on a page load too, and when it ends, here or in
 * another tab. It runs before any request goes out as the new user.
 */
export function onSessionChange(listener: () => void): () => void {
  sessionListeners.add(listener);

  return () => {
    sessionListeners.delete(listener);
  };
}

/**
 * Calls `listener` when a signed-in session ends, here or in another tab. What a page holds was that
 * account's to see, so the page drops it.
 */
export function onSessionEnd(listener: () => void): () => void {
  let previous = session;

  return onSessionChange(() => {
    const ended = previous !== null;
    previous = session;
    if (ended) {
      listener();
    }
  });
}

/**
 * Whether Clerk has loaded, waiting up to `SIGN_IN_STATE_WAIT_MS` for it. Use it before a request
 * that must not go out as anonymous when someone is signed in. False means the wait ran out.
 */
export function sessionIsLoaded(): Promise<boolean> {
  return clerkIsLoaded();
}

/** Whether a wait for Clerk has run out and it has not loaded since. */
export function gaveUpOnSignInState(): boolean {
  return gaveUpWaiting && source?.isLoaded !== true;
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

/** Whether a session appeared or ended. While Clerk loads, nothing is known to have changed. */
function updateSession(previous: SessionSource | null, next: SessionSource | null): boolean {
  if (next !== null && !next.isLoaded) {
    return false;
  }

  const before = session;
  if (next?.isSignedIn !== true) {
    session = null;
  } else if (previous?.isLoaded !== true || session === null) {
    latestSession += 1;
    session = latestSession;
  }

  return session !== before;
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
