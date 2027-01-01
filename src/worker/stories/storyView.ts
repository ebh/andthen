import type { NotParticipantErrorBody, StoryView, TurnView } from "../../shared/api";
import { resolveTurn, turnEndsAt } from "../../shared/turnOrder";
import type { LoadedStory, LoadedStoryWithPassages, NamedPassage } from "../db/typeSchemas";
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
    turn: buildTurnView(loaded, now),
    me: me.id,
    lastReadPassageId: me.lastReadPassageId,
  };
}

/** What someone who has not joined the story sees of it. */
export function openingAndWriters({
  loaded,
  passages: [opening],
}: LoadedStoryWithPassages): Omit<NotParticipantErrorBody, "error"> {
  if (opening === undefined) {
    throw new Error(`Story ${loaded.story.id} has no passages`);
  }

  return {
    opening: opening.text,
    openingAuthorId: opening.authorId,
    ...(opening.removed && { openingRemoved: true }),
    writerNames: loaded.activeParticipants.map(({ displayName }) => displayName),
  };
}

function buildTurnView(loaded: LoadedStory, now: number): TurnView {
  const { state } = resolveTurn(loaded.state, now);
  const endsAt = turnEndsAt(state);

  if (endsAt === null) {
    return { holderId: null, endsAt: null, version: state.turnVersion };
  }

  const holder = loaded.activeParticipants.find(
    ({ position }) => position === state.currentPosition,
  );
  if (holder === undefined) {
    throw new Error(
      `Story ${loaded.story.id} has no participant at position ${String(state.currentPosition)}`,
    );
  }

  return { holderId: holder.id, endsAt, version: state.turnVersion };
}
