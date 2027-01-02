import { onReservationRelease } from "../../shared/reservedTurn";
import { onLeave } from "../../shared/turnOrder";
import { LEAVE_ATTEMPTS } from "../config";
import type { ParticipantRow } from "../db/rows";
import { loadStory, leaveStory, saveTurn } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import { ApiError, type AppContext } from "../http/http";
import { notifyRoom } from "../http/live";
import type { PushSender } from "../push/push";
import { notifyTurnHolder } from "../push/turnPush";

export interface LeaveOptions {
  /** As in `leaveStory`. */
  carryLastReadToId?: string | null | undefined;
  /** Authors the push to the next writer must not quote. */
  unquotedAuthorIds?: readonly string[] | undefined;
}

export interface LeaveDeps {
  /** The clock, in epoch milliseconds. */
  now: () => number;
  /** The sender for this request's bindings. */
  pushSender: (env: Env) => PushSender;
}

/**
 * Takes `participant` out of the story as `loaded` found it: marks them left, passes the turn on
 * as a leave does, then tells the story's open sockets and the new turn holder. False when the
 * story moved on since it was loaded; nothing is written then, so the caller can reload and retry.
 */
export async function leaveAsParticipant(
  c: AppContext,
  deps: LeaveDeps,
  loaded: LoadedStory,
  participant: ParticipantRow,
  { carryLastReadToId = null, unquotedAuthorIds }: LeaveOptions = {},
): Promise<boolean> {
  const storyId = loaded.story.id;
  const now = deps.now();
  const next = onLeave(loaded.state, participant.position, now);

  const saved = await leaveStory(c.env.DB, {
    storyId,
    loadedVersion: loaded.state.turnVersion,
    next,
    participantId: participant.id,
    leftAt: now,
    carryLastReadToId,
  });
  if (!saved) {
    return false;
  }

  notifyRoom(c, storyId, next);
  notifyTurnHolder(c, deps.pushSender, {
    storyId,
    loaded,
    saved: next,
    requesterUserId: participant.userId,
    now,
    unquotedAuthorIds,
  });

  return true;
}

export interface UserLeave {
  storyId: string;
  userId: string;
  /** The user the leaver is being merged into, whose participant takes the last read passage. */
  intoUserId?: string | undefined;
  unquotedAuthorIds?: readonly string[] | undefined;
}

/**
 * Takes a user out of a story they are in, and gives up a turn they have reserved there. Does
 * nothing when there is neither. Reloads the story before each attempt, because a refused leave means
 * another write moved the turn, and gives up with `stale_turn` so that the client calls again.
 */
export async function leaveStoryAsUser(
  c: AppContext,
  deps: LeaveDeps,
  leave: UserLeave,
  attemptsLeft = LEAVE_ATTEMPTS,
): Promise<void> {
  if (attemptsLeft === 0) {
    throw new ApiError("stale_turn");
  }

  const loaded = await loadStory(c.env.DB, leave.storyId);
  if (loaded?.story.reservedUserId === leave.userId) {
    const released = await releaseReservation(c, deps, loaded, leave);
    await leaveStoryAsUser(c, deps, leave, released ? attemptsLeft : attemptsLeft - 1);
    return;
  }
  const participant = loaded?.activeParticipants.find((p) => p.userId === leave.userId);
  if (loaded === null || participant === undefined) {
    return;
  }

  const heir = loaded.activeParticipants.find((p) => p.userId === leave.intoUserId);
  const options = { carryLastReadToId: heir?.id, unquotedAuthorIds: leave.unquotedAuthorIds };
  if (!(await leaveAsParticipant(c, deps, loaded, participant, options))) {
    await leaveStoryAsUser(c, deps, leave, attemptsLeft - 1);
  }
}

/** Gives up a turn a user has reserved, if they have, and leaves their participant alone. */
export async function releaseReservationAsUser(
  c: AppContext,
  deps: LeaveDeps,
  reservation: Pick<UserLeave, "storyId" | "userId">,
  attemptsLeft = LEAVE_ATTEMPTS,
): Promise<void> {
  if (attemptsLeft === 0) {
    throw new ApiError("stale_turn");
  }

  const loaded = await loadStory(c.env.DB, reservation.storyId);
  if (loaded?.story.reservedUserId !== reservation.userId) {
    return;
  }
  if (!(await releaseReservation(c, deps, loaded, reservation))) {
    await releaseReservationAsUser(c, deps, reservation, attemptsLeft - 1);
  }
}

// False when the story moved on since it was loaded.
async function releaseReservation(
  c: AppContext,
  deps: LeaveDeps,
  loaded: LoadedStory,
  { userId, unquotedAuthorIds }: Pick<UserLeave, "userId" | "unquotedAuthorIds">,
): Promise<boolean> {
  const storyId = loaded.story.id;
  const now = deps.now();
  const next = onReservationRelease(loaded.state, now);
  const loadedVersion = loaded.state.turnVersion;
  if (!(await saveTurn(c.env.DB, { storyId, loadedVersion, next }))) {
    return false;
  }

  notifyRoom(c, storyId, next);
  notifyTurnHolder(c, deps.pushSender, {
    storyId,
    loaded,
    saved: next,
    requesterUserId: userId,
    now,
    unquotedAuthorIds,
  });

  return true;
}
