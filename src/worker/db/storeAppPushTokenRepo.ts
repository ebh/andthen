import { z } from "zod";

import { storeAppPushTokenRowSchema, type StoreAppPushTokenRow } from "./rows";
import type { Db } from "./storyRepo";
import type { NewStoreAppPushToken } from "./typeSchemas";

/**
 * Stores an installed app's token for a user. A stored token is taken over: its owner is replaced,
 * because the same install signs in as someone else. `created_at` keeps its first value. Nothing
 * is written for a deleted user.
 */
export async function saveStoreAppPushToken(db: Db, input: NewStoreAppPushToken): Promise<void> {
  await db
    .prepare(
      `INSERT INTO store_app_push_tokens (token, user_id, created_at)
       SELECT ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL)
       ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id`,
    )
    .bind(input.token, input.userId, input.createdAt, input.userId)
    .run();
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
