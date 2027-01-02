import type { JoinRequest, RenameResponse, StoryWithNameTaken } from "../../shared/api";
import { chooseDisplayName, normaliseStoryId } from "../../shared/validation";
import type { NameInStoryRow, ParticipantRow, SentRequestRow, UserRow } from "../db/rows";
import { loadNamesInStories, loadOpening, loadStory, participantOfUser } from "../db/storyRepo";
import type { LoadedStory, NewDisplayName, StoryOutline } from "../db/typeSchemas";
import { ApiError, LeftStoryError, NotParticipantError, type AppContext } from "../http/http";
import { refreshRoom } from "../http/live";
import { resolveMe, type MeDeps } from "../http/me";
import { missingStoryLegalDocumentAcceptances } from "./legalDocumentAcceptance";
import { openingAndWriters, storyProgress } from "./storyView";

type NameRequest = Pick<JoinRequest, "displayName" | "useDisplayNameIn">;

// The name the user has in the story they are starting or joining.
export function requireDisplayName(
  user: UserRow,
  { displayName, useDisplayNameIn = "this_story" }: NameRequest,
): NewDisplayName {
  const chosen = chooseDisplayName(displayName, user.displayName);
  if (chosen === null) {
    throw new ApiError("invalid_display_name");
  }

  return { ...chosen, useDisplayNameIn };
}

/**
 * The stories where a user kept their old name when they took `displayName` in all of them, and how
 * many show the new one. Tells the open pages of each, as a name also stands beside old passages.
 */
export async function settleNamesInStories(
  c: AppContext,
  userId: string,
  { displayNameKey }: Pick<NewDisplayName, "displayNameKey">,
): Promise<RenameResponse> {
  const stories = await loadNamesInStories(c.env.DB, userId);
  const renamed = stories.filter((story) => story.displayNameKey === displayNameKey);
  for (const { storyId, turnVersion } of renamed) {
    refreshRoom(c, storyId, turnVersion);
  }

  return {
    renamedStoryCount: renamed.length,
    storiesWithNameTaken: stories
      .filter((story) => story.displayNameKey !== displayNameKey)
      .map((story) => toStoryWithNameTaken(story, userId)),
  };
}

function toStoryWithNameTaken(
  { storyId, displayName, opening, openingAuthorId, openingRemoved }: NameInStoryRow,
  userId: string,
): StoryWithNameTaken {
  return {
    storyId,
    displayName,
    opening,
    openingAuthorId,
    openingIsMine: openingAuthorId === userId,
    ...(openingRemoved && { openingRemoved }),
  };
}

// What a create or a join answers about the user's other stories, when they take the name too.
export async function storiesWithNameTaken(
  c: AppContext,
  userId: string,
  displayName: Pick<NewDisplayName, "displayNameKey" | "useDisplayNameIn">,
): Promise<Pick<RenameResponse, "storiesWithNameTaken"> | null> {
  if (displayName.useDisplayNameIn !== "all_stories") {
    return null;
  }
  const settled = await settleNamesInStories(c, userId, displayName);

  return { storiesWithNameTaken: settled.storiesWithNameTaken };
}

/**
 * `storiesWithNameTaken` for a send that is repeated, worked out again. Nothing unless the send was
 * the user's first join of the story, as only that takes the name it names.
 */
export async function storiesWithNameTakenOnRepeat(
  c: AppContext,
  userId: string,
  { useDisplayNameIn = "this_story" }: NameRequest,
  { joinedWithIt, displayNameKey }: SentRequestRow,
): Promise<Pick<RenameResponse, "storiesWithNameTaken"> | null> {
  return joinedWithIt === 1
    ? storiesWithNameTaken(c, userId, { displayNameKey, useDisplayNameIn })
    : null;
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

// The caller is the participant in the story who has not left, as the requesting user.
export async function requireParticipant(
  c: AppContext,
  deps: MeDeps,
  loaded: LoadedStory,
): Promise<ParticipantRow> {
  return requireUserInStory(c, deps, await resolveMe(c, deps), loaded);
}

// `requireParticipant` for a route that has already resolved the requesting user. With an
// `outline`, as only reading the story has one, the refusal of anyone else says what their page shows.
export async function requireUserInStory(
  c: AppContext,
  deps: MeDeps,
  user: UserRow | null,
  loaded: LoadedStory,
  outline?: StoryOutline,
): Promise<ParticipantRow> {
  const me = user === null ? undefined : participantOfUser(loaded.participants, user.id);
  if (me === undefined) {
    if (outline === undefined) {
      throw new ApiError("not_participant");
    }
    throw new NotParticipantError({
      ...openingAndWriters(outline),
      ...storyProgress(outline, user?.id ?? null, deps.now()),
    });
  }
  if (me.leftAt !== null) {
    const opening = outline?.opening ?? (await loadOpening(c.env.DB, loaded.story.id));
    throw new LeftStoryError({
      participantId: me.id,
      displayName: me.displayName,
      opening: opening.text,
      openingAuthorId: opening.authorId,
      openingIsMine: opening.authorId === me.userId,
      ...(opening.removed && { openingRemoved: true }),
      ...(user?.suspendedAt != null && { suspended: true }),
      missingLegalDocumentAcceptances: await missingStoryLegalDocumentAcceptances(
        c.env.DB,
        me.userId,
        loaded.story.id,
      ),
      ...(outline !== undefined && storyProgress(outline, me.userId, deps.now())),
    });
  }

  return me;
}

// The participant the requesting user is in the story, or has been.
export async function findParticipant(
  c: AppContext,
  deps: MeDeps,
  loaded: LoadedStory,
): Promise<ParticipantRow | undefined> {
  const me = await resolveMe(c, deps);
  if (me === null) {
    return undefined;
  }

  return participantOfUser(loaded.participants, me.id);
}
