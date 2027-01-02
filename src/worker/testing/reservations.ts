import type { StoryRow } from "../db/rows";
import type { Browser } from "./browser";

/** The columns of a story whose turn nobody has reserved, and whose holder isn't writing. */
export const NO_RESERVATION: Pick<
  StoryRow,
  | "reservedUserId"
  | "reservedPosition"
  | "reservedUntil"
  | "reservedEmptiedAt"
  | "writingTurnStartedAt"
> = {
  reservedUserId: null,
  reservedPosition: null,
  reservedUntil: null,
  reservedEmptiedAt: null,
  writingTurnStartedAt: null,
};

/** Tells the server that `browser`'s text box in the story gained or lost its words. */
export function sendWriting(
  browser: Browser,
  storyId: string,
  isWriting = true,
): Promise<Response> {
  return browser.put(`/api/stories/${storyId}/writing`, { isWriting });
}

/** Makes `browser` a user who has not joined the waiting story, and has started writing in it. */
export async function reserveTurn(browser: Browser, storyId: string): Promise<void> {
  const responses = [await browser.put("/api/users/me", {}), await sendWriting(browser, storyId)];
  if (responses.some((response) => response.status !== 204)) {
    throw new Error(`Story ${storyId} did not let the turn be reserved`);
  }
}
