import { z } from "zod";

import { legalDocumentAcceptanceRowSchema, type LegalDocumentAcceptanceRow } from "./rows";
import type { Db } from "./storyRepo";
import type { NewLegalDocumentAcceptance } from "./typeSchemas";

const INSERT_COLUMNS = `INSERT INTO legal_document_acceptances
  (id, user_id, legal_document_id, version, story_id, accepted_at)`;

/**
 * Records one legal document acceptance. Rows are never updated, and go only when their user
 * deletes their data. False, and nothing written, when there is no such user or they are deleted.
 */
export async function saveLegalDocumentAcceptance(
  db: Db,
  input: NewLegalDocumentAcceptance,
): Promise<boolean> {
  const result = await db
    .prepare(
      `${INSERT_COLUMNS}
       SELECT ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL)`,
    )
    .bind(
      input.id,
      input.userId,
      input.legalDocumentId,
      input.version,
      input.storyId,
      input.acceptedAt,
      input.userId,
    )
    .run();

  return result.meta.changes === 1;
}

/**
 * The insert of a legal document acceptance given with a join, for the batch that writes the
 * participant: the story's copyright terms, and the terms of service when they are sent too. It
 * writes a row only while that participant is in the story and the story is still at
 * `loadedVersion`, so it goes after the participant's write and before the turn's.
 */
export function insertParticipantLegalDocumentAcceptance(
  db: Db,
  acceptance: NewLegalDocumentAcceptance,
  participantId: string,
  loadedVersion: number,
): D1PreparedStatement {
  return db
    .prepare(
      `${INSERT_COLUMNS}
       SELECT ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM participants p
           JOIN stories s ON s.id = p.story_id JOIN users u ON u.id = p.user_id
         WHERE p.id = ? AND p.left_at IS NULL AND s.turn_version = ?
           AND u.suspended_at IS NULL AND u.deleted_at IS NULL)`,
    )
    .bind(
      acceptance.id,
      acceptance.userId,
      acceptance.legalDocumentId,
      acceptance.version,
      acceptance.storyId,
      acceptance.acceptedAt,
      participantId,
      loadedVersion,
    );
}

/** The legal document acceptances a user gave for one story. */
export async function loadStoryLegalDocumentAcceptances(
  db: Db,
  userId: string,
  storyId: string,
): Promise<LegalDocumentAcceptanceRow[]> {
  const result = await db
    .prepare(
      `SELECT legal_document_id AS legalDocumentId, version FROM legal_document_acceptances
       WHERE user_id = ? AND story_id = ?`,
    )
    .bind(userId, storyId)
    .all();

  return z.array(legalDocumentAcceptanceRowSchema).parse(result.results);
}

/** The legal document acceptances a user gave with no story, so for per-user legal documents. */
export async function loadPerUserLegalDocumentAcceptances(
  db: Db,
  userId: string,
): Promise<LegalDocumentAcceptanceRow[]> {
  const result = await db
    .prepare(
      `SELECT legal_document_id AS legalDocumentId, version FROM legal_document_acceptances
       WHERE user_id = ? AND story_id IS NULL`,
    )
    .bind(userId)
    .all();

  return z.array(legalDocumentAcceptanceRowSchema).parse(result.results);
}
