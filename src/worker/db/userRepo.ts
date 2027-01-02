import { z } from "zod";

import { participantStoryIdRowSchema, userRowSchema, type UserRow } from "./rows";
import { moveDevices, settleDevicesForAccount } from "./deviceTokenRepo";
import { nameUnnamedParticipants } from "./displayNameRepo";
import { handoverMoves, mergeIsSafe } from "./handoverRepo";
import type { Db } from "./storyRepo";
import type {
  Attachment,
  Condition,
  MergeReason,
  NewAccountUser,
  NewAnonymousUser,
} from "./typeSchemas";

const USER_COLUMNS = `id, display_name AS displayName, display_name_key AS displayNameKey,
  clerk_user_id AS clerkUserId, suspended_at AS suspendedAt,
  suggestion_consent_at AS suggestionConsentAt, moved_to_app_at AS movedToAppAt`;

/**
 * The user a device token names, by its hash, or null when it names none. A deleted user is no
 * device's, even where an older Worker's deletion left the device's row behind.
 */
export async function findUserByBrowserTokenHash(
  db: Db,
  browserTokenHash: string,
): Promise<UserRow | null> {
  const result = await db
    .prepare(
      `SELECT ${USER_COLUMNS} FROM users WHERE deleted_at IS NULL AND id = COALESCE(
         (SELECT id FROM users WHERE browser_token_hash = ?),
         (SELECT user_id FROM device_tokens WHERE token_hash = ?))`,
    )
    .bind(browserTokenHash, browserTokenHash)
    .all();
  const [row] = z.array(userRowSchema).parse(result.results);

  return row ?? null;
}

/**
 * Creates the anonymous user for a browser token hash. When a concurrent request already created
 * one, or linked the device to one, that user is returned and `input.id` is not stored.
 */
export async function createAnonymousUser(db: Db, input: NewAnonymousUser): Promise<UserRow> {
  await db
    .prepare(
      `INSERT INTO users (id, browser_token_hash, created_at)
       SELECT ?, ?, ? WHERE NOT EXISTS (
         SELECT 1 FROM device_tokens d JOIN users u ON u.id = d.user_id
         WHERE d.token_hash = ? AND u.deleted_at IS NULL)
       ON CONFLICT (browser_token_hash) DO NOTHING`,
    )
    .bind(input.id, input.browserTokenHash, input.createdAt, input.browserTokenHash)
    .run();

  const user = await findUserByBrowserTokenHash(db, input.browserTokenHash);
  if (user === null) {
    throw new Error("Anonymous user missing right after its insert");
  }

  return user;
}

/** The user who holds this Clerk user id, or null when nobody does. */
export async function findUserByClerkUserId(db: Db, clerkUserId: string): Promise<UserRow | null> {
  const result = await db
    .prepare(`SELECT ${USER_COLUMNS} FROM users WHERE clerk_user_id = ?`)
    .bind(clerkUserId)
    .all();
  const [row] = z.array(userRowSchema).parse(result.results);

  return row ?? null;
}

/** The user with this ID, or null when there is none. */
export async function findUserById(db: Db, userId: string): Promise<UserRow | null> {
  const result = await db
    .prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`)
    .bind(userId)
    .all();
  const [row] = z.array(userRowSchema).parse(result.results);

  return row ?? null;
}

const CLERK_USER_NOT_DELETED = `NOT EXISTS (
  SELECT 1 FROM deleted_clerk_users WHERE clerk_user_id_hash = ?)`;

/**
 * Creates the account user for a Clerk user id. When a concurrent request already created one,
 * that user is returned and `input.id` is not stored. Null, and nothing written, when that Clerk
 * user was deleted.
 */
export async function createAccountUser(db: Db, input: NewAccountUser): Promise<UserRow | null> {
  await db
    .prepare(
      `INSERT INTO users (id, clerk_user_id, created_at)
       SELECT ?, ?, ? WHERE ${CLERK_USER_NOT_DELETED}
       ON CONFLICT (clerk_user_id) DO NOTHING`,
    )
    .bind(input.id, input.clerkUserId, input.createdAt, input.clerkUserIdHash)
    .run();

  return findUserByClerkUserId(db, input.clerkUserId);
}

/**
 * Makes `userId`, an anonymous user, the holder of `clerkUserId`. The device that signed in has a
 * session now, so its token names nobody from here on; `settleDevicesForAccount` says which of the
 * user's other devices go on without one. False when `userId` is not anonymous or is deleted,
 * somebody else already holds `clerkUserId`, or that Clerk user was deleted; nothing is written
 * then.
 */
export async function attachAccount(db: Db, attachment: Attachment): Promise<boolean> {
  const { userId, clerkUserId, clerkUserIdHash } = attachment;
  // No statement before the last changes what this reads, so all of them run or none does.
  const mayAttach: Condition = {
    sql: `EXISTS (SELECT 1 FROM users WHERE id = ? AND clerk_user_id IS NULL AND deleted_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM users WHERE clerk_user_id = ?)
      AND ${CLERK_USER_NOT_DELETED}`,
    values: [userId, clerkUserId, clerkUserIdHash],
  };
  const results = await db.batch([
    ...settleDevicesForAccount(db, attachment, mayAttach),
    db
      .prepare(
        `UPDATE users SET clerk_user_id = ?, browser_token_hash = NULL
         WHERE id = ? AND ${mayAttach.sql}`,
      )
      .bind(clerkUserId, userId, ...mayAttach.values),
  ]);

  return results.at(-1)?.meta.changes === 1;
}

/** The stories in which both users are writers who have not left. */
export async function storiesWithBothActive(
  db: Db,
  userId: string,
  otherUserId: string,
): Promise<string[]> {
  const result = await db
    .prepare(
      `SELECT p.story_id AS storyId FROM participants p
       JOIN participants other ON other.story_id = p.story_id
         AND other.user_id = ? AND other.left_at IS NULL
       WHERE p.user_id = ? AND p.left_at IS NULL
       ORDER BY p.story_id`,
    )
    .bind(otherUserId, userId)
    .all();

  return z
    .array(participantStoryIdRowSchema)
    .parse(result.results)
    .map(({ storyId }) => storyId);
}

/**
 * Keeps the time the user agreed to send story text to the AI, unless a yes is already stored.
 * False when there is no such user, or they are deleted.
 */
export async function saveSuggestionConsent(db: Db, userId: string, now: number): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE users SET suggestion_consent_at = COALESCE(suggestion_consent_at, ?)
       WHERE id = ? AND deleted_at IS NULL`,
    )
    .bind(now, userId)
    .run();

  return result.meta.changes === 1;
}

/**
 * Clears the user's suggestion consent, if there is one. False when there is no such user, or they
 * are deleted.
 */
export async function withdrawSuggestionConsent(db: Db, userId: string): Promise<boolean> {
  const result = await db
    .prepare("UPDATE users SET suggestion_consent_at = NULL WHERE id = ? AND deleted_at IS NULL")
    .bind(userId)
    .run();

  return result.meta.changes === 1;
}

// The name another user has in the same story. That user has one name there, on each of their rows.
const NAME_OF_OTHER_USER = `(display_name, display_name_key) = (
  SELECT display_name, display_name_key FROM participants other
  WHERE other.story_id = participants.story_id AND other.user_id = ? LIMIT 1)`;

/**
 * Hands everything `from` has to `intoUserId` and deletes `from`, in one batch. The two users must
 * not both be active in one story: a user has one active participant per story, and the batch fails
 * whole if that would break. Every story keeps the name it shows. Where both users have a
 * participant, the one who has not left gives the name, and otherwise that of `intoUserId` does. The
 * default name of `intoUserId` stays; it takes that of `from` only when it has none. Suggestion
 * consent is not handed on: the answer of `intoUserId` stands. Repeating it after it succeeded
 * changes nothing.
 *
 * In a story where `from` has left and `intoUserId` is active, a passage by `from` becomes a passage
 * by the active participant, so the last contributor moves to that participant too. Otherwise the
 * turn could pass straight back to the person who just wrote.
 *
 * `reason` says why they merge, and so which devices of either go on as `intoUserId`
 * (`deviceTokenRepo.ts`). Two accounts never merge. A merge for a handover also marks it used.
 *
 * `from` is the row as read before the batch: its default name is cleared, which tells the last
 * steps that the others ran, and handed on from the values read. False when `from` no longer has the
 * default name it was read with, when just one of the two users is suspended, when either is
 * deleted, when `from` has an account, when the handover no longer holds, or when `from` is gone;
 * nothing is written then, and the caller reads both again.
 */
export async function mergeUserInto(
  db: Db,
  from: UserRow,
  intoUserId: string,
  reason: MergeReason,
): Promise<boolean> {
  // Every step before the name moves runs only while `from` still has the name it was read with,
  // while either both users are suspended or neither is, and while neither is deleted. The first
  // catches `from` being named or renamed after the read. The second catches a suspension that would
  // leave one of them in a story, so the caller takes both out first. The third keeps what belongs
  // to a deleted user from moving. `mergeIsSafe` adds what the reason for the merge needs. The steps
  // after the name go only once it is gone.
  const isSafe = mergeIsSafe(reason, from.id, intoUserId);
  const bothOrNeitherSuspended = `(SELECT suspended_at IS NULL FROM users WHERE id = ?)
    IS (SELECT suspended_at IS NULL FROM users WHERE id = ?)
    AND NOT EXISTS (SELECT 1 FROM users WHERE id IN (?, ?) AND deleted_at IS NOT NULL)
    AND ${isSafe.sql}`;
  const asRead = `EXISTS (SELECT 1 FROM users WHERE id = ? AND display_name_key IS ?)
    AND ${bothOrNeitherSuspended}`;
  const pairValues = [from.id, intoUserId, from.id, intoUserId, ...isSafe.values];
  const readValues = [from.id, from.displayNameKey, ...pairValues];
  const whenAsRead: Condition = { sql: asRead, values: readValues };
  const pair = { fromUserId: from.id, intoUserId };
  const nameCleared = `EXISTS (SELECT 1 FROM users WHERE id = ? AND display_name_key IS NULL)
    AND ${bothOrNeitherSuspended}`;
  const clearedValues = [from.id, ...pairValues];

  const results = await db.batch([
    db
      .prepare(
        `UPDATE stories SET last_contributor_position = (
           SELECT position FROM participants
           WHERE story_id = stories.id AND user_id = ? AND left_at IS NULL)
         WHERE EXISTS (
             SELECT 1 FROM participants
             WHERE story_id = stories.id AND user_id = ? AND left_at IS NULL)
           AND EXISTS (
             SELECT 1 FROM participants
             WHERE story_id = stories.id AND user_id = ? AND left_at IS NOT NULL
               AND position = stories.last_contributor_position)
           AND ${asRead}`,
      )
      .bind(intoUserId, intoUserId, from.id, ...readValues),
    db
      .prepare(`UPDATE passages SET author_id = ? WHERE author_id = ? AND ${asRead}`)
      .bind(intoUserId, from.id, ...readValues),
    nameUnnamedParticipants(db, from.id, asRead, ...readValues),
    nameUnnamedParticipants(db, intoUserId, asRead, ...readValues),
    // One user has one name in one story, however many participants of theirs it holds.
    db
      .prepare(
        `UPDATE participants SET ${NAME_OF_OTHER_USER}
         WHERE user_id = ? AND left_at IS NOT NULL AND story_id IN (
           SELECT story_id FROM participants WHERE user_id = ?) AND ${asRead}`,
      )
      .bind(intoUserId, from.id, intoUserId, ...readValues),
    db
      .prepare(
        `UPDATE participants SET ${NAME_OF_OTHER_USER}
         WHERE user_id = ? AND story_id IN (
           SELECT story_id FROM participants WHERE user_id = ? AND left_at IS NULL) AND ${asRead}`,
      )
      .bind(from.id, intoUserId, from.id, ...readValues),
    db
      .prepare(`UPDATE participants SET user_id = ? WHERE user_id = ? AND ${asRead}`)
      .bind(intoUserId, from.id, ...readValues),
    // Before the push addresses: a device that stops takes those with it.
    ...moveDevices(db, reason, pair, whenAsRead),
    db
      .prepare(`UPDATE push_subscriptions SET user_id = ? WHERE user_id = ? AND ${asRead}`)
      .bind(intoUserId, from.id, ...readValues),
    db
      .prepare(`UPDATE store_app_push_tokens SET user_id = ? WHERE user_id = ? AND ${asRead}`)
      .bind(intoUserId, from.id, ...readValues),
    // OR IGNORE skips a move that would duplicate a pair or make a user block itself. Those rows
    // still point at `from`, and the delete below removes them before the user row goes.
    db
      .prepare(`UPDATE OR IGNORE blocks SET user_id = ? WHERE user_id = ? AND ${asRead}`)
      .bind(intoUserId, from.id, ...readValues),
    db
      .prepare(
        `UPDATE OR IGNORE blocks SET blocked_user_id = ? WHERE blocked_user_id = ? AND ${asRead}`,
      )
      .bind(intoUserId, from.id, ...readValues),
    db
      .prepare(`DELETE FROM blocks WHERE (user_id = ? OR blocked_user_id = ?) AND ${asRead}`)
      .bind(from.id, from.id, ...readValues),
    db
      .prepare(`UPDATE legal_document_acceptances SET user_id = ? WHERE user_id = ? AND ${asRead}`)
      .bind(intoUserId, from.id, ...readValues),
    // A user reports a passage once, so OR IGNORE leaves a report both users made, and the delete
    // removes it, as for blocks. A closed one of the account user's goes first, to keep an open one.
    db
      .prepare(
        `DELETE FROM reports WHERE reporter_id = ? AND status = 'closed' AND passage_id IN (
           SELECT passage_id FROM reports WHERE reporter_id = ? AND status = 'open')
           AND ${asRead}`,
      )
      .bind(intoUserId, from.id, ...readValues),
    db
      .prepare(`UPDATE OR IGNORE reports SET reporter_id = ? WHERE reporter_id = ? AND ${asRead}`)
      .bind(intoUserId, from.id, ...readValues),
    db
      .prepare(`DELETE FROM reports WHERE reporter_id = ? AND ${asRead}`)
      .bind(from.id, ...readValues),
    ...handoverMoves(db, reason, pair, whenAsRead),
    db
      .prepare(
        `UPDATE users SET display_name = NULL, display_name_key = NULL
         WHERE id = ? AND display_name_key IS ? AND ${bothOrNeitherSuspended}`,
      )
      .bind(from.id, from.displayNameKey, ...pairValues),
    db
      .prepare(
        `UPDATE users SET display_name = ?, display_name_key = ?
         WHERE id = ? AND display_name IS NULL AND ${nameCleared}`,
      )
      .bind(from.displayName, from.displayNameKey, intoUserId, ...clearedValues),
    db.prepare(`DELETE FROM users WHERE id = ? AND ${nameCleared}`).bind(from.id, ...clearedValues),
  ]);

  const deleted = results.at(-1);
  if (deleted === undefined) {
    throw new Error("D1 batch returned no result for the delete");
  }

  return deleted.meta.changes === 1;
}

/**
 * Marks a user suspended, keeping the time of an earlier suspension. False when there is no such
 * user, or they are deleted.
 */
export async function suspendUser(db: Db, userId: string, now: number): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE users SET suspended_at = COALESCE(suspended_at, ?)
       WHERE id = ? AND deleted_at IS NULL`,
    )
    .bind(now, userId)
    .run();

  return result.meta.changes === 1;
}

/** Clears a user's suspension. False when there is no such user, or they are deleted. */
export async function unsuspendUser(db: Db, userId: string): Promise<boolean> {
  const result = await db
    .prepare("UPDATE users SET suspended_at = NULL WHERE id = ? AND deleted_at IS NULL")
    .bind(userId)
    .run();

  return result.meta.changes === 1;
}

/** The first `limit` stories the user is a writer in. */
export async function storiesOfActiveWriter(
  db: Db,
  userId: string,
  limit: number,
): Promise<string[]> {
  const result = await db
    .prepare(
      `SELECT story_id AS storyId FROM participants
       WHERE user_id = ? AND left_at IS NULL ORDER BY story_id LIMIT ?`,
    )
    .bind(userId, limit)
    .all();

  return z
    .array(participantStoryIdRowSchema)
    .parse(result.results)
    .map(({ storyId }) => storyId);
}
