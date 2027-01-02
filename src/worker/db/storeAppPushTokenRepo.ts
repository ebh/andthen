import { z } from "zod";

import { PUSH_DEVICES_PER_USER } from "../config";
import {
  recipientStoreAppPushTokenRowSchema,
  type RecipientStoreAppPushTokenRow,
  storeAppPushTokenRowSchema,
  type StoreAppPushTokenRow,
} from "./rows";
import type { Db } from "./storyRepo";
import type { NewStoreAppPushToken } from "./typeSchemas";

/**
 * Stores an installed app's token for a user. A stored token is taken over: its owner is replaced,
 * because the same install signs in as someone else. `created_at` is renewed, so it says when the
 * token was last saved. The user keeps this one and their last saved others, up to
 * PUSH_DEVICES_PER_USER. Nothing is written for a deleted user.
 */
export async function saveStoreAppPushToken(db: Db, input: NewStoreAppPushToken): Promise<void> {
  const allStoryEvents = input.allStoryEvents === undefined ? null : Number(input.allStoryEvents);
  await db.batch([
    db
      .prepare(
        // An unqualified column on the right of SET is the stored row's value before the update.
        `INSERT INTO store_app_push_tokens (token, user_id, created_at, all_story_events)
         SELECT ?, ?, ?, COALESCE(?, 0)
         WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL)
         ON CONFLICT (token) DO UPDATE SET
         user_id = excluded.user_id,
         created_at = excluded.created_at,
         all_story_events = COALESCE(
           ?, CASE WHEN user_id = excluded.user_id THEN all_story_events ELSE 0 END)`,
      )
      .bind(
        input.token,
        input.userId,
        input.createdAt,
        allStoryEvents,
        input.userId,
        allStoryEvents,
      ),
    // The one just saved is never dropped, even when others were saved in the same millisecond.
    db
      .prepare(
        `DELETE FROM store_app_push_tokens
         WHERE user_id = ? AND token <> ? AND token NOT IN (
           SELECT token FROM store_app_push_tokens WHERE user_id = ? AND token <> ?
           ORDER BY created_at DESC, token LIMIT ?)`,
      )
      .bind(input.userId, input.token, input.userId, input.token, PUSH_DEVICES_PER_USER - 1),
  ]);
}

/** Every token of one user, oldest first. */
export async function loadStoreAppPushTokens(
  db: Db,
  userId: string,
): Promise<StoreAppPushTokenRow[]> {
  const result = await db
    .prepare("SELECT token FROM store_app_push_tokens WHERE user_id = ? ORDER BY created_at, token")
    .bind(userId)
    .all();

  return z.array(storeAppPushTokenRowSchema).parse(result.results);
}

/** Removes a user's own `token`. Another user's is left alone. */
export async function deleteStoreAppPushToken(
  db: Db,
  userId: string,
  token: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM store_app_push_tokens WHERE token = ? AND user_id = ?")
    .bind(token, userId)
    .run();
}

/** Removes `token`, whoever owns it: Expo's answer that the app no longer exists is the proof. */
export async function deleteStoreAppPushTokenByToken(db: Db, token: string): Promise<void> {
  await db.prepare("DELETE FROM store_app_push_tokens WHERE token = ?").bind(token).run();
}

/** The newest `perUser` of each user's, each user's newest first. */
export async function loadNewestStoreAppPushTokens(
  db: Db,
  userIds: readonly string[],
  perUser: number,
): Promise<RecipientStoreAppPushTokenRow[]> {
  // One parameter holds every ID, because D1 takes at most 100 in a statement.
  const result = await db
    .prepare(
      `SELECT token, user_id AS userId, all_story_events AS allStoryEvents
       FROM (
         SELECT *, ROW_NUMBER() OVER (
           PARTITION BY user_id ORDER BY created_at DESC, token) AS newness
         FROM store_app_push_tokens WHERE user_id IN (SELECT value FROM json_each(?))
       )
       WHERE newness <= ? ORDER BY user_id, newness`,
    )
    .bind(JSON.stringify(userIds), perUser)
    .all();

  return z.array(recipientStoreAppPushTokenRowSchema).parse(result.results);
}

/** Removes the tokens that their push service reports gone, whoever owns them. */
export async function deleteStoreAppPushTokensByTokens(
  db: Db,
  tokens: readonly string[],
): Promise<void> {
  await db
    .prepare("DELETE FROM store_app_push_tokens WHERE token IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(tokens))
    .run();
}
