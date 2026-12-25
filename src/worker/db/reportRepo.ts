import { z } from "zod";

import {
  reportDetailsRowSchema,
  reportedPassageRowSchema,
  reportIdRowSchema,
  type ReportDetailsRow,
  type ReportedPassageRow,
} from "./rows";
import type { Db } from "./storyRepo";
import type {
  CreatedReport,
  NewReport,
  NewSuggestionReport,
  ReportsPage,
  ReportsPageQuery,
} from "./typeSchemas";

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
 * report's ID is returned. Null when the passage is no longer there to report or the reporter is
 * deleted: the insert tests both itself, so no report can stay open on a passage removed meanwhile.
 * The insert and the read run in one batch, so a merge can't land between them.
 */
export async function createReport(db: Db, input: NewReport): Promise<CreatedReport | null> {
  const [inserted, selected] = await db.batch([
    db
      .prepare(
        `INSERT INTO reports (id, reporter_id, story_id, passage_id, reason, status, created_at)
         SELECT ?, ?, story_id, id, ?, 'open', ? FROM passages
         WHERE id = ? AND story_id = ? AND removed_at IS NULL
           AND EXISTS (SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL)
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        input.id,
        input.reporterId,
        input.reason,
        input.createdAt,
        input.passageId,
        input.storyId,
        input.reporterId,
      ),
    db
      .prepare("SELECT id FROM reports WHERE reporter_id = ? AND passage_id = ?")
      .bind(input.reporterId, input.passageId),
  ]);
  const [row] = z.array(reportIdRowSchema).parse(selected?.results);

  return row === undefined ? null : { id: row.id, created: inserted?.meta.changes === 1 };
}

/**
 * Reports a suggestion. False when the user has `limit` reports of suggestions from this story in
 * the window or is deleted, and nothing is written then. The count and the insert are one statement, so
 * concurrent reports can't both see room for one more.
 */
export async function createSuggestionReport(db: Db, input: NewSuggestionReport): Promise<boolean> {
  const { id, reporterId, storyId, suggestionText, reason, createdAt, windowMs, limit } = input;

  const result = await db
    .prepare(
      `INSERT INTO reports (id, reporter_id, story_id, suggestion_text, reason, status, created_at)
       SELECT ?, ?, ?, ?, ?, 'open', ?
       WHERE (SELECT COUNT(*) FROM reports
              WHERE reporter_id = ? AND story_id = ? AND suggestion_text IS NOT NULL
                AND created_at > ?) < ?
         AND EXISTS (SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL)`,
    )
    .bind(
      id,
      reporterId,
      storyId,
      suggestionText,
      reason,
      createdAt,
      reporterId,
      storyId,
      createdAt - windowMs,
      limit,
      reporterId,
    )
    .run();

  return result.meta.changes === 1;
}

// The one query that reads a passage's text whether or not it was removed.
const OPEN_REPORTS = `SELECT r.id, r.reporter_id AS reporterId, r.story_id AS storyId, r.reason,
    r.created_at AS createdAt, r.passage_id AS passageId, r.suggestion_text AS suggestionText,
    p.author_id AS authorId, p.text, p.created_at AS passageCreatedAt
  FROM reports r LEFT JOIN passages p ON p.id = r.passage_id
  WHERE r.status = 'open'`;

/** The report while it is open, with what it is about. */
export async function findOpenReport(db: Db, reportId: string): Promise<ReportDetailsRow | null> {
  const result = await db.prepare(`${OPEN_REPORTS} AND r.id = ?`).bind(reportId).all();
  const [row] = z.array(reportDetailsRowSchema).parse(result.results);

  return row ?? null;
}

/** One page of the open reports, oldest first. Null when `after` names no report. */
export async function listOpenReports(
  db: Db,
  { limit, after }: ReportsPageQuery,
): Promise<ReportsPage | null> {
  if (after !== null && !(await reportExists(db, after))) {
    return null;
  }

  // One more than the page, to tell whether another follows.
  const rows = await (
    after === null
      ? db.prepare(`${OPEN_REPORTS} ORDER BY r.created_at, r.id LIMIT ?`).bind(limit + 1)
      : db
          .prepare(
            `${OPEN_REPORTS} AND (r.created_at, r.id) > (
               SELECT created_at, id FROM reports WHERE id = ?)
             ORDER BY r.created_at, r.id LIMIT ?`,
          )
          .bind(after, limit + 1)
  ).all();
  const found = z.array(reportDetailsRowSchema).parse(rows.results);
  const reports = found.slice(0, limit);

  return { reports, nextCursor: found.length > limit ? (reports.at(-1)?.id ?? null) : null };
}

async function reportExists(db: Db, reportId: string): Promise<boolean> {
  const result = await db.prepare("SELECT id FROM reports WHERE id = ?").bind(reportId).all();

  return result.results.length > 0;
}

/** False when there is no such report. Closing a closed report changes nothing. */
export async function closeReport(db: Db, reportId: string): Promise<boolean> {
  const result = await db
    .prepare("UPDATE reports SET status = 'closed' WHERE id = ?")
    .bind(reportId)
    .run();

  return result.meta.changes === 1;
}
