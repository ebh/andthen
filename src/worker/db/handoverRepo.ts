/**
 * The SQL for browser-to-app handovers. A handover is used in the same batch as what it changes, and
 * every statement there tests that it still holds, so that two apps that use one at once give one
 * success.
 */
import { z } from "zod";

import { linkApp, prepareWhen, tokenNames } from "./deviceTokenRepo";
import { shownName } from "./displayNameRepo";
import {
  handoverPersonRowSchema,
  handoverRowSchema,
  type HandoverPersonRow,
  type HandoverRow,
} from "./rows";
import type { Db } from "./storyRepo";
import type { AppLink, Condition, MergeReason, NewHandover } from "./typeSchemas";

const HANDOVER_COLUMNS = `secret_hash AS secretHash, type, challenge, user_id AS userId,
  story_id AS storyId, browser_token_hash AS browserTokenHash, unsent_passage AS unsentPassage,
  used_by_token_hash AS usedByTokenHash, merged_stories AS mergedStories`;

// Nobody with an account or under suspension hands themselves over. Binds the user's ID.
const MAY_HAND_OVER = `EXISTS (SELECT 1 FROM users WHERE id = ? AND clerk_user_id IS NULL
  AND suspended_at IS NULL AND deleted_at IS NULL)`;

/**
 * Stores a handover in place of the user's unused ones of the same type. False, and nothing
 * written, when the secret is taken, or when the browser's token no longer names a user who may hand
 * over.
 */
export async function createHandover(db: Db, handover: NewHandover): Promise<boolean> {
  const { secretHash, type, userId, browserTokenHash } = handover;
  const named = tokenNames(browserTokenHash, [userId]);
  const mayCreate: Condition = {
    sql: `${MAY_HAND_OVER} AND ${named.sql}`,
    values: [userId, ...named.values],
  };
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO handovers (secret_hash, type, challenge, user_id, story_id,
           browser_token_hash, unsent_passage, created_at, expires_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${mayCreate.sql}
         ON CONFLICT (secret_hash) DO NOTHING`,
      )
      .bind(
        secretHash,
        type,
        handover.challenge,
        userId,
        handover.storyId,
        browserTokenHash,
        handover.unsentPassage,
        handover.createdAt,
        handover.expiresAt,
        ...mayCreate.values,
      ),
    db
      .prepare(
        `DELETE FROM handovers WHERE user_id = ? AND type = ? AND used_by_token_hash IS NULL
           AND secret_hash <> ?
           AND EXISTS (SELECT 1 FROM handovers WHERE secret_hash = ? AND user_id = ?)`,
      )
      .bind(userId, type, secretHash, secretHash, userId),
  ]);

  return results[0]?.meta.changes === 1;
}

/** The handover a secret names, or null when there is none or it has expired. */
export async function findHandover(
  db: Db,
  secretHash: string,
  now: number,
): Promise<HandoverRow | null> {
  const result = await db
    .prepare(`SELECT ${HANDOVER_COLUMNS} FROM handovers WHERE secret_hash = ? AND expires_at > ?`)
    .bind(secretHash, now)
    .all();
  const [row] = z.array(handoverRowSchema).parse(result.results);

  return row ?? null;
}

/** The name a user has in `storyId`, or else their default name, and how many stories they are in. */
export async function describePerson(
  db: Db,
  userId: string,
  storyId: string | null,
): Promise<HandoverPersonRow> {
  const result = await db
    .prepare(
      `SELECT COALESCE(
         (SELECT ${shownName("p", "u")} FROM participants p
          WHERE p.user_id = u.id AND p.story_id = ?
          ORDER BY p.left_at IS NOT NULL, p.position DESC LIMIT 1),
         u.display_name) AS displayName,
         (SELECT COUNT(*) FROM participants WHERE user_id = u.id AND left_at IS NULL) AS storyCount
       FROM users u WHERE u.id = ?`,
    )
    .bind(storyId, userId)
    .all();
  const [row] = z.array(handoverPersonRowSchema).parse(result.results);

  return row ?? { displayName: null, storyCount: 0 };
}

/**
 * Whether a user has nothing that a person would miss: no place in a story, even one they left, and
 * no passage. Binds the user's ID, once for each.
 */
const HAS_NOTHING = `NOT EXISTS (SELECT 1 FROM participants WHERE user_id = ?)
  AND NOT EXISTS (SELECT 1 FROM passages WHERE author_id = ?)`;

export async function hasNothing(db: Db, userId: string): Promise<boolean> {
  const result = await db.prepare(`SELECT 1 WHERE ${HAS_NOTHING}`).bind(userId, userId).all();

  return result.results.length > 0;
}

// The app that used it may pass this again, for a batch marks it used before its last statements.
function stillHolds(
  { secretHash, appTokenHash }: Pick<AppLink, "secretHash" | "appTokenHash">,
  now: number,
  userIds: readonly string[],
): Condition {
  const ids = userIds.map(() => "?").join(", ");

  return {
    sql: `EXISTS (SELECT 1 FROM handovers WHERE secret_hash = ? AND expires_at > ?
        AND (used_by_token_hash IS NULL OR used_by_token_hash = ?) AND user_id IN (${ids}))`,
    values: [secretHash, now, appTokenHash, ...userIds],
  };
}

function allOf(conditions: readonly Condition[]): Condition {
  return {
    sql: conditions.map(({ sql }) => sql).join(" AND "),
    values: conditions.flatMap(({ values }) => values),
  };
}

function isAnonymous(userId: string): Condition {
  return {
    sql: "EXISTS (SELECT 1 FROM users WHERE id = ? AND clerk_user_id IS NULL)",
    values: [userId],
  };
}

/**
 * What must hold for `fromUserId` to fold into `intoUserId`, for each reason they may. No statement
 * of the merge before the one that deletes `fromUserId` changes the answer.
 */
export function mergeIsSafe(
  reason: MergeReason,
  fromUserId: string,
  intoUserId: string,
): Condition {
  // Two devices can sign in to two accounts at once, and then both would be one person's.
  if (reason.type === "sign_in") {
    return isAnonymous(fromUserId);
  }

  const { handover, now } = reason;
  const pair = [fromUserId, intoUserId];
  const holds = [isAnonymous(fromUserId), stillHolds(handover, now, pair)];
  if (reason.type === "empty_app") {
    return allOf([
      ...holds,
      isAnonymous(intoUserId),
      { sql: HAS_NOTHING, values: [fromUserId, fromUserId] },
      tokenNames(handover.appTokenHash, pair),
    ]);
  }

  // The app's device may have been stopped since it was read, and its user gone on as a stranger.
  return allOf([
    ...holds,
    ...(handover.appIsDevice ? [tokenNames(handover.appTokenHash, [intoUserId])] : []),
  ]);
}

/**
 * What a merge does with handovers: those of the user who goes are deleted, except the one being
 * used. That one passes to the user who stays, so that the app gets its answer again.
 */
export function handoverMoves(
  db: Db,
  reason: MergeReason,
  { fromUserId, intoUserId }: Record<"fromUserId" | "intoUserId", string>,
  when: Condition,
): D1PreparedStatement[] {
  const used = reason.type === "sign_in" ? null : reason.handover;
  const movedAt =
    used === null
      ? prepareWhen(
          db,
          `UPDATE users SET moved_to_app_at = COALESCE(moved_to_app_at,
             (SELECT moved_to_app_at FROM users WHERE id = ?)) WHERE id = ?`,
          [fromUserId, intoUserId],
          when,
        )
      : noteMoved(db, intoUserId, reason.now, when);

  return [
    movedAt,
    ...(used === null
      ? []
      : [
          prepareWhen(
            db,
            `UPDATE handovers SET user_id = ?, used_by_token_hash = ?, merged_stories = ?
             WHERE secret_hash = ?`,
            [intoUserId, used.appTokenHash, reason.type === "handover" ? 1 : 0, used.secretHash],
            when,
          ),
        ]),
    prepareWhen(db, "DELETE FROM handovers WHERE user_id = ?", [fromUserId], when),
  ];
}

function noteMoved(db: Db, userId: string, now: number, when: Condition): D1PreparedStatement {
  return prepareWhen(db, "UPDATE users SET moved_to_app_at = ? WHERE id = ?", [now, userId], when);
}

/**
 * Makes an app that is nobody yet the browser's user. False, and nothing written, when the handover
 * no longer holds, its user has an account now, or the app's token names somebody else.
 */
export async function takeOverUser(db: Db, link: AppLink): Promise<boolean> {
  const { appTokenHash, userId, now } = link;
  return useHandover(
    db,
    link,
    allOf([
      { sql: MAY_HAND_OVER, values: [userId] },
      {
        sql: `NOT EXISTS (SELECT 1 FROM users WHERE browser_token_hash = ? AND id <> ?)
          AND NOT EXISTS (SELECT 1 FROM device_tokens d JOIN users u ON u.id = d.user_id
            WHERE d.token_hash = ? AND d.user_id <> ? AND u.deleted_at IS NULL)`,
        values: [appTokenHash, userId, appTokenHash, userId],
      },
    ]),
    (when) => [linkApp(db, { ...link, now }, when)],
  );
}

/**
 * Uses a handover in an app that is the browser's user already, which changes nothing else. How the
 * app came to be them stays as it was.
 */
export async function useHandoverAsSameUser(db: Db, link: AppLink): Promise<boolean> {
  return useHandover(db, link, tokenNames(link.appTokenHash, [link.userId]), () => []);
}

async function useHandover(
  db: Db,
  link: AppLink,
  also: Condition,
  changes: (when: Condition) => D1PreparedStatement[],
): Promise<boolean> {
  const when = allOf([stillHolds(link, link.now, [link.userId]), also]);
  const results = await db.batch([
    ...changes(when),
    noteMoved(db, link.userId, link.now, when),
    prepareWhen(
      db,
      "UPDATE handovers SET used_by_token_hash = ? WHERE secret_hash = ?",
      [link.appTokenHash, link.secretHash],
      when,
    ),
  ]);

  return results.at(-1)?.meta.changes === 1;
}

/** Unlinks an app from the user a handover made it. False when the app was never linked. */
export async function undoHandover(db: Db, appTokenHash: string, userId: string): Promise<boolean> {
  const isLinked: Condition = {
    sql: "EXISTS (SELECT 1 FROM device_tokens WHERE token_hash = ? AND user_id = ?)",
    values: [appTokenHash, userId],
  };
  const results = await db.batch([
    prepareWhen(db, "UPDATE users SET moved_to_app_at = NULL WHERE id = ?", [userId], isLinked),
    db
      .prepare("DELETE FROM device_tokens WHERE token_hash = ? AND user_id = ?")
      .bind(appTokenHash, userId),
  ]);

  return results.at(-1)?.meta.changes === 1;
}

/** Whether a device token is one that a handover linked, which is what can be undone. */
export async function isLinkedDevice(db: Db, tokenHash: string): Promise<boolean> {
  const result = await db
    .prepare("SELECT 1 FROM device_tokens WHERE token_hash = ?")
    .bind(tokenHash)
    .all();

  return result.results.length > 0;
}

/**
 * Deletes the handovers that have expired, and any row of a deleted user that an older Worker's
 * deletion did not know of.
 */
export async function deleteStaleHandovers(db: Db, now: number): Promise<void> {
  const ofDeletedUser = "user_id IN (SELECT id FROM users WHERE deleted_at IS NOT NULL)";
  await db.batch([
    db.prepare(`DELETE FROM handovers WHERE expires_at <= ? OR ${ofDeletedUser}`).bind(now),
    db.prepare(`DELETE FROM device_tokens WHERE ${ofDeletedUser}`),
  ]);
}
