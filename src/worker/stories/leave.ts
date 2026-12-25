import { onLeave } from "../../shared/turnOrder";
import { LEAVE_ATTEMPTS } from "../config";
import type { ParticipantRow } from "../db/rows";
import { loadStory, leaveStory } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import { ApiError, type AppContext } from "../http/http";
import { notifyRoom } from "../http/live";
import type { PushSender } from "../push/push";
import { notifyTurnHolder } from "../push/turnPush";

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
 * `carryLastReadToId` is as in `leaveStory`.
 */
export async function leaveAsParticipant(
  c: AppContext,
  deps: LeaveDeps,
  loaded: LoadedStory,
  participant: ParticipantRow,
  carryLastReadToId: string | null = null,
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
  });

  return true;
}

export interface UserLeave {
  storyId: string;
  userId: string;
  /** The user the leaver is being merged into, whose participant takes the last read passage. */
  intoUserId?: string;
}

/**
 * Takes a user out of a story they are in, and does nothing when they aren't. Reloads the story
 * before each attempt, because a refused leave means another write moved the turn, and gives up
 * with `stale_turn` so that the client calls again.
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
  const participant = loaded?.activeParticipants.find((p) => p.userId === leave.userId);
  if (loaded === null || participant === undefined) {
    return;
  }

  const heir = loaded.activeParticipants.find((p) => p.userId === leave.intoUserId);
  if (!(await leaveAsParticipant(c, deps, loaded, participant, heir?.id))) {
    await leaveStoryAsUser(c, deps, leave, attemptsLeft - 1);
  }
}
