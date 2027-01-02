import { SUSPENSION_LEAVES_PER_REQUEST } from "../config";
import { storiesToLeave } from "../db/userRepo";
import { ApiError, type AppContext } from "../http/http";
import { leaveStoryAsUser, type LeaveDeps, type UserLeave } from "./leave";

export type EveryStoryOptions = Pick<UserLeave, "intoUserId" | "unquotedAuthorIds"> & {
  /** Stories to leave before giving up; a request that leaves for several users shares one limit. */
  atMost?: number;
};

/**
 * Takes a user out of the stories they are writing in, or have reserved the turn of, one after
 * another, and returns how many. A request makes only so many external calls, and each leave may push
 * to the next writer, so past `atMost` stories it stops with `stale_turn`, as it does when a story
 * keeps moving on. What it did stays done, and the next call carries on.
 */
export async function leaveEveryStory(
  c: AppContext,
  deps: LeaveDeps,
  userId: string,
  { atMost = SUSPENSION_LEAVES_PER_REQUEST, ...leave }: EveryStoryOptions = {},
): Promise<number> {
  // One more than a request leaves, to tell whether any would be left over.
  const storyIds = await storiesToLeave(c.env.DB, userId, atMost + 1);
  await storyIds.slice(0, atMost).reduce(async (previous, storyId) => {
    await previous;
    await leaveStoryAsUser(c, deps, { ...leave, storyId, userId });
  }, Promise.resolve());

  if (storyIds.length > atMost) {
    throw new ApiError("stale_turn");
  }

  return storyIds.length;
}
