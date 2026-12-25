import { drafts, EMPTY_DRAFT, type Drafts } from "./drafts";

/** The opening of a story that has not been started, kept on the device for whoever wrote it. */
export interface OpeningDraft {
  /** `account` is the Clerk user ID of whoever is signed in, or null when nobody is. */
  read: (account: string | null) => string;
  /** `shown` is the text that `text` changes, as the writer saw it. */
  save: (account: string | null, text: string, shown: string) => void;
  /** Forgets the opening once it is in a story, and keeps one that has changed since it was sent. */
  clearIfStill: (account: string | null, text: string) => void;
}

/**
 * An opening written before a sign-in goes with its writer into the account, as their stories do. If
 * the account has one of its own, that one shows first and the other waits until it is gone. One
 * written in an account is shown to nobody else.
 */
export function createOpeningDraft(
  store: Pick<Drafts, "read" | "save" | "clearIfStill">,
): OpeningDraft {
  return {
    read(account) {
      const own = store.read(keyOf(account)).text;

      return own === "" ? store.read(keyOf(null)).text : own;
    },
    save(account, text, shown) {
      store.save(keyOf(account), { ...EMPTY_DRAFT, text });
      if (account !== null) {
        store.clearIfStill(keyOf(null), shown);
      }
    },
    clearIfStill(account, text) {
      store.clearIfStill(keyOf(account), text);
      store.clearIfStill(keyOf(null), text);
    },
  };
}

export const openingDraft = createOpeningDraft(drafts);

function keyOf(account: string | null): string {
  return account === null ? "opening" : `opening:${account}`;
}
