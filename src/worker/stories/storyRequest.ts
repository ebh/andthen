import { chooseDisplayName, normaliseStoryId } from "../../shared/validation";
import type { ParticipantRow, UserRow } from "../db/rows";
import { loadOpening, loadStory } from "../db/storyRepo";
import type { LoadedStory, NewDisplayName } from "../db/typeSchemas";
import { ApiError, LeftStoryError, type AppContext } from "../http/http";
import { resolveMe, type MeDeps } from "../http/me";

// What the request's display name means for `known`, the requesting user as read without creating
// one, which depends on whether they already have a name.
export function chooseDisplayNameFor(
  known: UserRow | null,
  requested: string | undefined,
): NewDisplayName | null {
  const choice = chooseDisplayName(requested, known?.displayName ?? null);
  if (!choice.ok) {
    throw new ApiError(choice.reason);
  }

  return choice.value;
}

/**
 * Refuses a write that would leave `user` in a story with no display name. `chosen` was decided
 * from an earlier read of the requesting user, who may since have become a different user.
 */
export function requireDisplayName(user: UserRow, chosen: NewDisplayName | null): void {
  if (user.displayName === null && chosen === null) {
    throw new ApiError("invalid_display_name");
  }
}

// An ID that can't be a story ID is an unknown story.
export function parseStoryId(raw: string): string {
  const storyId = normaliseStoryId(raw);
  if (storyId === null) {
    throw new ApiError("not_found");
  }

  return storyId;
}

export async function requireStory(c: AppContext, storyId: string): Promise<LoadedStory> {
  const loaded = await loadStory(c.env.DB, storyId);
  if (loaded === null) {
    throw new ApiError("not_found");
  }

  return loaded;
}

// The caller is the participant in the story who has not left, as the requesting user. Someone who has
// never joined it gets `strangerError`.
export async function requireParticipant(
  c: AppContext,
  deps: MeDeps,
  loaded: LoadedStory,
  strangerError: () => Error = () => new ApiError("not_participant"),
): Promise<ParticipantRow> {
  const me = await findParticipant(c, deps, loaded);
  if (me === undefined) {
    throw strangerError();
  }
  if (me.leftAt !== null) {
    const opening = await loadOpening(c.env.DB, loaded.story.id);
    throw new LeftStoryError({
      participantId: me.id,
      displayName: me.displayName,
      opening: opening.text,
      openingAuthorId: opening.authorId,
      openingIsMine: opening.authorId === me.userId,
    });
  }

  return me;
}

// The requesting user's participant row: the one who has not left, else the one that joined last.
// Positions only grow, so the highest position joined last.
export async function findParticipant(
  c: AppContext,
  deps: MeDeps,
  loaded: LoadedStory,
): Promise<ParticipantRow | undefined> {
  const me = await resolveMe(c, deps);
  if (me === null) {
    return undefined;
  }

  const rows = loaded.participants.filter((p) => p.userId === me.id);

  return rows.find((p) => p.leftAt === null) ?? rows.at(-1);
}
