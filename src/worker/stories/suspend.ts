import { SUSPENSION_LEAVES_PER_REQUEST } from "../config";
import { storiesOfActiveWriter } from "../db/userRepo";
import { ApiError, type AppContext } from "../http/http";
import { leaveStoryAsUser, type LeaveDeps } from "./leave";

/**
 * Takes a suspended user out of the stories they are writing in, one after another. A request makes
 * only so many external calls, and each leave may push to the next writer, so past
 * `SUSPENSION_LEAVES_PER_REQUEST` stories it stops with `stale_turn`, as it does when a story keeps
 * moving on. What it did stays done, and the next call carries on.
 */
export async function leaveEveryStory(
  c: AppContext,
  deps: LeaveDeps,
  userId: string,
  intoUserId?: string,
): Promise<void> {
  // One more than a request leaves, to tell whether any would be left over.
  const storyIds = await storiesOfActiveWriter(c.env.DB, userId, SUSPENSION_LEAVES_PER_REQUEST + 1);
  await storyIds.slice(0, SUSPENSION_LEAVES_PER_REQUEST).reduce(async (previous, storyId) => {
    await previous;
    await leaveStoryAsUser(c, deps, {
      storyId,
      userId,
      ...(intoUserId !== undefined && { intoUserId }),
    });
  }, Promise.resolve());

  if (storyIds.length > SUSPENSION_LEAVES_PER_REQUEST) {
    throw new ApiError("stale_turn");
  }
}
