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
const identityListeners = new Set<() => void>();

/** Called by the component inside `ClerkProvider` each time Clerk's auth state changes. */
export function setSessionSource(next: SessionSource | null): void {
  const previous = source;
  source = next;
  if (identityChanged(previous, next)) {
    for (const listener of identityListeners) {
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
 * Calls `listener` when the identity requests go out as may have changed since they were made:
 * someone signs in or out while the page is open, or Clerk finishes loading after the wait for it
 * ran out and requests went out anonymous.
 */
export function onSessionIdentityChange(listener: () => void): () => void {
  identityListeners.add(listener);

  return () => {
    identityListeners.delete(listener);
  };
}

function identityChanged(previous: SessionSource | null, next: SessionSource | null): boolean {
  if (next?.isLoaded !== true) {
    return false;
  }

  return previous?.isLoaded === true ? previous.isSignedIn !== next.isSignedIn : gaveUpWaiting;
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
