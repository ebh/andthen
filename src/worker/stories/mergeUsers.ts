import type { UserRow } from "../db/rows";
import type { MergeReason } from "../db/typeSchemas";
import { mergeUserInto, storiesWithBothActive } from "../db/userRepo";
import type { AppContext } from "../http/http";
import { leaveStoryAsUser, type LeaveDeps } from "./leave";

/**
 * Folds `from` into `intoUserId`. A story can't hold both users as writers, so `from` leaves the
 * shared ones. A leave clears the last read passage, so each one hands it to the other's participant.
 * The rows of `from` then move: the left row in a shared story ties it to the user who stays, which a
 * full merge of the two participants can later find. False, with the shared stories left and nothing
 * moved, when either user changed since they were read.
 */
export async function leaveSharedAndMerge(
  c: AppContext,
  deps: LeaveDeps,
  from: UserRow,
  intoUserId: string,
  reason: MergeReason,
): Promise<boolean> {
  const shared = await storiesWithBothActive(c.env.DB, from.id, intoUserId);
  await Promise.all(
    shared.map((storyId) => leaveStoryAsUser(c, deps, { storyId, userId: from.id, intoUserId })),
  );

  return mergeUserInto(c.env.DB, from, intoUserId, reason);
}
