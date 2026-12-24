import { useAuth } from "@clerk/expo";
import { useState } from "react";

import { drafts } from "../services/drafts";
import { openingDraft } from "../services/openingDraft";
import { storiesStarted } from "../services/storyStart";
import { useStore } from "./useStore";

/**
 * The opening being written, kept on the device under whoever is signed in. A page keeps the opening
 * it is sending on screen while `isSending`, also once the story has it.
 */
export function useOpeningDraft(isSending: boolean): {
  opening: string;
  setOpening: (text: string) => void;
  /** Whose opening it is: a Clerk user ID, or null when nobody is signed in. */
  account: string | null;
} {
  const account = useAuth().userId ?? null;
  const changes = useStore(drafts.changesElsewhere);
  const started = useStore(storiesStarted);
  const [shown, setShown] = useState(() => ({
    account,
    changes,
    started,
    text: openingDraft.read(account),
  }));

  if (
    shown.account !== account ||
    shown.changes !== changes ||
    (shown.started !== started && !isSending)
  ) {
    const saved = openingDraft.read(account);
    // Clerk can take a moment to say who is signed in, and a browser can refuse to store what was
    // written before it did.
    const keepsText =
      saved === "" &&
      shown.account === null &&
      shown.changes === changes &&
      shown.started === started;
    setShown({ account, changes, started, text: keepsText ? shown.text : saved });
  }

  return {
    opening: shown.text,
    setOpening(text) {
      setShown((last) => ({ ...last, text }));
      openingDraft.save(account, text, shown.text);
    },
    account,
  };
}
