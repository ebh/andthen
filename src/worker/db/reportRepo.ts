import { z } from "zod";

import { reportedPassageRowSchema, reportIdRowSchema, type ReportedPassageRow } from "./rows";
import type { Db } from "./storyRepo";
import type { CreatedReport, NewReport } from "./typeSchemas";

/** The passage, when it is in the story and not removed. */
export async function findReportablePassage(
  db: Db,
  storyId: string,
  passageId: string,
): Promise<ReportedPassageRow | null> {
  const result = await db
    .prepare(
      `SELECT author_id AS authorId FROM passages
       WHERE id = ? AND story_id = ? AND removed_at IS NULL`,
    )
    .bind(passageId, storyId)
    .all();
  const [row] = z.array(reportedPassageRowSchema).parse(result.results);

  return row ?? null;
}

/**
 * Reports a passage. When the user has already reported it, nothing is written and the first
 * report's ID is returned. Null when the passage is no longer there to report: the insert tests
 * that itself, so no report can stay open on a passage removed meanwhile. The insert and the read
 * run in one batch, so a merge can't land between them.
 */
export async function createReport(db: Db, input: NewReport): Promise<CreatedReport | null> {
  const [inserted, selected] = await db.batch([
    db
      .prepare(
        `INSERT INTO reports (id, reporter_id, story_id, passage_id, reason, status, created_at)
         SELECT ?, ?, story_id, id, ?, 'open', ? FROM passages
         WHERE id = ? AND story_id = ? AND removed_at IS NULL
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        input.id,
        input.reporterId,
        input.reason,
        input.createdAt,
        input.passageId,
        input.storyId,
      ),
    db
      .prepare("SELECT id FROM reports WHERE reporter_id = ? AND passage_id = ?")
      .bind(input.reporterId, input.passageId),
  ]);
  const [row] = z.array(reportIdRowSchema).parse(selected?.results);

  return row === undefined ? null : { id: row.id, created: inserted?.meta.changes === 1 };
}
