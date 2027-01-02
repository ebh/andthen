/**
 * The SQL for a user's devices. An anonymous user's first device token is in
 * `users.browser_token_hash`, and every other one in `device_tokens`.
 *
 * Devices can be linked by something a stranger could have sent, a page-started link or a code, so
 * such a link is never trusted to reach an account or more stories. A user with one of those has an
 * unproven link. Before they gain either, the devices that can't be told to be theirs stop working,
 * and with them their push addresses, which nothing ties to a device, and their unused handovers,
 * which would let a stopped device back in.
 */
import type { Db } from "./storyRepo";
import type { Attachment, Condition, MergeReason } from "./typeSchemas";

/** Both, in order. */
export function both(first: Condition, second: Condition): Condition {
  return { sql: `${first.sql} AND ${second.sql}`, values: [...first.values, ...second.values] };
}

/** `sql` with `condition` added to its WHERE. */
export function prepareWhen(
  db: Db,
  sql: string,
  values: Condition["values"],
  condition: Condition,
): D1PreparedStatement {
  return db.prepare(`${sql} AND ${condition.sql}`).bind(...values, ...condition.values);
}

/** Whether a device token names one of these users, wherever it is stored. */
export function tokenNames(tokenHash: string, userIds: readonly string[]): Condition {
  const ids = userIds.map(() => "?").join(", ");

  return {
    sql: `(EXISTS (SELECT 1 FROM users WHERE browser_token_hash = ? AND id IN (${ids}))
      OR EXISTS (SELECT 1 FROM device_tokens WHERE token_hash = ? AND user_id IN (${ids})))`,
    values: [tokenHash, ...userIds, tokenHash, ...userIds],
  };
}

// SQLite works out a test that names no row of the statement once, before the statement writes. So a
// statement may delete the rows that its own test reads.
function hasUnprovenLink(userId: string): Condition {
  return {
    sql: "EXISTS (SELECT 1 FROM device_tokens WHERE user_id = ? AND linked_by <> 'app_started')",
    values: [userId],
  };
}

function hasDeviceOtherThan(userId: string, tokenHash: string): Condition {
  return {
    sql: `(EXISTS (SELECT 1 FROM users WHERE id = ? AND browser_token_hash <> ?)
      OR EXISTS (SELECT 1 FROM device_tokens WHERE user_id = ? AND token_hash <> ?))`,
    values: [userId, tokenHash, userId, tokenHash],
  };
}

function deletePushAddresses(db: Db, userId: string, when: Condition): D1PreparedStatement[] {
  return [
    prepareWhen(db, "DELETE FROM push_subscriptions WHERE user_id = ?", [userId], when),
    prepareWhen(db, "DELETE FROM store_app_push_tokens WHERE user_id = ?", [userId], when),
  ];
}

/**
 * Makes the anonymous user of `attachment` ready to hold an account: the device that signed in uses
 * its session from now on, and the others keep working unless the user has an unproven link. Each
 * statement runs only while `when` holds, which must be what the attach itself tests.
 */
export function settleDevicesForAccount(
  db: Db,
  { userId, deviceTokenHash, now }: Attachment,
  when: Condition,
): D1PreparedStatement[] {
  const unproven = hasUnprovenLink(userId);

  return [
    ...deletePushAddresses(db, userId, both(unproven, when)),
    prepareWhen(
      db,
      "DELETE FROM handovers WHERE user_id = ? AND used_by_token_hash IS NULL",
      [userId],
      when,
    ),
    keepFirstDevice(
      db,
      { from: userId, into: userId, leaving: deviceTokenHash, kept: null },
      now,
      when,
    ),
    prepareWhen(
      db,
      `DELETE FROM device_tokens WHERE user_id = ? AND (token_hash = ? OR ${unproven.sql})`,
      [userId, deviceTokenHash, ...unproven.values],
      when,
    ),
  ];
}

/** Whose devices move where. `leaving` stops by its own choice, and `kept` is the one that proved itself. */
type Move = Record<"from" | "into", string> & Record<"leaving" | "kept", string | null>;

// Whether the device in `column` goes on as the other user: the one that proved itself does, and the
// rest do while every link of theirs is proven.
function staysLinked(column: string, { from, leaving, kept }: Move): Condition {
  const unproven = hasUnprovenLink(from);

  return {
    sql: `(${column} IS ? OR (${column} IS NOT ? AND NOT ${unproven.sql}))`,
    values: [kept, leaving, ...unproven.values],
  };
}

function keepFirstDevice(db: Db, move: Move, now: number, when: Condition): D1PreparedStatement {
  return prepareWhen(
    db,
    `INSERT INTO device_tokens (token_hash, user_id, linked_by, created_at)
     SELECT browser_token_hash, ?, 'app_started', ? FROM users
     WHERE id = ? AND browser_token_hash IS NOT NULL`,
    [move.into, now, move.from],
    both(staysLinked("browser_token_hash", move), when),
  );
}

/**
 * What a merge does with the devices of `fromUserId`, and with those of `intoUserId` when they gain
 * stories. Runs before the push addresses move and before `from` is deleted.
 */
export function moveDevices(
  db: Db,
  reason: MergeReason,
  { fromUserId, intoUserId }: Record<"fromUserId" | "intoUserId", string>,
  when: Condition,
): D1PreparedStatement[] {
  const dropRest = db
    .prepare(`DELETE FROM device_tokens WHERE user_id = ? AND ${when.sql}`)
    .bind(fromUserId, ...when.values);

  if (reason.type === "empty_app") {
    const { appTokenHash, type } = reason.handover;
    const othersStop = hasDeviceOtherThan(fromUserId, appTokenHash);

    return [
      ...deletePushAddresses(db, fromUserId, both(othersStop, when)),
      linkApp(db, { appTokenHash, type, userId: intoUserId, now: reason.now }, when),
      dropRest,
    ];
  }

  const isProven = reason.type === "sign_in" || reason.handover.type === "app_started";
  const appDevices =
    reason.type === "handover" && reason.handover.appIsDevice
      ? settleAppDevices(db, intoUserId, reason.handover.appTokenHash, when)
      : [];
  if (!isProven) {
    return [...appDevices, ...deletePushAddresses(db, fromUserId, when), dropRest];
  }

  const move: Move = {
    from: fromUserId,
    into: intoUserId,
    leaving: reason.type === "sign_in" ? reason.deviceTokenHash : null,
    kept: reason.type === "sign_in" ? null : reason.handover.browserTokenHash,
  };
  const stays = staysLinked("token_hash", move);

  return [
    ...appDevices,
    ...deletePushAddresses(db, fromUserId, both(hasUnprovenLink(fromUserId), when)),
    keepFirstDevice(db, move, reason.now, when),
    prepareWhen(
      db,
      "UPDATE device_tokens SET user_id = ?, linked_by = 'app_started' WHERE user_id = ?",
      [intoUserId, fromUserId],
      both(stays, when),
    ),
    dropRest,
  ];
}

/** Makes the app's token name a user, wherever it pointed before. */
export function linkApp(
  db: Db,
  link: Record<"appTokenHash" | "type" | "userId", string> & Record<"now", number>,
  when: Condition,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO device_tokens (token_hash, user_id, linked_by, created_at)
       SELECT ?, ?, ?, ? WHERE ${when.sql}
       ON CONFLICT (token_hash) DO UPDATE SET user_id = excluded.user_id,
         linked_by = excluded.linked_by, created_at = excluded.created_at`,
    )
    .bind(link.appTokenHash, link.userId, link.type, link.now, ...when.values);
}

// The app's user is about to gain stories. With an unproven link, only this app goes on as them, and
// an anonymous user must have a token in `users`, so the app's takes the place of the stopped one.
function settleAppDevices(
  db: Db,
  userId: string,
  appTokenHash: string,
  when: Condition,
): D1PreparedStatement[] {
  const unproven = both(hasUnprovenLink(userId), when);

  return [
    ...deletePushAddresses(db, userId, unproven),
    prepareWhen(
      db,
      "DELETE FROM handovers WHERE user_id = ? AND used_by_token_hash IS NULL",
      [userId],
      unproven,
    ),
    prepareWhen(
      db,
      "UPDATE users SET browser_token_hash = ? WHERE id = ? AND clerk_user_id IS NULL",
      [appTokenHash, userId],
      unproven,
    ),
    prepareWhen(db, "DELETE FROM device_tokens WHERE user_id = ?", [userId], unproven),
  ];
}

/**
 * Makes a device token that names a user with an account name nobody, as the device has a session to
 * go by now. Leaves the token of an anonymous user alone.
 */
export async function forgetDeviceOfAccount(db: Db, tokenHash: string): Promise<void> {
  await db.batch([
    db
      .prepare(
        `DELETE FROM device_tokens WHERE token_hash = ? AND EXISTS (
           SELECT 1 FROM users WHERE id = device_tokens.user_id AND clerk_user_id IS NOT NULL)`,
      )
      .bind(tokenHash),
    db
      .prepare(
        `UPDATE users SET browser_token_hash = NULL
         WHERE browser_token_hash = ? AND clerk_user_id IS NOT NULL`,
      )
      .bind(tokenHash),
  ]);
}
