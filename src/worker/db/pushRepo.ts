import { z } from "zod";

import { PUSH_DEVICES_PER_USER } from "../config";
import {
  recipientPushSubscriptionRowSchema,
  type RecipientPushSubscriptionRow,
  pushSubscriptionRowSchema,
  type PushSubscriptionRow,
} from "./rows";
import type { Db } from "./storyRepo";
import type { NewPushSubscription } from "./typeSchemas";

/**
 * Stores a subscription for a user. A stored endpoint is taken over: its keys and owner are
 * replaced, because a push service hands the same endpoint to a browser that subscribes again.
 * `created_at` is renewed, so it says when the subscription was last saved. The user keeps this one
 * and their last saved others, up to PUSH_DEVICES_PER_USER. Nothing is written for a deleted user.
 */
export async function savePushSubscription(db: Db, input: NewPushSubscription): Promise<void> {
  const allStoryEvents = input.allStoryEvents === undefined ? null : Number(input.allStoryEvents);
  await db.batch([
    db
      .prepare(
        // An unqualified column on the right of SET is the stored row's value before the update.
        `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at, all_story_events)
         SELECT ?, ?, ?, ?, ?, COALESCE(?, 0)
         WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL)
         ON CONFLICT (endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         created_at = excluded.created_at,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         all_story_events = COALESCE(
           ?, CASE WHEN user_id = excluded.user_id THEN all_story_events ELSE 0 END)`,
      )
      .bind(
        input.endpoint,
        input.userId,
        input.p256dh,
        input.auth,
        input.createdAt,
        allStoryEvents,
        input.userId,
        allStoryEvents,
      ),
    // The one just saved is never dropped, even when others were saved in the same millisecond.
    db
      .prepare(
        `DELETE FROM push_subscriptions
         WHERE user_id = ? AND endpoint <> ? AND endpoint NOT IN (
           SELECT endpoint FROM push_subscriptions WHERE user_id = ? AND endpoint <> ?
           ORDER BY created_at DESC, endpoint LIMIT ?)`,
      )
      .bind(input.userId, input.endpoint, input.userId, input.endpoint, PUSH_DEVICES_PER_USER - 1),
  ]);
}

/** Every subscription of one user, oldest first. */
export async function loadPushSubscriptions(
  db: Db,
  userId: string,
): Promise<PushSubscriptionRow[]> {
  const result = await db
    .prepare(
      `SELECT endpoint, p256dh, auth FROM push_subscriptions
       WHERE user_id = ? ORDER BY created_at, endpoint`,
    )
    .bind(userId)
    .all();

  return z.array(pushSubscriptionRowSchema).parse(result.results);
}

/** Removes a user's own subscription to `endpoint`. Another user's is left alone. */
export async function deletePushSubscription(
  db: Db,
  userId: string,
  endpoint: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?")
    .bind(endpoint, userId)
    .run();
}

/** Removes the subscription at `endpoint`, whoever owns it: the endpoint is the proof of title. */
export async function deletePushSubscriptionByEndpoint(db: Db, endpoint: string): Promise<void> {
  await db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(endpoint).run();
}

/** The newest `perUser` of each user's, each user's newest first. */
export async function loadNewestPushSubscriptions(
  db: Db,
  userIds: readonly string[],
  perUser: number,
): Promise<RecipientPushSubscriptionRow[]> {
  // One parameter holds every ID, because D1 takes at most 100 in a statement.
  const result = await db
    .prepare(
      `SELECT endpoint, p256dh, auth, user_id AS userId, all_story_events AS allStoryEvents
       FROM (
         SELECT *, ROW_NUMBER() OVER (
           PARTITION BY user_id ORDER BY created_at DESC, endpoint) AS newness
         FROM push_subscriptions WHERE user_id IN (SELECT value FROM json_each(?))
       )
       WHERE newness <= ? ORDER BY user_id, newness`,
    )
    .bind(JSON.stringify(userIds), perUser)
    .all();

  return z.array(recipientPushSubscriptionRowSchema).parse(result.results);
}

/** Removes the endpoints that their push service reports gone, whoever owns them. */
export async function deletePushSubscriptionsByEndpoints(
  db: Db,
  endpoints: readonly string[],
): Promise<void> {
  await db
    .prepare("DELETE FROM push_subscriptions WHERE endpoint IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(endpoints))
    .run();
}
