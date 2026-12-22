import { onLeave } from "../../shared/turnOrder";
import type { ParticipantRow } from "../db/rows";
import { leaveStory } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import type { AppContext } from "../http/http";
import { notifyRoom } from "../http/live";
import type { PushSender } from "../push/push";
import { notifyTurnHolder } from "../push/turnPush";

export interface LeaveDeps {
  /** The clock, in epoch milliseconds. */
  now: () => number;
  /** The sender for this request's bindings; throws when the VAPID keys are missing or invalid. */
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
