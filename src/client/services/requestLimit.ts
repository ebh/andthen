import type { ApiResult } from "../api/api";

/** For loading a story or the list of them, adding a passage and saving suggestion consent. A phone on a weak signal answers well within it. */
export const STORY_WAIT_LIMIT_MS = 15_000;

/**
 * A result by the limit: a request that never settles counts as a network failure. The request goes on,
 * so the server may still do what it was asked. `onLimit` hears that the limit has passed.
 */
export function resultWithin<T>(
  limitMs: number,
  request: Promise<ApiResult<T>>,
  onLimit?: () => void,
): Promise<ApiResult<T>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      onLimit?.();
      resolve({ ok: false, failure: { type: "network" } });
    }, limitMs);
    const settle = async (): Promise<void> => {
      resolve(await request);
      clearTimeout(timer);
    };
    void settle();
  });
}
