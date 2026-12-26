import { useState } from "react";

import { rejoinStory } from "../api/api";
import { joinOutcome } from "../logic/joinOutcome";
import { describeFailure, isSuspensionRefusal } from "../logic/messages";
import { lacksLegalDocumentAcceptance } from "../logic/termsOfService";
import { updateThen } from "../platform/platformCommit";
import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { MAX_PARTICIPANTS } from "../../shared/validation";

interface RejoinControl {
  rejoin: () => void;
  /** The same again, after the terms of service were accepted. */
  rejoinAgreed: () => void;
  rejoining: boolean;
  rejoined: boolean;
  error: string | null;
  full: boolean;
  /** Whether the rejoin was refused because the user is suspended. */
  suspended: boolean;
  /** Whether the copyright terms came onto the page after the terms of service were accepted. */
  copyrightTermsAppeared: boolean;
}

interface RejoinStory {
  storyId: string;
  /** Whether the page shows the copyright terms, which rejoining then accepts. */
  needsCopyrightTerms: boolean;
  /** Called after the rejoin, or when the story's page has something else to show. */
  onRejoined: () => void;
  /** Called when the write is refused for a legal document acceptance that may be given now. */
  onTermsMissing: () => void;
  /** Called when a write is refused for one even though it has just been given. */
  onTermsRefusedAgain: () => void;
  /** Called once `suspended` is on the page. */
  onSuspended: () => void;
}

export function useRejoin({
  storyId,
  needsCopyrightTerms,
  onRejoined,
  onTermsMissing,
  onTermsRefusedAgain,
  onSuspended,
}: RejoinStory): RejoinControl {
  const [error, setError] = useState<string | null>(null);
  const [rejoining, setRejoining] = useState(false);
  const [full, setFull] = useState(false);
  const [suspended, setSuspended] = useState(false);
  const [rejoined, setRejoined] = useState(false);
  const [refusedForCopyrightTerms, setRefusedForCopyrightTerms] = useState(false);
  // Whether the page showed the copyright terms when the writer last pressed the button.
  const [pressedWithCopyrightTerms, setPressedWithCopyrightTerms] = useState(false);

  const send = (agreed: boolean): void => {
    // A reload has put the copyright terms on the page since the press: agreeing to the terms of
    // service did not accept them, so the writer presses again.
    if (rejoining) {
      return;
    }
    if (agreed && needsCopyrightTerms && !pressedWithCopyrightTerms) {
      setRefusedForCopyrightTerms(true);
      return;
    }

    setPressedWithCopyrightTerms(needsCopyrightTerms);

    setRejoining(true);
    setError(null);
    setRefusedForCopyrightTerms(false);
    void (async () => {
      const { version } = currentVersion(COPYRIGHT_TERMS_ID);
      const result = await rejoinStory(
        storyId,
        needsCopyrightTerms ? { copyrightTermsVersion: version } : {},
      );
      setRejoining(false);
      const outcome = joinOutcome(result);
      if (outcome.type !== "failed") {
        setRejoined(outcome.type === "joined");
        onRejoined();
        return;
      }

      if (lacksLegalDocumentAcceptance(outcome.failure)) {
        // The page reloads, to ask for the copyright terms if it did not.
        if (!needsCopyrightTerms) {
          onRejoined();
        }
        if (!agreed) {
          onTermsMissing();
          return;
        }
        if (needsCopyrightTerms) {
          onTermsRefusedAgain();
        } else {
          setRefusedForCopyrightTerms(true);
        }
        return;
      }

      if (isSuspensionRefusal(outcome.failure)) {
        updateThen(() => {
          setSuspended(true);
        }, onSuspended);
        onRejoined();
        return;
      }
      setFull(!outcome.canRetry);
      setError(describeFailure(outcome.failure, FAILURE_MESSAGES));
    })();
  };

  return {
    rejoin: () => {
      send(false);
    },
    rejoinAgreed: () => {
      send(true);
    },
    rejoining,
    rejoined,
    error,
    full,
    suspended,
    copyrightTermsAppeared: needsCopyrightTerms && refusedForCopyrightTerms,
  };
}

const FAILURE_MESSAGES = {
  story_full: `This story is full (${MAX_PARTICIPANTS.toString()} writers), so you can’t rejoin it.`,
  stale_turn: "The story just changed. Try again.",
};
