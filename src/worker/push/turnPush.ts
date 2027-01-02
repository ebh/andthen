import { resolveTurn, turnEndsAt, turnPassedTo, type TurnState } from "../../shared/turnOrder";
import { blocksUser } from "../db/blockRepo";
import {
  deleteStoreAppPushTokenByToken,
  loadStoreAppPushTokens,
} from "../db/storeAppPushTokenRepo";
import { deletePushSubscriptionByEndpoint, loadPushSubscriptions } from "../db/pushRepo";
import type { StoreAppPushTokenRow, ParticipantRow, PushSubscriptionRow } from "../db/rows";
import { loadOpening, participantOfUser, type Db } from "../db/storyRepo";
import type { LoadedStory } from "../db/typeSchemas";
import type { AppContext } from "../http/http";
import type { PushMessage, PushSender } from "./push";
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
  /** The story's writers who have not left; the holder is one of them. */
  activeParticipants: readonly ParticipantRow[];
  holderPosition: number;
  /** The app's origin, so the notification opens the story on the host that sent it. */
  origin: string;
  now: number;
  turnEndsAt: number;
  unquotedAuthorIds?: readonly string[] | undefined;
}

/**
 * Pushes "your turn" to the person a write handed the turn to, once the write has succeeded.
 * Nothing is sent when the same person keeps the turn, when the story goes to waiting or when the
 * requester is the new holder. The work runs under `waitUntil`: a slow push service can't delay a
 * write that is already committed, and no failure here reaches the response.
 */
export function notifyTurnHolder(
  c: AppContext,
  pushSender: (env: Env) => PushSender,
  change: TurnChange,
): void {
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

  c.executionCtx.waitUntil(
    pushToHolder(c.env.DB, () => pushSender(c.env), {
      storyId: change.storyId,
      activeParticipants: change.loaded.activeParticipants,
      holderPosition,
      origin: new URL(c.req.url).origin,
      now: change.now,
      turnEndsAt: endsAt,
      unquotedAuthorIds: change.unquotedAuthorIds,
    }),
  );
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
 * Sends "your turn" to every subscription and installed app of the user who is the writer at `holderPosition`. A
 * failure is logged and swallowed, never thrown.
 *
 * `buildSender` is called only once there is someone to send to.
 */
export async function pushToHolder(
  db: Db,
  buildSender: () => PushSender,
  push: HolderPush,
): Promise<void> {
  const { storyId, activeParticipants, holderPosition, origin, now, turnEndsAt: endsAt } = push;

  try {
    const holder = activeParticipants.find((p) => p.position === holderPosition);
    if (holder === undefined) {
      throw new Error(`Story ${storyId} has no writer at position ${String(holderPosition)}`);
    }

    const [subscriptions, appTokens] = await Promise.all([
      loadPushSubscriptions(db, holder.userId),
      loadStoreAppPushTokens(db, holder.userId),
    ]);
    if (subscriptions.length === 0 && appTokens.length === 0) {
      return;
    }

    const sender = buildSender();
    const message = turnNotification({
      storyId,
      opening: await quotableOpening(db, storyId, holder.userId, push.unquotedAuthorIds),
      origin,
      now,
      turnEndsAt: endsAt,
    });
    await Promise.all([
      ...subscriptions.map((subscription) => sendAndForgetGone(db, sender, subscription, message)),
      sendToStoreAppsAndForgetGone(db, sender, appTokens, message),
    ]);
  } catch (error) {
    console.error("Turn push failed", error);
  }
}

// A notification shows on the lock screen, where the holder can't choose to reveal anything, so it
// must not quote an author the holder has blocked, or one the write says not to. A removed opening
// has nothing to quote.
async function quotableOpening(
  db: Db,
  storyId: string,
  holderUserId: string,
  unquotedAuthorIds: readonly string[] = [],
): Promise<string | null> {
  const opening = await loadOpening(db, storyId);
  const unquotable = opening.removed || unquotedAuthorIds.includes(opening.authorId);

  if (unquotable || (await blocksUser(db, holderUserId, opening.authorId))) {
    return null;
  }

  return opening.text;
}

// One subscription's failure, even a failed delete, must not stop the holder's others.
async function sendAndForgetGone(
  db: Db,
  sender: PushSender,
  subscription: PushSubscriptionRow,
  message: PushMessage,
): Promise<void> {
  try {
    if ((await sender.send(subscription, message)) === "gone") {
      await deletePushSubscriptionByEndpoint(db, subscription.endpoint);
    }
  } catch (error) {
    console.error("Push to one subscription failed", error);
  }
}

async function sendToStoreAppsAndForgetGone(
  db: Db,
  sender: PushSender,
  appTokens: readonly StoreAppPushTokenRow[],
  message: PushMessage,
): Promise<void> {
  try {
    const outcomes = await sender.sendToStoreApps(
      appTokens.map((appToken) => ({ appToken, message })),
    );
    for (const [index, { token }] of appTokens.entries()) {
      if (outcomes[index] === "gone") {
        await deleteStoreAppPushTokenByToken(db, token);
      }
    }
  } catch (error) {
    console.error("Push to installed apps failed", error);
  }
}
