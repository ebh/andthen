import type { StorySummary, StoryView } from "../../shared/api";
import { isMyTurn, myUserId, turnHolder } from "./storyRules";

/**
 * The list with this story as its page has just shown it, so the way back from a story does not say
 * it is still the reader's turn. A story whose turn has come or gone moves as the Worker would sort
 * it: the reader's turns first, then the newest passage.
 */
export function withStoryShown(
  stories: readonly StorySummary[],
  storyId: string,
  view: StoryView,
): StorySummary[] {
  const [opening] = view.passages;
  if (opening === undefined) {
    return [...stories];
  }

  const shown: StorySummary = {
    id: storyId,
    opening: opening.text,
    openingAuthorId: opening.authorId,
    openingIsMine: opening.authorId === myUserId(view),
    ...(opening.removed === true && { openingRemoved: true }),
    holderName: turnHolder(view)?.displayName ?? null,
    isMyTurn: isMyTurn(view),
    endsAt: view.turn.endsAt,
    writerCount: view.participants.length,
  };
  const listed = stories.find(({ id }) => id === storyId);
  if (listed?.isMyTurn === shown.isMyTurn) {
    return stories.map((story) => (story === listed ? shown : story));
  }

  const others = withoutStory(stories, storyId);
  if (shown.isMyTurn) {
    return [shown, ...others];
  }

  return [
    ...others.filter((story) => story.isMyTurn),
    shown,
    ...others.filter((story) => !story.isMyTurn),
  ];
}

export function withoutStory(stories: readonly StorySummary[], storyId: string): StorySummary[] {
  return stories.filter(({ id }) => id !== storyId);
}
