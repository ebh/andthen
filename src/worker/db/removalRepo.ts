import { z } from "zod";

import {
  changedStoryRowSchema,
  removedPassageRowSchema,
  type ChangedStoryRow,
  type RemovedPassageRow,
} from "./rows";
import { rowsAt, type Db } from "./storyRepo";

/**
 * Removes a passage, keeping its text, and closes the open reports of it in the same batch.
 * Removing a removed passage keeps the time it was first removed. Null when there is no such
 * passage.
 */
export async function removePassage(
  db: Db,
  passageId: string,
  now: number,
): Promise<RemovedPassageRow | null> {
  const results = await db.batch([
    db
      .prepare("UPDATE passages SET removed_at = COALESCE(removed_at, ?) WHERE id = ?")
      .bind(now, passageId),
    db.prepare("UPDATE reports SET status = 'closed' WHERE passage_id = ?").bind(passageId),
    selectStoryOf(db, passageId),
  ]);
  const [row] = rowsAt(results, 2, z.array(removedPassageRowSchema));

  return row ?? null;
}

// Deleting your data removes your passages and empties them, so there is nothing to bring back.
const AUTHOR_DELETED = `EXISTS (
  SELECT 1 FROM users WHERE users.id = passages.author_id AND users.deleted_at IS NOT NULL)`;

/**
 * Shows a removed passage again. Its closed reports stay closed. Null when there is none, and
 * `author_deleted`, with nothing written, when its author deleted their data.
 */
export async function restorePassage(
  db: Db,
  passageId: string,
): Promise<ChangedStoryRow | "author_deleted" | null> {
  const results = await db.batch([
    db
      .prepare(`UPDATE passages SET removed_at = NULL WHERE id = ? AND NOT ${AUTHOR_DELETED}`)
      .bind(passageId),
    selectStoryOf(db, passageId),
    db.prepare(`SELECT 1 FROM passages WHERE id = ? AND ${AUTHOR_DELETED}`).bind(passageId),
  ]);
  const [row] = rowsAt(results, 1, z.array(changedStoryRowSchema));
  if (results[2]?.results.length === 1) {
    return "author_deleted";
  }

  return row ?? null;
}

// The story a passage is in, to tell its open pages.
function selectStoryOf(db: Db, passageId: string): D1PreparedStatement {
  return db
    .prepare(
      `SELECT s.id, s.turn_version AS turnVersion, p.author_id AS authorId
       FROM passages p JOIN stories s ON s.id = p.story_id WHERE p.id = ?`,
    )
    .bind(passageId);
}
