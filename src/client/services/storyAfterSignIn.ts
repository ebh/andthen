import { tabStorage } from "../platform/platformTabStorage";

const KEY = "storyAfterSignIn";

/**
 * The story whose "Sign in" was last pressed in this tab. It is kept here and not in the sign-in
 * page's address, which Clerk sees: whoever holds a story's ID can join the story and read it.
 */
export const storyAfterSignIn = {
  read: (): string | null => tabStorage.read(KEY),
  keep(storyId: string): void {
    tabStorage.write(KEY, storyId);
  },
  forget(): void {
    tabStorage.write(KEY, "");
  },
  /** Called once the story is open again. A sign-in with Google opens the sign-in page twice before that. */
  clear(storyId: string): void {
    if (tabStorage.read(KEY) === storyId) {
      tabStorage.write(KEY, "");
    }
  },
};
