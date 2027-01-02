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

import type { Reservation, TurnState } from "../../shared/turnOrder";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import {
  myStoryRowSchema,
  nameInStoryRowSchema,
  openingRowSchema,
  storyOpeningRowSchema,
  lastPassageRowSchema,
  participantRowSchema,
  passageRowSchema,
  sentRequestRowSchema,
  storyPassageRowSchema,
  storyRowSchema,
  storyWriterRowSchema,
  type NameInStoryRow,
  type OpeningRow,
  type ParticipantRow,
  type StoryRow,
  type PassageRow,
  type SentRequestRow,
} from "./rows";
import type {
  AddParticipantInput,
  AppendPassageInput,
  Arrival,
  CreateStoryInput,
  LeaveStoryInput,
  LoadedStory,
  LoadedStoryWithPassages,
  MyStoryRows,
  NewDisplayName,
  NewParticipant,
  RejoinStoryInput,
  NamedPassage,
  SaveTurnInput,
  TurnUpdate,
  ReservationBoxInput,
  StoryOutline,
} from "./typeSchemas";
import { carryNameFromStory, changeDefaultName, nameIsFree, shownName } from "./displayNameRepo";
import { insertParticipantLegalDocumentAcceptance } from "./legalDocumentAcceptanceRepo";

/** The two D1 methods the repo uses, so a test can hand it a stand-in. */
export type Db = Pick<D1Database, "prepare" | "batch">;

/**
 * `id_taken`: the story ID is already stored. `refused`: the creator was suspended or deleted since
 * they were read.
 */
export type CreateStoryResult = "created" | "id_taken" | "refused";

// A Worker from before reserved turns gives a joiner the reserved place, which ends the reservation.
const FREE_RESERVED_POSITION = `CASE WHEN NOT EXISTS (
    SELECT 1 FROM participants seated
    WHERE seated.story_id = stories.id AND seated.position = stories.reserved_position)
  THEN reserved_position END`;

const STORY_COLUMNS = `id, created_at AS createdAt, current_position AS currentPosition,
  turn_started_at AS turnStartedAt, turn_version AS turnVersion,
  last_contributor_position AS lastContributorPosition,
  reserved_user_id AS reservedUserId, ${FREE_RESERVED_POSITION} AS reservedPosition,
  reserved_until AS reservedUntil, reserved_emptied_at AS reservedEmptiedAt,
  writing_turn_started_at AS writingTurnStartedAt`;

const PARTICIPANT_COLUMNS = `p.id, ${shownName("p", "u")} AS displayName,
  p.display_name_key AS displayNameKey, p.position,
  p.user_id AS userId, p.left_at AS leftAt, p.last_read_passage_id AS lastReadPassageId`;

/** The story and its participants from one snapshot, or null for an unknown ID. */
export async function loadStory(db: Db, storyId: string): Promise<LoadedStory | null> {
  const results = await db.batch([selectStory(db, storyId), selectParticipants(db, storyId)]);

  return toLoadedStory(
    rowsAt(results, 0, z.array(storyRowSchema)),
    rowsAt(results, 1, z.array(participantRowSchema)),
  );
}

/**
 * As `loadStory`, plus the passages oldest first, all from one snapshot. Each passage has the name
 * its author has in this story.
 */
export async function loadStoryWithPassages(
  db: Db,
  storyId: string,
): Promise<LoadedStoryWithPassages | null> {
  const results = await db.batch([
    selectStory(db, storyId),
    selectParticipants(db, storyId),
    db
      .prepare(
        `SELECT p.id, p.author_id AS authorId, u.deleted_at IS NOT NULL AS authorDeleted,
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
  if (loaded === null) {
    return null;
  }

  const passages = rowsAt(results, 2, z.array(passageRowSchema)).map((passage) =>
    withAuthorName(passage, loaded.participants),
  );

  return { loaded, passages };
}

function withAuthorName(
  passage: PassageRow,
  participants: readonly ParticipantRow[],
): NamedPassage {
  const author = participantOfUser(participants, passage.authorId);
  if (author === undefined) {
    throw new Error(`The author of passage ${passage.id} never joined its story`);
  }

  return { ...passage, authorName: author.displayName };
}

/**
 * The participant a user is in the story: the one who has not left, else the one that joined last.
 * A merge can leave a user with more than one. Positions only grow, so the highest joined last.
 */
export function participantOfUser(
  participants: readonly ParticipantRow[],
  userId: string,
): ParticipantRow | undefined {
  const rows = participants.filter((p) => p.userId === userId);

  return rows.find((p) => p.leftAt === null) ?? rows.at(-1);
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
        `SELECT p.story_id AS storyId, ${shownName("p", "u")} AS displayName, p.position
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
 * Inserts a story with its creator, under the name they have in it, their legal document acceptance
 * and the opening passage. Nothing is written for `id_taken`, so the caller retries with a new ID.
 */
export async function createStory(db: Db, input: CreateStoryInput): Promise<CreateStoryResult> {
  const { storyId, now, state, creator, displayName, opening, requestId = null } = input;
  const { legalDocumentAcceptance, termsAcceptances = [] } = input;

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
      insertParticipant(db, storyId, state.turnVersion, creator, displayName, now),
      ...carryNameFromStory(db, creator, displayName),
      ...[legalDocumentAcceptance, ...termsAcceptances].map((acceptance) =>
        insertParticipantLegalDocumentAcceptance(db, acceptance, creator.id, state.turnVersion),
      ),
      db
        .prepare(
          `INSERT INTO passages (id, story_id, author_id, seq, text, starts_paragraph, created_at,
             request_id)
           SELECT ?, ?, ?, 1, ?, 1, ?, ? WHERE ${USER_MAY_WRITE}`,
        )
        .bind(opening.id, storyId, creator.userId, opening.text, now, requestId, creator.userId),
    ]);
    written = changesAt(results, 0);
  } catch (error) {
    // The batch is atomic, so a failed one leaves nothing behind. If the ID is already stored,
    // the story insert collided. Any other failure is not ours to swallow. Asking the database
    // avoids depending on the wording of the driver's constraint error.
    if (await storyExists(db, storyId)) {
      return "id_taken";
    }
    throw error;
  }

  return written === 1 ? "created" : "refused";
}

/** The ID of the story's newest passage, or null for an unknown story. */
export async function findNewestPassageId(db: Db, storyId: string): Promise<string | null> {
  const result = await selectNewestPassage(db, storyId).all();

  return z.array(lastPassageRowSchema).parse(result.results)[0]?.id ?? null;
}

/** What the user's send with this request ID added, or null when none has landed. */
export async function findSentRequest(
  db: Db,
  authorId: string,
  requestId: string,
): Promise<SentRequestRow | null> {
  const result = await db
    .prepare(
      `SELECT p.id AS passageId, p.story_id AS storyId, p.seq, pt.id AS participantId,
         pt.display_name_key AS displayNameKey, pt.joined_at = p.created_at AS joinedWithIt
       FROM passages p
         JOIN participants pt ON pt.story_id = p.story_id AND pt.user_id = p.author_id
       WHERE p.author_id = ? AND p.request_id = ?
       ORDER BY pt.left_at IS NOT NULL, pt.position DESC LIMIT 1`,
    )
    .bind(authorId, requestId)
    .all();

  return z.array(sentRequestRowSchema).parse(result.results)[0] ?? null;
}

/**
 * Appends a passage and saves the turn that follows it, with the author's join or rejoin and what
 * they agreed to, when the send brings them. False when the story moved on or somebody else has
 * the name; nothing is written then.
 */
export async function appendPassage(db: Db, input: AppendPassageInput): Promise<boolean> {
  const { storyId, loadedVersion, next, passage, arrival } = input;
  const { participantId = "", legalDocumentAcceptances = [] } = input;

  // Each statement tests the version or the row before it, as one that changes nothing doesn't
  // undo the ones before.
  const statements = [
    ...(arrival === undefined ? [] : arrive(db, storyId, loadedVersion, arrival)),
    ...legalDocumentAcceptances.map((acceptance) =>
      insertParticipantLegalDocumentAcceptance(db, acceptance, participantId, loadedVersion),
    ),
    insertPassage(db, storyId, loadedVersion, participantId, passage),
    // The insert can refuse alone (a suspended author), and the turn must not move without it.
    updateTurn(db, {
      storyId,
      loadedVersion,
      next,
      requiredParticipantId: participantId,
      requiredPassageId: passage.id,
    }),
  ];
  const results = await db.batch(statements);

  return changesAt(results, statements.length - 1) === 1;
}

/**
 * Saves a new turn state that comes with no other change. False when the story moved on, or when
 * who would reserve the turn has been suspended or deleted.
 */
export async function saveTurn(db: Db, input: SaveTurnInput): Promise<boolean> {
  const result = await updateTurn(db, input).run();

  return result.meta.changes === 1;
}

/**
 * Notes whether the reserver's box has words, once somebody holds the turn. It moves no turn, so
 * the version stays. False when the story moved on, the box changed since it was loaded, or the
 * user may no longer write.
 */
export async function saveReservationBox(db: Db, input: ReservationBoxInput): Promise<boolean> {
  const { storyId, loadedVersion, userId, loadedEmptiedAt, emptiedAt } = input;
  const result = await db
    .prepare(
      `UPDATE stories SET reserved_emptied_at = ?
       WHERE id = ? AND turn_version = ? AND reserved_user_id = ? AND reserved_emptied_at IS ?
         AND ${USER_MAY_WRITE}`,
    )
    .bind(emptiedAt, storyId, loadedVersion, userId, loadedEmptiedAt, userId)
    .run();

  return result.meta.changes === 1;
}

/**
 * Notes whether the holder of the turn that started at `turnStartedAt` is writing. It is not turn
 * state, so the version stays, and so a write that loaded the story before it still succeeds.
 * False when the story moved on.
 */
export async function saveHolderIsWriting(
  db: Db,
  storyId: string,
  loadedVersion: number,
  turnStartedAt: number | null,
): Promise<boolean> {
  const result = await db
    .prepare("UPDATE stories SET writing_turn_started_at = ? WHERE id = ? AND turn_version = ?")
    .bind(turnStartedAt, storyId, loadedVersion)
    .run();

  return result.meta.changes === 1;
}

/**
 * Adds a participant, under the name they have in the story, with their legal document acceptance,
 * and saves the turn state their join produced. False when the story moved on, already has
 * `placeLimit` writers or has somebody else with the name; nothing is written then, so the route
 * tells them apart.
 */
export async function addParticipant(db: Db, input: AddParticipantInput): Promise<boolean> {
  const { storyId, loadedVersion, next, placeLimit, participant, displayName, joinedAt } = input;
  const { legalDocumentAcceptance, termsAcceptances = [] } = input;

  const results = await db.batch([
    insertParticipant(db, storyId, loadedVersion, participant, displayName, joinedAt, placeLimit),
    ...carryNameFromStory(db, participant, displayName),
    ...[legalDocumentAcceptance, ...termsAcceptances].map((acceptance) =>
      insertParticipantLegalDocumentAcceptance(db, acceptance, participant.id, loadedVersion),
    ),
    // The insert can refuse alone (a full story), and the turn must not move without a joiner.
    updateTurn(db, { storyId, loadedVersion, next, requiredParticipantId: participant.id }),
  ]);

  return changesAt(results, results.length - 1) === 1;
}

/**
 * Changes a user's default name and, for `all_stories`, their name in every story where nobody else
 * has it, the ones they left included. False when the user is suspended, deleted or gone; nothing
 * is written then.
 */
export async function renameUser(
  db: Db,
  userId: string,
  displayName: NewDisplayName,
): Promise<boolean> {
  const results = await db.batch(
    changeDefaultName(db, userId, displayName, USER_MAY_WRITE, userId),
  );

  return changesAt(results, results.length - 1) === 1;
}

/** Every story a user has joined, the newest first, with their name there and its opening. */
export async function loadNamesInStories(db: Db, userId: string): Promise<NameInStoryRow[]> {
  const result = await db
    .prepare(
      `SELECT p.story_id AS storyId, s.turn_version AS turnVersion,
         ${shownName("p", "u")} AS displayName, p.display_name_key AS displayNameKey,
         o.author_id AS openingAuthorId, ${readerText("o")} AS opening,
         ${isRemoved("o")} AS openingRemoved
       FROM participants p JOIN users u ON u.id = p.user_id
         JOIN stories s ON s.id = p.story_id
         JOIN passages o ON o.story_id = p.story_id AND o.seq = 1
       WHERE p.user_id = ?
       GROUP BY p.story_id ORDER BY MAX(p.joined_at) DESC, p.story_id`,
    )
    .bind(userId)
    .all();

  return z.array(nameInStoryRowSchema).parse(result.results);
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
    updateTurn(db, { storyId, loadedVersion, next }),
  ]);

  return changesAt(results, 2) === 1;
}

/**
 * Brings a participant who left back into the story, at the end of the turn order, and saves the
 * turn that follows, with their legal document acceptance when there is one to write. False when
 * the story moved on or already has `placeLimit` writers; nothing is written then, so the route
 * tells the two apart.
 */
export async function rejoinStory(db: Db, input: RejoinStoryInput): Promise<boolean> {
  const { storyId, loadedVersion, next, placeLimit, participantId, position } = input;
  const { legalDocumentAcceptance } = input;

  const results = await db.batch([
    bringBack(db, storyId, loadedVersion, participantId, position, placeLimit),
    ...(legalDocumentAcceptance === null
      ? []
      : [
          insertParticipantLegalDocumentAcceptance(
            db,
            legalDocumentAcceptance,
            participantId,
            loadedVersion,
          ),
        ]),
    // The update can refuse alone (a full story), and the turn must not move without the rejoiner.
    updateTurn(db, { storyId, loadedVersion, next, requiredParticipantId: participantId }),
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
  const result = await selectOpening(db, storyId).all();
  const [row] = z.array(openingRowSchema).parse(result.results);
  if (row === undefined) {
    throw new Error(`Story ${storyId} has no opening passage`);
  }

  return row;
}

/**
 * As `loadStory`, plus the opening and the newest passage's ID and place, all from one snapshot, or
 * null for an unknown ID. It reads two passages however long the story is.
 */
export async function loadStoryOutline(db: Db, storyId: string): Promise<StoryOutline | null> {
  const results = await db.batch([
    selectStory(db, storyId),
    selectParticipants(db, storyId),
    selectOpening(db, storyId),
    selectNewestPassage(db, storyId),
  ]);

  const loaded = toLoadedStory(
    rowsAt(results, 0, z.array(storyRowSchema)),
    rowsAt(results, 1, z.array(participantRowSchema)),
  );
  if (loaded === null) {
    return null;
  }
  const [opening] = rowsAt(results, 2, z.array(openingRowSchema));
  const [lastPassage] = rowsAt(results, 3, z.array(lastPassageRowSchema));
  if (opening === undefined || lastPassage === undefined) {
    throw new Error(`Story ${storyId} has no passages`);
  }

  return { loaded, opening, lastPassage };
}

/** The first passage of each of the stories, by story ID. */
export async function loadOpenings(
  db: Db,
  storyIds: readonly string[],
): Promise<Map<string, OpeningRow>> {
  const result = await db
    .prepare(
      `SELECT story_id AS storyId, author_id AS authorId, ${readerText("passages")} AS text,
         ${isRemoved("passages")} AS removed
       FROM passages WHERE seq = 1 AND story_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(storyIds))
    .all();

  return new Map(
    z
      .array(storyOpeningRowSchema)
      .parse(result.results)
      .map(({ storyId, ...opening }) => [storyId, opening]),
  );
}

function selectNewestPassage(db: Db, storyId: string): D1PreparedStatement {
  return db
    .prepare("SELECT id, seq FROM passages WHERE story_id = ? ORDER BY seq DESC LIMIT 1")
    .bind(storyId);
}

function selectOpening(db: Db, storyId: string): D1PreparedStatement {
  return db
    .prepare(
      `SELECT author_id AS authorId, ${readerText("passages")} AS text,
         ${isRemoved("passages")} AS removed
       FROM passages WHERE story_id = ? AND seq = 1`,
    )
    .bind(storyId);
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
  const nextPosition =
    Math.max(
      ...participants.map((participant) => participant.position),
      story.reservedPosition ?? 0,
    ) + 1;

  return { story, participants, activeParticipants, nextPosition, state };
}

/** The stored turn state of a story whose writers, the ones who have not left, hold `activePositions`. */
export function toTurnState(story: StoryRow, activePositions: readonly number[]): TurnState {
  const base = {
    turnVersion: story.turnVersion,
    lastContributorPosition: story.lastContributorPosition,
    participantPositions: activePositions,
    reservation: toReservation(story),
  };

  return story.currentPosition === null
    ? { ...base, currentPosition: null, turnStartedAt: null }
    : { ...base, currentPosition: story.currentPosition, turnStartedAt: story.turnStartedAt };
}

// A reservation goes with a story that has no turn holder, or with the turn that started when its
// time ran out. Any other turn was started by a Worker from before reserved turns, and ended it.
function toReservation(story: StoryRow): Reservation | null {
  const { reservedUserId, reservedPosition, reservedUntil, reservedEmptiedAt } = story;
  const endedByOlderWorker = story.turnStartedAt !== null && story.turnStartedAt !== reservedUntil;
  if (reservedUserId === null || reservedPosition === null || endedByOlderWorker) {
    return null;
  }

  return { position: reservedPosition, until: reservedUntil, emptiedAt: reservedEmptiedAt };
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
// with a current version. The name is tested here because a rename doesn't bump the version.
function insertParticipant(
  db: Db,
  storyId: string,
  loadedVersion: number,
  participant: NewParticipant,
  { displayName, displayNameKey }: NewDisplayName,
  joinedAt: number,
  placeLimit = MAX_PARTICIPANTS,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO participants
         (id, story_id, position, user_id, joined_at, display_name, display_name_key)
       SELECT ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)
         AND (SELECT COUNT(*) FROM participants WHERE story_id = ? AND left_at IS NULL) < ?
         AND ${nameIsFree("?")} AND ${USER_MAY_WRITE}`,
    )
    .bind(
      participant.id,
      storyId,
      participant.position,
      participant.userId,
      joinedAt,
      displayName,
      displayNameKey,
      storyId,
      loadedVersion,
      storyId,
      placeLimit,
      storyId,
      participant.userId,
      displayNameKey,
      participant.userId,
    );
}

// Brings a leaver back at `position`, only while the story is still at `loadedVersion` and has room.
function bringBack(
  db: Db,
  storyId: string,
  loadedVersion: number,
  participantId: string,
  position: number,
  placeLimit: number,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE participants SET left_at = NULL, position = ?
       WHERE id = ? AND left_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)
         AND (SELECT COUNT(*) FROM participants WHERE story_id = ? AND left_at IS NULL) < ?
         AND EXISTS (SELECT 1 FROM users
           WHERE users.id = participants.user_id AND users.suspended_at IS NULL
             AND users.deleted_at IS NULL)`,
    )
    .bind(position, participantId, storyId, loadedVersion, storyId, placeLimit);
}

function arrive(
  db: Db,
  storyId: string,
  loadedVersion: number,
  arrival: Arrival,
): D1PreparedStatement[] {
  if (arrival.kind === "rejoin") {
    const { participantId, position, placeLimit } = arrival;

    return [bringBack(db, storyId, loadedVersion, participantId, position, placeLimit)];
  }

  const { participant, displayName, joinedAt, placeLimit } = arrival;

  return [
    insertParticipant(db, storyId, loadedVersion, participant, displayName, joinedAt, placeLimit),
    ...carryNameFromStory(db, participant, displayName),
  ];
}

// Adds the passage after the story's last, only while the story is still at `loadedVersion` and,
// when a participant is named, while they are in it.
function insertPassage(
  db: Db,
  storyId: string,
  loadedVersion: number,
  participantId: string,
  passage: AppendPassageInput["passage"],
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO passages (id, story_id, author_id, seq, text, starts_paragraph, created_at,
         request_id)
       SELECT ?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM passages WHERE story_id = ?),
         ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM stories WHERE id = ? AND turn_version = ?)
         AND (? = '' OR EXISTS (SELECT 1 FROM participants WHERE id = ? AND left_at IS NULL))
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
      passage.requestId ?? null,
      storyId,
      loadedVersion,
      participantId,
      participantId,
      passage.authorId,
    );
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

function updateTurn(db: Db, update: TurnUpdate): D1PreparedStatement {
  const { storyId, loadedVersion, next, reserverUserId = null, holderIsWriting = false } = update;
  const { requiredParticipantId = "", requiredPassageId = "", loadedEmptiedAt } = update;
  const { reservation } = next;

  return db
    .prepare(
      `UPDATE stories SET current_position = ?, turn_started_at = ?, turn_version = ?,
         last_contributor_position = ?,
         reserved_user_id = CASE WHEN ? THEN COALESCE(?, reserved_user_id) END,
         reserved_position = ?, reserved_until = ?,
         reserved_emptied_at = CASE WHEN ? THEN ? WHEN ? THEN reserved_emptied_at END,
         writing_turn_started_at = COALESCE(?, writing_turn_started_at)
       WHERE id = ? AND turn_version = ?
         AND (? = '' OR EXISTS (SELECT 1 FROM participants WHERE id = ? AND left_at IS NULL))
         AND (? = '' OR EXISTS (SELECT 1 FROM passages WHERE id = ?))
         AND (? IS NULL OR ${USER_MAY_WRITE})
         AND (? = 0 OR reserved_emptied_at IS ?)`,
    )
    .bind(
      next.currentPosition,
      next.turnStartedAt,
      next.turnVersion,
      next.lastContributorPosition,
      reservation === null ? 0 : 1,
      reserverUserId,
      reservation?.position ?? null,
      reservation?.until ?? null,
      // Only the reserver's own write sets the box. Any other keeps what is stored, which can
      // have changed since the story was loaded, without a new version.
      reservation !== null && reserverUserId !== null ? 1 : 0,
      reservation?.emptiedAt ?? null,
      reservation === null ? 0 : 1,
      holderIsWriting ? next.turnStartedAt : null,
      storyId,
      loadedVersion,
      requiredParticipantId,
      requiredParticipantId,
      requiredPassageId,
      requiredPassageId,
      reserverUserId,
      reserverUserId,
      loadedEmptiedAt === undefined ? 0 : 1,
      loadedEmptiedAt ?? null,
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
