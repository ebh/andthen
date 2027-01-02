import { z } from "zod";

import {
  nextTurnChangeAt,
  resolveTurn,
  turnEndsAt,
  turnPassedTo,
  type TurnState,
} from "../../shared/turnOrder";
import { loadStory, saveTurn, type Db } from "../db/storyRepo";
import type { PushSender } from "../push/push";
import { holderAt, pushToHolders } from "../push/turnPush";

export interface TurnTimeoutInput {
  storyId: string;
  /** The app's origin, so the push opens the story on the host that served it. */
  origin: string;
  now: number;
}

/** What a room keeps beside its alarm: the story, and the origin of the request that last told it. */
export const storedTimerSchema = z.object({
  storyId: z.string(),
  origin: z.string(),
});

/**
 * Whether a room told of the next moment a turn changes should set its alarm to it. Requests tell
 * the room of what they saved without waiting for each other, and each works from the story as it
 * loaded it. So a moment only ever brings the alarm earlier, and having none leaves the alarm
 * alone. An alarm that fires early reads the story again and sets the right time, or none.
 */
export function bringsAlarmForward(
  alarm: number | null,
  deadline: number | null,
): deadline is number {
  return deadline !== null && (alarm === null || deadline < alarm);
}

/** What the story's room does once a timeout has been dealt with. */
export interface TurnTimeoutOutcome {
  /** Whether this call saved a new turn, which the open sockets then have to hear of. */
  saved: boolean;
  /** The turn as it now stands, or null when there is no such story. */
  turn: {
    version: number;
    /** When to wake the room next, or null when the turn never changes by itself. */
    deadline: number | null;
  } | null;
}

/**
 * Applies what time has changed in a turn, such as a window that ran out: saves the turn that this
 * produces and pushes "your turn" to the writer it lands on. Safe to call at any time and any
 * number of times. It re-reads the story and decides from `now`, so a duplicate call, an early
 * call, a call on a waiting story or one that loses a race with a write changes nothing, and only a
 * call that saves pushes.
 *
 * A push failure is logged, not thrown. Any other failure throws, so the caller can retry.
 */
export async function passTimedOutTurn(
  db: Db,
  buildSender: () => PushSender,
  { storyId, origin, now }: TurnTimeoutInput,
): Promise<TurnTimeoutOutcome> {
  const loaded = await loadStory(db, storyId);
  if (loaded === null) {
    return { saved: false, turn: null };
  }

  const resolved = resolveTurn(loaded.state, now);
  if (!resolved.changed) {
    return { saved: false, turn: timed(loaded.state) };
  }

  const saved = await saveTurn(db, {
    storyId,
    loadedVersion: loaded.state.turnVersion,
    next: resolved.state,
    // The box can be filled again without a new version, and that must not be undone.
    loadedEmptiedAt: loaded.story.reservedEmptiedAt,
  });
  if (!saved) {
    // A write got in first. It notifies the room itself; this reports the turn it left.
    const current = await loadStory(db, storyId);

    return { saved: false, turn: current && timed(current.state) };
  }

  const endsAt = turnEndsAt(resolved.state);
  const holderPosition = turnPassedTo(loaded.state, resolved.state);
  if (holderPosition !== null && endsAt !== null) {
    const holderUserId = holderAt(storyId, loaded, holderPosition);
    await pushToHolders(db, buildSender, [
      { storyId, holderUserId, origin, now, turnEndsAt: endsAt },
    ]);
  }

  return { saved: true, turn: timed(resolved.state) };
}

function timed(state: TurnState): TurnTimeoutOutcome["turn"] {
  return { version: state.turnVersion, deadline: nextTurnChangeAt(state) };
}
