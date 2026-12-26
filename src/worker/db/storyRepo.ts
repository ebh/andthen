/**
 * The SQL for stories, participants and passages. D1 has no interactive transactions, so a write that
 * touches the turn is one statement or one `db.batch()`, both atomic, and takes effect only while the
 * story is still at the `turn_version` the caller loaded. A write that loses a race changes nothing
 * and reports it, and the route answers 409.
 * A participant's last read passage is not turn state: `saveLastReadPassage` leaves the version
 * alone, and only ever moves the passage forward.
 * docs/turn-persistence.md says why the guard uses the loaded version.
 */
import { z } from "zod";

import type { TurnState } from "../../shared/turnOrder";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import {
  myStoryRowSchema,
  openingRowSchema,
  participantRowSchema,
  passageRowSchema,
  storyPassageRowSchema,
  storyRowSchema,
  storyWriterRowSchema,
  type OpeningRow,
  type ParticipantRow,
  type StoryRow,
} from "./rows";
import type {
  AddParticipantInput,
  AppendPassageInput,
  CreateStoryInput,
  LeaveStoryInput,
  LoadedStory,
  LoadedStoryWithPassages,
  MyStoryRows,
  NewDisplayName,
  NewParticipant,
  RejoinStoryInput,
} from "./typeSchemas";
import { insertStoryLegalDocumentAcceptance } from "./legalDocumentAcceptanceRepo";
import { findUserByDisplayNameKey } from "./userRepo";

/** The two D1 methods the repo uses, so a test can hand it a stand-in. */
export type Db = Pick<D1Database, "prepare" | "batch">;

/**
 * `id_taken`: the story ID is already stored. `name_taken`: another user holds the display name.
 * `refused`: the creator was suspended or deleted since they were read.
 */
export type CreateStoryResult = "created" | "id_taken" | "name_taken" | "refused";

/** `refused`: the story moved on or is full. `name_taken`: another user holds the display name. */
export type AddParticipantResult = "saved" | "refused" | "name_taken";

const STORY_COLUMNS = `id, created_at AS createdAt, current_position AS currentPosition,
  turn_started_at AS turnStartedAt, turn_version AS turnVersion,
  last_contributor_position AS lastContributorPosition`;

// A deleted user has no name. Every query that joins `users` for one takes it from here.
function shownName(users: string): string {
  return `CASE WHEN ${users}.deleted_at IS NULL THEN ${users}.display_name ELSE 'Deleted user' END`;
}

const PARTICIPANT_COLUMNS = `p.id, ${shownName("u")} AS displayName, p.position,
  p.user_id AS userId, p.left_at AS leftAt, p.last_read_passage_id AS lastReadPassageId`;

/** The story and its participants from one snapshot, or null for an unknown ID. */
export async function loadStory(db: Db, storyId: string): Promise<LoadedStory | null> {
  const results = await db.batch([selectStory(db, storyId), selectParticipants(db, storyId)]);

  return toLoadedStory(
    rowsAt(results, 0, z.array(storyRowSchema)),
    rowsAt(results, 1, z.array(participantRowSchema)),
  );
}

/** As `loadStory`, plus the passages oldest first, all from one snapshot. */
export async function loadStoryWithPassages(
  db: Db,
  storyId: string,
): Promise<LoadedStoryWithPassages | null> {
  const results = await db.batch([
    selectStory(db, storyId),
    selectParticipants(db, storyId),
    db
      .prepare(
        `SELECT p.id, p.author_id AS authorId, ${shownName("u")} AS authorName,
           u.deleted_at IS NOT NULL AS authorDeleted,
           ${readerText("p")} AS text, ${isRemoved("p")} AS removed,
           p.starts_paragraph AS startsParagraph, p.created_at AS createdAt
         FROM passages p JOIN users u ON u.id = p.author_id
         WHERE p.story_id = ? ORDER BY p.seq`,
      )
      .bind(storyId),
  ]);

  const loaded = toLoadedStory(
    rowsAt(results, 0, z.array(storyRowSchema)),
    rowsAt(results, 1, z.array(participantRowSchema)),
  );

  return loaded === null
    ? null
    : { loaded, passages: rowsAt(results, 2, z.array(passageRowSchema)) };
}

// The guarded writes of a new story, passage or participant test this, so that a request that read
// the user before they were suspended or deleted writes nothing.
const USER_MAY_WRITE = `EXISTS (
  SELECT 1 FROM users WHERE id = ? AND suspended_at IS NULL AND deleted_at IS NULL)`;

// Every query that reads a passage's text for someone in the app goes through these two, so that a
// removed passage's text never leaves the database for a reader.
function readerText(table: string): string {
  return `CASE WHEN ${table}.removed_at IS NULL THEN ${table}.text ELSE '' END`;
}

function isRemoved(table: string): string {
  return `${table}.removed_at IS NOT NULL`;
}

// The stories a user is in: the ones where a participant row of theirs has not left.
const STORIES_OF_USER = `SELECT story_id FROM participants
  WHERE user_id = ? AND left_at IS NULL`;

/** The stories a user is in and has not left, from one snapshot, in no particular order. */
export async function loadMyStories(db: Db, userId: string): Promise<MyStoryRows> {
  const results = await db.batch([
    db
      .prepare(
        `SELECT ${STORY_COLUMNS},
           (SELECT me.position FROM participants me
            WHERE me.story_id = stories.id AND me.user_id = ? AND me.left_at IS NULL)
             AS myPosition
         FROM stories WHERE id IN (${STORIES_OF_USER})`,
      )
      .bind(userId, userId),
    db
      .prepare(
        `SELECT p.story_id AS storyId, ${shownName("u")} AS displayName, p.position
         FROM participants p JOIN users u ON u.id = p.user_id
         WHERE p.left_at IS NULL AND p.story_id IN (${STORIES_OF_USER})
         ORDER BY p.story_id, p.position`,
      )
      .bind(userId),
    db
      .prepare(
        `SELECT p.story_id AS storyId, MAX(p.created_at) AS latestAt,
           (SELECT ${readerText("o")} FROM passages o
            WHERE o.story_id = p.story_id AND o.seq = 1) AS opening,
           (SELECT ${isRemoved("o")} FROM passages o
            WHERE o.story_id = p.story_id AND o.seq = 1) AS openingRemoved,
           (SELECT o.author_id FROM passages o WHERE o.story_id = p.story_id AND o.seq = 1)
             AS openingAuthorId
         FROM passages p WHERE p.story_id IN (${STORIES_OF_USER})
         GROUP BY p.story_id`,
      )
      .bind(userId),
  ]);

  return {
    stories: rowsAt(results, 0, z.array(myStoryRowSchema)),
    writers: rowsAt(results, 1, z.array(storyWriterRowSchema)),
    passages: rowsAt(results, 2, z.array(storyPassageRowSchema)),
  };
}

/**
 * Inserts a story with its creator, their legal document acceptance and the opening passage, and
 * gives the creator's user their display name when `displayName` is set. Nothing is written for
 * `id_taken`, so the caller retries with a new ID, or for `name_taken`.
 */
export async function createStory(db: Db, input: CreateStoryInput): Promise<CreateStoryResult> {
  const { storyId, now, state, creator, displayName, opening, legalDocumentAcceptance } = input;

  let written = 0;
  try {
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO stories (id, created_at, current_position, turn_started_at, turn_version,
             last_contributor_position) SELECT ?, ?, ?, ?, ?, ? WHERE ${USER_MAY_WRITE}`,
        )
        .bind(
          storyId,
          now,
          state.currentPosition,
          state.turnStartedAt,
          state.turnVersion,
          state.lastContributorPosition,
          creator.userId,
        ),
      insertParticipant(db, storyId, state.turnVersion, creator, now),
      takeDisplayName(db, storyId, creator, displayName),
      insertStoryLegalDocumentAcceptance(
        db,
        legalDocumentAcceptance,
        creator.id,
        state.turnVersion,
      ),
      db
        .prepare(
          `INSERT INTO passages (id, story_id, author_id, seq, text, starts_paragraph, created_at)
           SELECT ?, ?, ?, 1, ?, 1, ? WHERE ${USER_MAY_WRITE}`,
        )
        .bind(opening.id, storyId, creator.userId, opening.text, now, creator.userId),
    ]);
    written = changesAt(results, 0);
  } catch (error) {
    // The batch is atomic, so a failed one leaves nothing behind. If the ID is already stored,
    // the story insert collided; if another user holds the name, the name update did. Any other
    // failure is not ours to swallow. Asking the database avoids depending on the wording of the
    // driver's constraint error.
    if (await storyExists(db, storyId)) {
      return "id_taken";
    }
    if (await isHeldByAnotherUser(db, displayName, creator.userId)) {
      return "name_taken";
    }
    throw error;
  }

  return written === 1 ? "created" : "refused";
}

/** Appends a passage and saves the turn that follows it. False when the story moved on. */
export async function appendPassage(db: Db, input: AppendPassageInput): Promise<boolean> {
  const { storyId, loadedVersion, next, passage } = input;

  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO passages (id, story_id, author_id, seq, text, starts_paragraph, created_at)
         SELECT ?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM passages WHERE story_id = ?),
           ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)
           AND ${USER_MAY_WRITE}`,
      )
      .bind(
        passage.id,
        storyId,
        passage.authorId,
        storyId,
        passage.text,
        passage.startsParagraph ? 1 : 0,
        passage.createdAt,
        storyId,
        loadedVersion,
        passage.authorId,
      ),
    // The insert can refuse alone (a suspended author), and the turn must not move without it.
    updateTurn(db, storyId, loadedVersion, next, "", passage.id),
  ]);

  return changesAt(results, 1) === 1;
}

/** Saves a new turn state, for a skip. False when the story moved on. */
export async function saveTurn(
  db: Db,
  storyId: string,
  loadedVersion: number,
  next: TurnState,
): Promise<boolean> {
  const result = await updateTurn(db, storyId, loadedVersion, next).run();

  return result.meta.changes === 1;
}

/**
 * Adds a participant with their legal document acceptance, gives their user the display name when
 * `displayName` is set, and saves the turn state their join produced. `refused` when the story
 * moved on or already has MAX_PARTICIPANTS; nothing is written then, so the route tells the two
 * apart.
 */
export async function addParticipant(
  db: Db,
  input: AddParticipantInput,
): Promise<AddParticipantResult> {
  const { storyId, loadedVersion, next, participant, displayName, joinedAt } = input;
  const { legalDocumentAcceptance } = input;

  try {
    const results = await db.batch([
      insertParticipant(db, storyId, loadedVersion, participant, joinedAt),
      takeDisplayName(db, storyId, participant, displayName),
      insertStoryLegalDocumentAcceptance(
        db,
        legalDocumentAcceptance,
        participant.id,
        loadedVersion,
      ),
      // The insert can refuse alone (a full story), and the turn must not move without a joiner.
      updateTurn(db, storyId, loadedVersion, next, participant.id),
    ]);

    return changesAt(results, results.length - 1) === 1 ? "saved" : "refused";
  } catch (error) {
    // The batch is atomic, so a failed one leaves nothing behind. See `createStory`.
    if (await isHeldByAnotherUser(db, displayName, participant.userId)) {
      return "name_taken";
    }
    throw error;
  }
}

/**
 * Marks a participant as having left, clears their last read passage and saves the turn that
 * follows. When `carryLastReadToId` names another participant of the story, their last read passage
 * first moves forward to the leaver's if that one is further on. False when the story moved on.
 * Every statement tests the loaded version, so they succeed or fail together.
 */
export async function leaveStory(db: Db, input: LeaveStoryInput): Promise<boolean> {
  const { storyId, loadedVersion, next, participantId, leftAt, carryLastReadToId } = input;

  const results = await db.batch([
    // Reads the leaver's value inside the batch, so no save can fall between the carry and the leave.
    carryLastReadPassage(db, storyId, loadedVersion, participantId, carryLastReadToId),
    db
      .prepare(
        `UPDATE participants SET left_at = ?, last_read_passage_id = NULL
         WHERE id = ? AND left_at IS NULL
           AND EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)`,
      )
      .bind(leftAt, participantId, storyId, loadedVersion),
    updateTurn(db, storyId, loadedVersion, next),
  ]);

  return changesAt(results, 2) === 1;
}

/**
 * Brings a participant who left back into the story, at the end of the turn order, and saves the
 * turn that follows, with their legal document acceptance when there is one to write. False when
 * the story moved on or already has MAX_PARTICIPANTS; nothing is written then, so the route tells
 * the two apart.
 */
export async function rejoinStory(db: Db, input: RejoinStoryInput): Promise<boolean> {
  const { storyId, loadedVersion, next, participantId, position } = input;
  const { legalDocumentAcceptance } = input;

  const results = await db.batch([
    db
      .prepare(
        `UPDATE participants SET left_at = NULL, position = ?
         WHERE id = ? AND left_at IS NOT NULL
           AND EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)
           AND (SELECT COUNT(*) FROM participants WHERE story_id = ? AND left_at IS NULL) < ?
           AND EXISTS (SELECT 1 FROM users
             WHERE users.id = participants.user_id AND users.suspended_at IS NULL
               AND users.deleted_at IS NULL)`,
      )
      .bind(position, participantId, storyId, loadedVersion, storyId, MAX_PARTICIPANTS),
    ...(legalDocumentAcceptance === null
      ? []
      : [
          insertStoryLegalDocumentAcceptance(
            db,
            legalDocumentAcceptance,
            participantId,
            loadedVersion,
          ),
        ]),
    // The update can refuse alone (a full story), and the turn must not move without the rejoiner.
    updateTurn(db, storyId, loadedVersion, next, participantId),
  ]);

  return changesAt(results, results.length - 1) === 1;
}

/**
 * Moves a participant's last read passage forward to `passageId`. A passage no further on than the
 * saved one changes nothing, and nor does a participant who has left. False when the story has no
 * such passage.
 */
export async function saveLastReadPassage(
  db: Db,
  storyId: string,
  participantId: string,
  passageId: string,
): Promise<boolean> {
  const results = await db.batch([
    db
      .prepare(
        `UPDATE participants SET last_read_passage_id = ?
         WHERE id = ? AND left_at IS NULL
           AND EXISTS (
             SELECT 1 FROM passages reached
             WHERE reached.id = ? AND reached.story_id = participants.story_id
               AND reached.seq > COALESCE(
                 (SELECT seq FROM passages WHERE id = participants.last_read_passage_id), 0))`,
      )
      .bind(passageId, participantId, passageId),
    db.prepare("SELECT 1 FROM passages WHERE id = ? AND story_id = ?").bind(passageId, storyId),
  ]);

  return results[1]?.results.length === 1;
}

/** The story's first passage. Every story has one, so a missing one is a bug. */
export async function loadOpening(db: Db, storyId: string): Promise<OpeningRow> {
  const result = await db
    .prepare(
      `SELECT author_id AS authorId, ${readerText("passages")} AS text,
         ${isRemoved("passages")} AS removed
       FROM passages WHERE story_id = ? AND seq = 1`,
    )
    .bind(storyId)
    .all();
  const [row] = z.array(openingRowSchema).parse(result.results);
  if (row === undefined) {
    throw new Error(`Story ${storyId} has no opening passage`);
  }

  return row;
}

function toLoadedStory(stories: StoryRow[], participants: ParticipantRow[]): LoadedStory | null {
  const [story] = stories;
  if (story === undefined) {
    return null;
  }

  const activeParticipants = participants.filter((participant) => participant.leftAt === null);
  const state = toTurnState(
    story,
    activeParticipants.map((participant) => participant.position),
  );
  const nextPosition = Math.max(...participants.map((participant) => participant.position)) + 1;

  return { story, participants, activeParticipants, nextPosition, state };
}

/** The stored turn state of a story whose writers, the ones who have not left, hold `activePositions`. */
export function toTurnState(story: StoryRow, activePositions: readonly number[]): TurnState {
  const base = {
    turnVersion: story.turnVersion,
    lastContributorPosition: story.lastContributorPosition,
    participantPositions: activePositions,
  };

  return story.currentPosition === null
    ? { ...base, currentPosition: null, turnStartedAt: null }
    : { ...base, currentPosition: story.currentPosition, turnStartedAt: story.turnStartedAt };
}

async function storyExists(db: Db, storyId: string): Promise<boolean> {
  const result = await db.prepare("SELECT 1 FROM stories WHERE id = ?").bind(storyId).all();

  return result.results.length > 0;
}

function selectStory(db: Db, storyId: string): D1PreparedStatement {
  return db.prepare(`SELECT ${STORY_COLUMNS} FROM stories WHERE id = ?`).bind(storyId);
}

function selectParticipants(db: Db, storyId: string): D1PreparedStatement {
  return db
    .prepare(
      `SELECT ${PARTICIPANT_COLUMNS} FROM participants p JOIN users u ON u.id = p.user_id
       WHERE p.story_id = ? ORDER BY p.position`,
    )
    .bind(storyId);
}

// Inserts only while the story is still at `loadedVersion` and has room. The version guard already
// serialises joins (each bumps it); the count is a second defence that holds even for a caller
// with a current version.
function insertParticipant(
  db: Db,
  storyId: string,
  loadedVersion: number,
  participant: NewParticipant,
  joinedAt: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO participants (id, story_id, position, user_id, joined_at)
       SELECT ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)
         AND (SELECT COUNT(*) FROM participants WHERE story_id = ? AND left_at IS NULL) < ?
         AND ${USER_MAY_WRITE}`,
    )
    .bind(
      participant.id,
      storyId,
      participant.position,
      participant.userId,
      joinedAt,
      storyId,
      loadedVersion,
      storyId,
      MAX_PARTICIPANTS,
      participant.userId,
    );
}

// Gives the participant's user their display name, once the participant row exists. A null name,
// or a user who already has one, changes nothing, so the batch has the same shape either way. The
// unique index on the key fails the whole batch when another user holds the name.
function takeDisplayName(
  db: Db,
  storyId: string,
  participant: NewParticipant,
  displayName: NewDisplayName | null,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE users SET display_name = ?, display_name_key = ?
       WHERE id = ? AND display_name IS NULL
         AND EXISTS (SELECT 1 FROM participants WHERE id = ? AND story_id = ?)`,
    )
    .bind(
      displayName?.displayName ?? null,
      displayName?.displayNameKey ?? null,
      participant.userId,
      participant.id,
      storyId,
    );
}

/**
 * Whether a user other than `userId` holds `displayName`. The user who already holds it is not
 * counted: two overlapping requests from one unnamed user both send the name, and the first to
 * write gives it to them. `userId` is null for a requester who has no user yet.
 */
export async function isHeldByAnotherUser(
  db: Db,
  displayName: NewDisplayName | null,
  userId: string | null,
): Promise<boolean> {
  if (displayName === null) {
    return false;
  }

  const holder = await findUserByDisplayNameKey(db, displayName.displayNameKey);

  return holder !== null && holder.id !== userId;
}

// Moves the last read passage of `toId` forward to that of `fromId`. A null `toId` matches no row.
function carryLastReadPassage(
  db: Db,
  storyId: string,
  loadedVersion: number,
  fromId: string,
  toId: string | null,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE participants SET last_read_passage_id =
         (SELECT last_read_passage_id FROM participants WHERE id = ?)
       WHERE id = ?
         AND EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)
         AND (SELECT theirs.seq FROM participants leaver
              JOIN passages theirs ON theirs.id = leaver.last_read_passage_id
              WHERE leaver.id = ?)
           > COALESCE((SELECT seq FROM passages WHERE id = participants.last_read_passage_id), 0)`,
    )
    .bind(fromId, toId, storyId, loadedVersion, fromId);
}

// What a turn is saved for must have been written: a participant still in the story, or a passage.
function updateTurn(
  db: Db,
  storyId: string,
  loadedVersion: number,
  next: TurnState,
  requiredParticipantId = "",
  requiredPassageId = "",
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE stories SET current_position = ?, turn_started_at = ?, turn_version = ?,
         last_contributor_position = ?
       WHERE id = ? AND turn_version = ?
         AND (? = '' OR EXISTS (SELECT 1 FROM participants WHERE id = ? AND left_at IS NULL))
         AND (? = '' OR EXISTS (SELECT 1 FROM passages WHERE id = ?))`,
    )
    .bind(
      next.currentPosition,
      next.turnStartedAt,
      next.turnVersion,
      next.lastContributorPosition,
      storyId,
      loadedVersion,
      requiredParticipantId,
      requiredParticipantId,
      requiredPassageId,
      requiredPassageId,
    );
}

export function rowsAt<T>(results: D1Result[], index: number, schema: z.ZodType<T>): T {
  const result = results[index];
  if (result === undefined) {
    throw new Error(`D1 batch returned no result at index ${String(index)}`);
  }

  return schema.parse(result.results);
}

function changesAt(results: D1Result[], index: number): number {
  const result = results[index];
  if (result === undefined) {
    throw new Error(`D1 batch returned no result at index ${String(index)}`);
  }

  return result.meta.changes;
}
