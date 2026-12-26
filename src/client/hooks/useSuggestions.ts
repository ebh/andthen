import { useState } from "react";

import { requestSuggestions } from "../api/api";
import { consentNotSaved, suggestionsOutcome, type SuggestionsState } from "../logic/suggestions";
import { STORY_WAIT_LIMIT_MS, resultWithin } from "../services/requestLimit";
import { currentSession } from "../services/sessionToken";
import { agreeToSuggestions, suggestionsWereRefused } from "../services/suggestionsSetting";
import type { ReportReason } from "../../shared/api";
import {
  useSuggestionReport,
  type SuggestionReport,
  type SuggestionReportAnswer,
} from "./useReport";

interface SuggestionsControl {
  state: SuggestionsState;
  ask: () => void;
  /**
   * Records the user's yes and then calls `resend`, which asks again. Closing, or losing the turn,
   * before the answer comes gives up the asking.
   */
  agree: (resend: () => void) => void;
  close: () => void;
  /** The report of one of the suggestions on show, and null when none is being made. */
  report: SuggestionReport | null;
  startReport: (suggestion: string, openerId: string) => void;
  stopReport: () => void;
  /**
   * Takes a suggestion off the list, such as one whose report went, and closes a report of it that
   * is still open. Says whether it closed one.
   */
  remove: (suggestion: string) => boolean;
  /** Null when there is nothing to send. */
  sendReport: (reason: ReportReason) => Promise<SuggestionReportAnswer> | null;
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
  heard: {
    onTurnLost: () => void;
    onAnswer: (state: SuggestionsState) => void;
    onConsentNotSaved: (error: string) => void;
  },
): SuggestionsControl {
  const [asked, setAsked] = useState(NOTHING_ASKED);
  const reporting = useSuggestionReport(storyId);
  if (!myTurn && asked !== NOTHING_ASKED) {
    setAsked(NOTHING_ASKED);
  }

  const remove = (suggestion: string): boolean => {
    setAsked((current) =>
      current.state.type === "shown"
        ? {
            ...current,
            state: {
              type: "shown",
              suggestions: current.state.suggestions.filter((shown) => shown !== suggestion),
            },
          }
        : current,
    );

    return reporting.stopIfAbout(suggestion);
  };

  const agree = (resend: () => void): void => {
    if (asked.state.type !== "consent" || asked.state.saving) {
      return;
    }

    const saving: SuggestionsState = { type: "consent", saving: true, error: null };
    setAsked({ inFlight: null, state: saving });
    void (async () => {
      const result = await resultWithin(STORY_WAIT_LIMIT_MS, agreeToSuggestions());
      const after: SuggestionsState = result.ok
        ? { type: "loading" }
        : { type: "consent", saving: false, error: consentNotSaved(result.failure) };
      const isWanted = await new Promise<boolean>((resolve) => {
        setAsked((current) => {
          const unchanged = current.state === saving;
          resolve(unchanged);

          return unchanged ? { inFlight: null, state: after } : current;
        });
      });
      if (!isWanted) {
        return;
      }
      if (result.ok) {
        resend();
      } else {
        heard.onConsentNotSaved(consentNotSaved(result.failure));
      }
    })();
  };

  const ask = (): void => {
    reporting.stop();
    if (asked.inFlight !== null) {
      setAsked({ ...asked, state: { type: "loading" } });
      return;
    }

    const request = {};
    setAsked({ inFlight: request, state: { type: "loading" } });
    void (async () => {
      const session = currentSession();
      const outcome = suggestionsOutcome(
        await resultWithin(SUGGESTIONS_WAIT_LIMIT_MS, requestSuggestions(storyId)),
      );
      if (outcome.refetch) {
        heard.onTurnLost();
      }
      if (outcome.state.type === "consent") {
        suggestionsWereRefused(session);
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
    agree,
    close: () => {
      reporting.stop();
      setAsked(({ inFlight }) => ({ inFlight, state: NOTHING_ASKED.state }));
    },
    report: asked.state.type === "shown" ? reporting.report : null,
    startReport: reporting.start,
    stopReport: reporting.stop,
    sendReport: reporting.send,
    remove,
  };
}
