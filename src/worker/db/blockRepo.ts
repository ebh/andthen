import { z } from "zod";

import { blockPairRowSchema, blockRowSchema, type BlockPairRow, type BlockRow } from "./rows";
import type { Db } from "./storyRepo";
import type { CreatedBlock, NewBlock } from "./typeSchemas";

/**
 * Blocks `blockedUserId` for `userId`. When the pair is already blocked, nothing is written and
 * the existing block's ID is returned, so `input.id` is not stored.
 * The insert and the read run in one batch, so a delete or a merge can't land between them. The
 * insert tests both users itself. Null, and nothing written, when either is gone or deleted.
 */
export async function createBlock(db: Db, input: NewBlock): Promise<CreatedBlock | null> {
  const [inserted, selected] = await db.batch([
    db
      .prepare(
        `INSERT INTO blocks (id, user_id, blocked_user_id, created_at)
         SELECT ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM users WHERE id IN (?, ?) AND deleted_at IS NULL) = 2
         ON CONFLICT (user_id, blocked_user_id) DO NOTHING`,
      )
      .bind(
        input.id,
        input.userId,
        input.blockedUserId,
        input.createdAt,
        input.userId,
        input.blockedUserId,
      ),
    db
      .prepare(
        "SELECT id, blocked_user_id AS blockedUserId FROM blocks WHERE user_id = ? AND blocked_user_id = ?",
      )
      .bind(input.userId, input.blockedUserId),
  ]);
  const [row] = z.array(blockRowSchema).parse(selected?.results);

  return row === undefined ? null : { id: row.id, created: inserted?.meta.changes === 1 };
}

/** Removes the block if `userId` holds it. False when there is no such block or it is another user's. */
export async function deleteBlock(db: Db, blockId: string, userId: string): Promise<boolean> {
  const result = await db
    .prepare("DELETE FROM blocks WHERE id = ? AND user_id = ?")
    .bind(blockId, userId)
    .run();

  return result.meta.changes === 1;
}

/** The blocks `userId` holds, oldest first. */
export async function listBlocks(db: Db, userId: string): Promise<BlockRow[]> {
  const result = await db
    .prepare(
      `SELECT id, blocked_user_id AS blockedUserId FROM blocks
       WHERE user_id = ? ORDER BY created_at, id`,
    )
    .bind(userId)
    .all();

  return z.array(blockRowSchema).parse(result.results);
}

/** Whether `userId` blocks `blockedUserId`. */
export async function blocksUser(db: Db, userId: string, blockedUserId: string): Promise<boolean> {
  const result = await db
    .prepare(
      "SELECT id, blocked_user_id AS blockedUserId FROM blocks WHERE user_id = ? AND blocked_user_id = ?",
    )
    .bind(userId, blockedUserId)
    .all();

  return z.array(blockRowSchema).parse(result.results).length > 0;
}

/** The blocks that any of `userIds` holds on any of `blockedUserIds`. */
export async function loadBlocksAmong(
  db: Db,
  userIds: readonly string[],
  blockedUserIds: readonly string[],
): Promise<BlockPairRow[]> {
  const result = await db
    .prepare(
      `SELECT user_id AS userId, blocked_user_id AS blockedUserId FROM blocks
       WHERE user_id IN (SELECT value FROM json_each(?))
         AND blocked_user_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(userIds), JSON.stringify(blockedUserIds))
    .all();

  return z.array(blockPairRowSchema).parse(result.results);
}
