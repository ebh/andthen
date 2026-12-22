import type { ApiResult } from "../api/api";

/** A result by the limit: a request that never settles counts as a network failure. */
export function resultWithin<T>(
  limitMs: number,
  request: Promise<ApiResult<T>>,
): Promise<ApiResult<T>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve({ ok: false, failure: { type: "network" } });
    }, limitMs);
    const settle = async (): Promise<void> => {
      resolve(await request);
      clearTimeout(timer);
    };
    void settle();
  });
}
