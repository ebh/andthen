import { useState } from "react";

import { requestSuggestions } from "../api/api";
import { suggestionsOutcome, type SuggestionsState } from "../logic/suggestions";
import { resultWithin } from "../services/requestLimit";

interface SuggestionsControl {
  state: SuggestionsState;
  ask: () => void;
  close: () => void;
}

interface AskedSuggestions {
  /** The request whose answer is still to come. Closing keeps it, so asking again waits for it. */
  inFlight: object | null;
  state: SuggestionsState;
}

/** Longer than the Worker waits for the AI model, so that its own answer comes first. */
export const SUGGESTIONS_WAIT_LIMIT_MS = 35_000;

const NOTHING_ASKED: AskedSuggestions = { inFlight: null, state: { type: "idle" } };

export function useSuggestions(
  storyId: string,
  myTurn: boolean,
  heard: { onTurnLost: () => void; onAnswer: (state: SuggestionsState) => void },
): SuggestionsControl {
  const [asked, setAsked] = useState(NOTHING_ASKED);
  if (!myTurn && asked !== NOTHING_ASKED) {
    setAsked(NOTHING_ASKED);
  }

  const ask = (): void => {
    if (asked.inFlight !== null) {
      setAsked({ ...asked, state: { type: "loading" } });
      return;
    }

    const request = {};
    setAsked({ inFlight: request, state: { type: "loading" } });
    void (async () => {
      const outcome = suggestionsOutcome(
        await resultWithin(SUGGESTIONS_WAIT_LIMIT_MS, requestSuggestions(storyId)),
      );
      if (outcome.turnLost) {
        heard.onTurnLost();
      }
      // Closed, or the turn has passed since: the reply is neither shown nor announced.
      const isShown = await new Promise<boolean>((resolve) => {
        setAsked((current) => {
          const isWanted = current.inFlight === request && current.state.type === "loading";
          resolve(isWanted);
          if (isWanted) {
            return { inFlight: null, state: outcome.state };
          }

          return current.inFlight === request ? NOTHING_ASKED : current;
        });
      });
      if (isShown) {
        heard.onAnswer(outcome.state);
      }
    })();
  };

  return {
    state: asked.state,
    ask,
    close: () => {
      setAsked(({ inFlight }) => ({ inFlight, state: NOTHING_ASKED.state }));
    },
  };
}
