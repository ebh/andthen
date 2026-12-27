import { normaliseStoryId } from "../../shared/validation";

const SIGN_IN = "/sign-in";

/** The sign-in page's address for a reader who wants to come back to the story they are on. */
export const SIGN_IN_FROM_STORY = `${SIGN_IN}?from=story`;

/** The same for someone who is starting a story. */
export const SIGN_IN_FROM_NEW_STORY = `${SIGN_IN}?from=new-story`;

/** The same for someone who is on the Settings page. */
export const SIGN_IN_FROM_SETTINGS = `${SIGN_IN}?from=settings`;

/**
 * Where the sign-in page sends its reader next, for the `from` in its address. `storyId` is the story
 * whose "Sign in" they pressed.
 */
export function afterSignIn(
  from: unknown,
  storyId: string | null,
): {
  /** The page to open once the device's stories are in the account. */
  path: string;
  /**
   * Where Clerk opens the app again after a sign-in: this page, which adds the device's stories
   * before it opens `path`. Clerk is told no story ID.
   */
  clerkReturnPath: string;
} {
  if (from === "new-story") {
    return { path: "/new-story", clerkReturnPath: SIGN_IN_FROM_NEW_STORY };
  }
  if (from === "settings") {
    return { path: "/settings", clerkReturnPath: SIGN_IN_FROM_SETTINGS };
  }
  if (from !== "story") {
    return { path: "/", clerkReturnPath: SIGN_IN };
  }

  const checked = storyId === null ? null : normaliseStoryId(storyId);

  return { path: checked === null ? "/" : `/${checked}`, clerkReturnPath: SIGN_IN_FROM_STORY };
}
