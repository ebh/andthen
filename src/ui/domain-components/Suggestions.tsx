import { useState } from "react";
import type { RefObject } from "react";
import { Button, type TamaguiElement } from "tamagui";

import { requestSuggestions } from "../../client/api/api";
import { suggestionsOutcome, type SuggestionsState } from "../../client/logic/suggestions";

interface SuggestionsControl {
  state: SuggestionsState;
  ask: () => void;
}

/** One press of "Suggest" and what is shown for it. `request` is a token no other press shares. */
interface AskedSuggestions {
  request: object | null;
  state: SuggestionsState;
}

const NOTHING_ASKED: AskedSuggestions = { request: null, state: { type: "idle" } };

/**
 * Holder-only. Asks the server for three continuations, only when `ask` is called, never
 * automatically, and forgets them once it is not the reader's turn. The button is
 * `SuggestButton`; what comes back is shown in `SuggestionsSheet`.
 */
export function useSuggestions(
  storyId: string,
  myTurn: boolean,
  onTurnLost: () => void,
): SuggestionsControl {
  const [asked, setAsked] = useState(NOTHING_ASKED);
  if (!myTurn && asked !== NOTHING_ASKED) {
    setAsked(NOTHING_ASKED);
  }

  const ask = (): void => {
    const request = {};
    setAsked({ request, state: { type: "loading" } });
    void (async () => {
      const outcome = suggestionsOutcome(await requestSuggestions(storyId));
      if (outcome.turnLost) {
        onTurnLost();
      }
      // A newer press or a passed turn has replaced the token, so an overtaken reply is not shown.
      setAsked((current) =>
        current.request === request ? { request, state: outcome.state } : current,
      );
    })();
  };

  return { state: asked.state, ask };
}

interface SuggestButtonProps {
  onPress: () => void;
  loading: boolean;
  buttonRef: RefObject<TamaguiElement | null>;
}

export function SuggestButton({ onPress, loading, buttonRef }: SuggestButtonProps) {
  return (
    <Button ref={buttonRef} size="xl" variant="outlined" disabled={loading} onPress={onPress}>
      Suggest
    </Button>
  );
}
