import type {
  NonParticipantTurnView,
  NotParticipantErrorBody,
  ReservedTurnView,
  StoryView,
  TurnView,
} from "../../shared/api";
import { nextWriter, resolveTurn, type Reservation, type TurnState } from "../../shared/turnOrder";
import { TURN_WINDOW_MS } from "../../shared/validation";
import type { LoadedStory, NamedPassage, StoryOutline } from "../db/typeSchemas";
import type { ParticipantRow } from "../db/rows";

/**
 * What a participant sees. The turn comes from `resolveTurn(state, now)`, not the stored row:
 * the row still names the old holder and a past end time once a turn has expired.
 */
export function buildStoryView(
  loaded: LoadedStory,
  passages: NamedPassage[],
  me: ParticipantRow,
  now: number,
): StoryView {
  return {
    passages,
    participants: loaded.activeParticipants.map(({ id, userId, displayName }) => ({
      id,
      userId,
      displayName,
    })),
    turn: buildTurnView(loaded, me.userId, now),
    me: me.id,
    lastReadPassageId: me.lastReadPassageId,
  };
}

/** What someone who has not joined the story sees of who wrote it and what it starts with. */
export function openingAndWriters({
  loaded,
  opening,
}: StoryOutline): Omit<NotParticipantErrorBody, "error"> {
  return {
    opening: opening.text,
    openingAuthorId: opening.authorId,
    ...(opening.removed && { openingRemoved: true }),
    writerNames: loaded.activeParticipants.map(({ displayName }) => displayName),
  };
}

type StoryProgress = Pick<NotParticipantErrorBody, "passageCount" | "lastPassageId" | "turn">;

/**
 * How far the story has got, for someone who is not in it. `userId` is theirs, or null when the
 * request names no user: a reserved turn can be theirs before they have joined.
 */
export function storyProgress(
  { loaded, lastPassage }: StoryOutline,
  userId: string | null,
  now: number,
): { [Field in keyof StoryProgress]-?: NonNullable<StoryProgress[Field]> } {
  return {
    // Passages are numbered from 1 and never deleted, so the newest one's place is their number.
    passageCount: lastPassage.seq,
    lastPassageId: lastPassage.id,
    turn: nonParticipantTurnView(loaded, buildTurnView(loaded, userId, now)),
  };
}

// The same turn with each participant ID changed for that writer's name. Nothing else is copied.
function nonParticipantTurnView(loaded: LoadedStory, turn: TurnView): NonParticipantTurnView {
  const nameOf = (participantId: string | null): string | null =>
    loaded.activeParticipants.find(({ id }) => id === participantId)?.displayName ?? null;
  const { reservedTurn } = turn;

  return {
    holderName: nameOf(turn.holderId),
    holderIsWriting: turn.holderId !== null && turn.holderIsWriting === true,
    endsAt: turn.endsAt,
    ...(reservedTurn !== undefined && {
      reservedTurn: {
        isMine: reservedTurn.isMine,
        isWriting: reservedTurn.isWriting,
        nextHolderName: nameOf(reservedTurn.nextHolderId),
        endsAt: reservedTurn.endsAt,
      },
    }),
  };
}

function buildTurnView(loaded: LoadedStory, userId: string | null, now: number): TurnView {
  const { story, state: stored } = loaded;
  const { state } = resolveTurn(stored, now);
  const turn = {
    version: state.turnVersion,
    ...(state.reservation !== null && {
      reservedTurn: reservedTurnView(loaded, state, state.reservation, userId),
    }),
  };

  return state.currentPosition === null
    ? { ...turn, holderId: null, endsAt: null }
    : {
        ...turn,
        holderId: participantAt(loaded, state.currentPosition).id,
        endsAt: state.turnStartedAt + TURN_WINDOW_MS,
        holderIsWriting: story.writingTurnStartedAt === state.turnStartedAt,
      };
}

// A clock with nobody left to run for, which a merge can leave, shows no end.
function reservedTurnView(
  loaded: LoadedStory,
  state: TurnState,
  reservation: Reservation,
  userId: string | null,
): ReservedTurnView {
  const nextId = nextHolderId(loaded, state, reservation);

  return {
    isMine: loaded.story.reservedUserId === userId,
    isWriting: reservation.emptiedAt === null,
    nextHolderId: nextId,
    endsAt: nextId === null ? null : reservation.until,
  };
}

// Who writes after the reserver: the writer whose turn has started, or the one who would be next.
function nextHolderId(
  loaded: LoadedStory,
  state: TurnState,
  reservation: Reservation,
): string | null {
  const position = state.currentPosition ?? nextWriter(state, reservation.position);

  return position === null ? null : participantAt(loaded, position).id;
}

function participantAt(loaded: LoadedStory, position: number): ParticipantRow {
  const participant = loaded.activeParticipants.find((p) => p.position === position);
  if (participant === undefined) {
    throw new Error(`Story ${loaded.story.id} has no participant at position ${String(position)}`);
  }

  return participant;
}
