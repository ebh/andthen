import { requestAddDeviceUserToAccount } from "../api/api";
import { resultWithin } from "./requestLimit";
import { currentSession } from "./sessionToken";

// A merge that meets a turn change answers 409 `stale_turn`; the turn has usually settled by now.
export const STALE_TURN_RETRY_DELAY_MS = 1000;
/** For the merge and its retry together. */
export const ADD_DEVICE_USER_LIMIT_MS = 10_000;

interface Merge {
  session: number | null;
  done: Promise<void>;
}

type MergeResult = Awaited<ReturnType<typeof requestAddDeviceUserToAccount>>;

const listeners = new Set<() => void>();
const addFailedListeners = new Set<() => void>();
let inFlight: Merge | null = null;
let mergedSession: number | null = null;

/**
 * Brings this device's stories and blocks into the signed-in account, then tells the
 * `onDeviceUserAdded` or `onDeviceUserAddFailed` listeners. Call it whenever a session is known to be
 * there: after sign-in, and on every app load, so a merge that was cut short heals.
 *
 * Callers that overlap in one session share one request. A `stale_turn` clash is retried once. A
 * merge still out after `ADD_DEVICE_USER_LIMIT_MS` counts as failed, and its late success still counts.
 */
export function addDeviceUserToAccount(): Promise<void> {
  const session = currentSession();
  if (inFlight === null || inFlight.session !== session) {
    const started: Merge = {
      session,
      done: run(session).finally(() => {
        if (inFlight === started) {
          inFlight = null;
        }
      }),
    };
    inFlight = started;
  }

  return inFlight.done;
}

/**
 * Whether someone is signed in whose account may still lack what this device holds. Until the merge
 * succeeds, the account's list of blocks lacks the blocks made here.
 */
export function awaitsDeviceUser(): boolean {
  const session = currentSession();

  return session !== null && session !== mergedSession;
}

/** Calls `listener` after each successful add, when the account's stories may have changed. */
export function onDeviceUserAdded(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function onDeviceUserAddFailed(listener: () => void): () => void {
  addFailedListeners.add(listener);

  return () => {
    addFailedListeners.delete(listener);
  };
}

// The answer to a merge that an earlier session asked for says nothing about the account signed in now.
async function run(session: number | null): Promise<void> {
  const merging = merge(session).then((result) => {
    if (result.ok && session === currentSession()) {
      mergedSession = session;
      tell(listeners);
    }

    return result;
  });

  const result = await resultWithin(ADD_DEVICE_USER_LIMIT_MS, merging);
  if (!result.ok && session === currentSession()) {
    tell(addFailedListeners);
  }
}

async function merge(session: number | null): Promise<MergeResult> {
  const result = await requestAddDeviceUserToAccount();
  if (!isStaleTurn(result)) {
    return result;
  }

  await new Promise((resolve) => setTimeout(resolve, STALE_TURN_RETRY_DELAY_MS));

  return session === currentSession() ? requestAddDeviceUserToAccount() : result;
}

function isStaleTurn(result: MergeResult): boolean {
  return !result.ok && result.failure.type === "rejected" && result.failure.code === "stale_turn";
}

function tell(told: ReadonlySet<() => void>): void {
  for (const listener of told) {
    listener();
  }
}
