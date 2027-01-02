import { z } from "zod";

import { changedStoryRowSchema, type ChangedStoryRow } from "./rows";
import type { Db } from "./storyRepo";
import type { DeletedClerkUser, Erasure } from "./typeSchemas";

// Every statement of the erasure tests this, so that the batch writes all of it or none of it. No
// statement in the batch changes what it reads.
const WRITES_NOWHERE = `NOT EXISTS (
  SELECT 1 FROM users writer WHERE writer.id = ? AND (
    EXISTS (SELECT 1 FROM participants WHERE user_id = writer.id AND left_at IS NULL)
    OR EXISTS (SELECT 1 FROM stories WHERE reserved_user_id = writer.id)))`;

const THEIR_PARTICIPANTS = "SELECT id FROM participants WHERE user_id = ?";

/**
 * Empties a user in one batch: the text of their passages, everything that is theirs, and their
 * names and sign-in. `deletedClerkUser` is kept with it for a user with an account. False when the
 * user is still a writer in a story, has reserved a turn, or is gone, and nothing is written then.
 * Repeating it keeps the times of the first.
 */
export async function eraseUser(db: Db, erasure: Erasure): Promise<boolean> {
  const { userId, now, deletedClerkUser } = erasure;
  const run = (sql: string, ...values: unknown[]): D1PreparedStatement =>
    db.prepare(`${sql} AND ${WRITES_NOWHERE}`).bind(...values, userId);
  const remember = ({ clerkUserIdHash, deletedOn }: DeletedClerkUser): D1PreparedStatement =>
    db
      .prepare(
        `INSERT INTO deleted_clerk_users (clerk_user_id_hash, deleted_on)
         SELECT ?, ? WHERE ${WRITES_NOWHERE} ON CONFLICT DO NOTHING`,
      )
      .bind(clerkUserIdHash, deletedOn, userId);

  const results = await db.batch([
    ...(deletedClerkUser === null ? [] : [remember(deletedClerkUser)]),
    run(
      `DELETE FROM reports WHERE (reporter_id = ?
         OR passage_id IN (SELECT id FROM passages WHERE author_id = ?))`,
      userId,
      userId,
    ),
    run(
      `UPDATE passages SET text = '', request_id = NULL, removed_at = COALESCE(removed_at, ?)
       WHERE author_id = ?`,
      now,
      userId,
    ),
    run("DELETE FROM push_subscriptions WHERE user_id = ?", userId),
    run("DELETE FROM store_app_push_tokens WHERE user_id = ?", userId),
    run("DELETE FROM blocks WHERE (user_id = ? OR blocked_user_id = ?)", userId, userId),
    run("DELETE FROM legal_document_acceptances WHERE user_id = ?", userId),
    run(`DELETE FROM suggestion_requests WHERE participant_id IN (${THEIR_PARTICIPANTS})`, userId),
    run(
      `UPDATE participants SET last_read_passage_id = NULL, display_name = NULL,
         display_name_key = NULL
       WHERE user_id = ?`,
      userId,
    ),
    run(
      `UPDATE users SET display_name = NULL, display_name_key = NULL, clerk_user_id = NULL,
         browser_token_hash = NULL, suggestion_consent_at = NULL, suspended_at = NULL,
         deleted_at = COALESCE(deleted_at, ?)
       WHERE id = ?`,
      now,
      userId,
    ),
  ]);

  return results.at(-1)?.meta.changes === 1;
}

/** Remembers a deleted account that had no user here. A repeat keeps the first day. */
export async function recordDeletedClerkUser(db: Db, deleted: DeletedClerkUser): Promise<void> {
  await db
    .prepare(
      `INSERT INTO deleted_clerk_users (clerk_user_id_hash, deleted_on) VALUES (?, ?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(deleted.clerkUserIdHash, deleted.deletedOn)
    .run();
}

export async function isDeletedClerkUser(db: Db, clerkUserIdHash: string): Promise<boolean> {
  const result = await db
    .prepare("SELECT 1 FROM deleted_clerk_users WHERE clerk_user_id_hash = ?")
    .bind(clerkUserIdHash)
    .all();

  return result.results.length > 0;
}

/**
 * Whether a deletion has emptied every one of these users. A merge instead drops a user's row, or
 * hands it to an account.
 */
export async function areErased(db: Db, userIds: readonly string[]): Promise<boolean> {
  const erased = await Promise.all(
    userIds.map((userId) =>
      db.prepare("SELECT 1 FROM users WHERE id = ? AND deleted_at IS NOT NULL").bind(userId).all(),
    ),
  );

  return erased.every(({ results }) => results.length > 0);
}

/** The stories that show something of the user: a place in the turn order or a passage. */
export async function storiesShowingUser(db: Db, userId: string): Promise<ChangedStoryRow[]> {
  const result = await db
    .prepare(
      `SELECT id, turn_version AS turnVersion FROM stories WHERE id IN (
         SELECT story_id FROM participants WHERE user_id = ?
         UNION SELECT story_id FROM passages WHERE author_id = ?)`,
    )
    .bind(userId, userId)
    .all();

  return z.array(changedStoryRowSchema).parse(result.results);
}
