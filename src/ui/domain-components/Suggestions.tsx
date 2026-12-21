import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";
import { Button, type TamaguiElement } from "tamagui";

import { requestSuggestions } from "../../client/api/api";
import { suggestionsOutcome, type SuggestionsState } from "../../client/logic/suggestions";

interface SuggestionsControl {
  state: SuggestionsState;
  ask: () => void;
  /** Forgets what was asked, such as when the turn passes to someone else. */
  reset: () => void;
}

/**
 * Holder-only. Asks the server for three continuations, only when `ask` is called, never
 * automatically. The button is `SuggestButton`; what comes back is shown in `SuggestionsSheet`.
 */
export function useSuggestions(storyId: string, onTurnLost: () => void): SuggestionsControl {
  const [state, setState] = useState<SuggestionsState>({ type: "idle" });
  // Only the latest request's response is shown; a reset or a newer ask makes earlier ones stale.
  const latestRequest = useRef(0);

  const ask = (): void => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    setState({ type: "loading" });
    void (async () => {
      const result = await requestSuggestions(storyId);
      if (request !== latestRequest.current) {
        return;
      }
      const outcome = suggestionsOutcome(result);
      if (outcome.turnLost) {
        onTurnLost();
      }
      setState(outcome.state);
    })();
  };

  const reset = useCallback((): void => {
    latestRequest.current += 1;
    setState({ type: "idle" });
  }, []);

  return { state, ask, reset };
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
