import type { Context, MiddlewareHandler } from "hono";

import { resolveTurn, turnEndsAt, turnPassedTo, type TurnState } from "../../shared/turnOrder";
import { loadBlocksAmong } from "../db/blockRepo";
import { loadOpenings, participantOfUser, type Db } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import type { AppContext } from "../http/http";
import type { PushSender } from "./push";
import { sendPushes, type Push } from "./sendPushes";
import { turnNotification } from "./turnNotification";

export interface TurnChange {
  storyId: string;
  /** The story as the request loaded it, before its write. */
  loaded: LoadedStory;
  /** The turn the request's write saved. */
  saved: TurnState;
  /** The requester is never pushed: they just acted and have the story open. */
  requesterUserId: string;
  now: number;
  /** Authors whose words the notification must not quote. */
  unquotedAuthorIds?: readonly string[] | undefined;
}

export interface HolderPush {
  storyId: string;
  holderUserId: string;
  /** The app's origin, so the notification opens the story on the host that sent it. */
  origin: string;
  now: number;
  turnEndsAt: number;
  unquotedAuthorIds?: readonly string[] | undefined;
}

// What a request's writes have to tell, sent together once it has answered, so that all of them
// share one request's limit of external calls.
const queued = new WeakMap<Context, HolderPush[]>();

/**
 * Sends what the request's writes queued, whether it succeeded or not: what was written stays
 * written. The work runs under `waitUntil`: a slow push service can't delay a write that is already
 * committed, and no failure here reaches the response.
 */
export function sendQueuedPushes(
  pushSender: (env: Env) => PushSender,
): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    await next();

    const pushes = queued.get(c);
    if (pushes !== undefined) {
      c.executionCtx.waitUntil(pushToHolders(c.env.DB, () => pushSender(c.env), pushes));
    }
  };
}

/**
 * Queues "your turn" for the person a write handed the turn to, once the write has succeeded.
 * Nothing is sent when the same person keeps the turn, when the story goes to waiting or when the
 * requester is the new holder.
 */
export function notifyTurnHolder(c: AppContext, change: TurnChange): void {
  const requesterPosition = requesterPositionInSavedOrder(
    change.loaded,
    change.saved,
    change.requesterUserId,
  );
  const holderPosition = turnPassedToSomeoneOtherThanRequester(
    change.loaded.state,
    change.saved,
    requesterPosition,
    change.now,
  );
  const endsAt = turnEndsAt(change.saved);
  if (holderPosition === null || endsAt === null) {
    return;
  }

  const pushes = queued.get(c) ?? [];
  queued.set(c, pushes);
  pushes.push({
    storyId: change.storyId,
    holderUserId: holderAt(change.storyId, change.loaded, holderPosition),
    origin: new URL(c.req.url).origin,
    now: change.now,
    turnEndsAt: endsAt,
    unquotedAuthorIds: change.unquotedAuthorIds,
  });
}

/** The user of the writer at `position`, which a turn has just landed on. */
export function holderAt(storyId: string, { activeParticipants }: LoadedStory, position: number) {
  const holder = activeParticipants.find((p) => p.position === position);
  if (holder === undefined) {
    throw new Error(`Story ${storyId} has no writer at position ${String(position)}`);
  }

  return holder.userId;
}

/**
 * The requester's position in `saved`'s turn order. A join or rejoin takes a new place at the end,
 * which the story as loaded did not have. Positions are never reused, so a position that appears
 * only in `saved` is the requester's. Any other write leaves the requester where they were loaded.
 * Null for someone with no place, who gave up a turn they had reserved.
 */
export function requesterPositionInSavedOrder(
  loaded: LoadedStory,
  saved: TurnState,
  requesterUserId: string,
): number | null {
  const added = saved.participantPositions.find(
    (position) => !loaded.state.participantPositions.includes(position),
  );
  if (added !== undefined) {
    return added;
  }

  return participantOfUser(loaded.participants, requesterUserId)?.position ?? null;
}

/**
 * The position of the writer a write handed the turn to, or null when no one should be pushed: the
 * turn did not move, the story went to waiting, or the new holder is the requester.
 *
 * `stored` is the turn as it was saved, without expiry applied. A write can save what time has
 * changed before the story's alarm does, and the alarm then finds nothing to do, so the write tells
 * the writer whose turn time started. The turn version lets only one of the two save it, so nobody
 * is told twice. A turn that time took from its holder and the write gave back also passed to them.
 */
export function turnPassedToSomeoneOtherThanRequester(
  stored: TurnState,
  saved: TurnState,
  requesterPosition: number | null,
  now: number,
): number | null {
  const holderPosition =
    turnPassedTo(stored, saved) ?? turnPassedTo(resolveTurn(stored, now).state, saved);

  return holderPosition === requesterPosition ? null : holderPosition;
}

/**
 * Sends "your turn" to each holder. A failure is logged and swallowed, never thrown.
 */
export async function pushToHolders(
  db: Db,
  buildSender: () => PushSender,
  holderPushes: readonly HolderPush[],
): Promise<void> {
  try {
    await sendPushes(db, buildSender, await turnPushes(db, holderPushes));
  } catch (error) {
    console.error("Turn push failed", error);
  }
}

// A notification shows on the lock screen, where the holder can't choose to reveal anything, so it
// must not quote an author the holder has blocked, or one the write says not to. A removed opening
// has nothing to quote.
async function turnPushes(db: Db, holderPushes: readonly HolderPush[]): Promise<Push[]> {
  const openings = await loadOpenings(
    db,
    holderPushes.map((push) => push.storyId),
  );
  const blocks = await loadBlocksAmong(
    db,
    holderPushes.map((push) => push.holderUserId),
    [...openings.values()].map((opening) => opening.authorId),
  );

  return holderPushes.map((push) => {
    const { storyId, holderUserId, origin, now, turnEndsAt: endsAt } = push;
    const opening = openings.get(storyId);
    if (opening === undefined) {
      throw new Error(`Story ${storyId} has no opening passage`);
    }
    const unquotable =
      opening.removed ||
      (push.unquotedAuthorIds ?? []).includes(opening.authorId) ||
      blocks.some((b) => b.userId === holderUserId && b.blockedUserId === opening.authorId);

    return {
      userId: holderUserId,
      turnsAway: 0,
      message: turnNotification({
        storyId,
        opening: unquotable ? null : opening.text,
        origin,
        now,
        turnEndsAt: endsAt,
      }),
    };
  });
}
