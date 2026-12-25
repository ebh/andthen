import { ApiError, type AppContext } from "../http/http";
import { resolveMe, type MeDeps } from "../http/me";

/**
 * Refuses a suspended user with `user_suspended`. A route that writes asks before whether they are
 * in the story, so that someone the suspension took out of it hears why.
 */
export async function requireNotSuspended(c: AppContext, deps: MeDeps): Promise<void> {
  const me = await resolveMe(c, deps);
  if (me !== null && me.suspendedAt !== null) {
    throw new ApiError("user_suspended");
  }
}
