import { DELETION_ATTEMPTS, SUSPENSION_LEAVES_PER_REQUEST } from "../config";
import {
  areErased,
  eraseUser,
  recordDeletedClerkUser,
  storiesShowingUser,
} from "../db/deletionRepo";
import type { DeletedClerkUser } from "../db/typeSchemas";
import { findUserByClerkUserId } from "../db/userRepo";
import { hashClerkUserId, readDeviceToken } from "../http/cookies";
import { ApiError, NO_TOKEN_CHALLENGE, type AppContext } from "../http/http";
import { refreshRoom } from "../http/live";
import { findDeviceUser, type VerifiedSession } from "../http/me";
import type { LeaveDeps } from "./leave";
import { leaveEveryStory } from "./suspend";

interface Attempt {
  /** Everyone the request names, whose words no push quotes. */
  userIds: readonly string[];
  deletedClerkUser: DeletedClerkUser | null;
  /** Counted down across users, for the one limit of the request. */
  budget: { leavesLeft: number };
}

/** What one request has left to do a deletion with. */
interface Progress {
  attemptsLeft: number;
  leavesLeft: number;
  /** The users the attempt before named and did not erase all of. */
  missed: readonly string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Empties the users the request names, its account's and its device's, after taking each out of
 * every story, and remembers a signed-in account as deleted. The users are read afresh on each
 * attempt, because a merge or a join can run meanwhile. Gives up with `stale_turn`, as a leave
 * does; what is done stays done, and the next call carries on. Throws `not_found` for a device token
 * that names nobody, as a merge may have moved what it held to an account. Throws
 * `invalid_session_token` for a device whose user has an account the request is not signed in to, as
 * the account itself would then stay, or two people would go.
 */
export async function eraseRequester(
  c: AppContext,
  deps: LeaveDeps,
  session: VerifiedSession | null,
  { attemptsLeft, leavesLeft, missed }: Progress = {
    attemptsLeft: DELETION_ATTEMPTS,
    leavesLeft: SUSPENSION_LEAVES_PER_REQUEST,
    missed: [],
  },
): Promise<void> {
  if (attemptsLeft === 0) {
    throw new ApiError("stale_turn");
  }

  const now = deps.now();
  const deletedClerkUser =
    session === null
      ? null
      : {
          clerkUserIdHash: await hashClerkUserId(session.clerkUserId),
          deletedOn: now - (now % DAY_MS),
        };

  const userIds = await requesterUserIds(c, session);
  const namesNobody = session === null && userIds.length === 0 && readDeviceToken(c) !== null;
  // Another deletion may have emptied the user this one had begun on.
  const erasedMeanwhile = missed.length > 0 && (await areErased(c.env.DB, missed));
  if (namesNobody && !erasedMeanwhile) {
    throw new ApiError("not_found");
  }

  const budget = { leavesLeft };
  const erased = await eraseEach(c, deps, userIds, { userIds, deletedClerkUser, budget });
  const remembered = await rememberAccount(c, session, deletedClerkUser);
  if (!erased || !remembered) {
    await eraseRequester(c, deps, session, {
      attemptsLeft: attemptsLeft - 1,
      leavesLeft: budget.leavesLeft,
      missed: erased ? [] : userIds,
    });
  }
}

async function requesterUserIds(c: AppContext, session: VerifiedSession | null): Promise<string[]> {
  const account =
    session === null ? null : await findUserByClerkUserId(c.env.DB, session.clerkUserId);
  const device = await findDeviceUser(c);
  if (device !== null && device.clerkUserId !== null && device.id !== account?.id) {
    throw new ApiError("invalid_session_token", session === null ? NO_TOKEN_CHALLENGE : undefined);
  }

  // A device linked to an account names the same user as its session.
  return [...new Set([account, device].flatMap((user) => (user === null ? [] : [user.id])))];
}

// One user after the other. False when one was still writing somewhere, or was gone.
async function eraseEach(
  c: AppContext,
  deps: LeaveDeps,
  remaining: readonly string[],
  attempt: Attempt,
): Promise<boolean> {
  const [userId, ...rest] = remaining;
  if (userId === undefined) {
    return true;
  }

  const { userIds, deletedClerkUser, budget } = attempt;
  budget.leavesLeft -= await leaveEveryStory(c, deps, userId, {
    atMost: budget.leavesLeft,
    unquotedAuthorIds: userIds,
  });
  const erased = await eraseUser(c.env.DB, { userId, now: deps.now(), deletedClerkUser });
  if (erased) {
    for (const story of await storiesShowingUser(c.env.DB, userId)) {
      refreshRoom(c, story.id, story.turnVersion);
    }
  }

  return (await eraseEach(c, deps, rest, attempt)) && erased;
}

// An account with no user here is remembered too. False when a request that was already running
// has made it a user since they were read.
async function rememberAccount(
  c: AppContext,
  session: VerifiedSession | null,
  deletedClerkUser: DeletedClerkUser | null,
): Promise<boolean> {
  if (session === null || deletedClerkUser === null) {
    return true;
  }
  await recordDeletedClerkUser(c.env.DB, deletedClerkUser);

  return (await findUserByClerkUserId(c.env.DB, session.clerkUserId)) === null;
}
