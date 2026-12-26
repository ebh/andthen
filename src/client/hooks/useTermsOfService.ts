import { useNavigation } from "expo-router";
import { useState } from "react";

import { acceptTermsOfService } from "../api/api";
import { agreeFailure } from "../logic/termsOfService";
import { updateThen } from "../platform/platformCommit";
import { focusById } from "../platform/platformFocus";

export interface TermsOfServiceRequest {
  /** Whether the terms page stands over the page that asked. */
  asking: boolean;
  agreeing: boolean;
  error: string | null;
  /** This build can't get the write through, so the page offers a newer one in place of its button. */
  outdated: boolean;
  /** Shows the terms page, after a write was refused for them. */
  ask: () => void;
  /**
   * Records the acceptance, closes the page and then calls `resend`. Leaving the page first, by any
   * way, gives up the write.
   */
  agree: (resend: () => void) => void;
  /** Says that the write was refused again after the acceptance. */
  refusedAgain: () => void;
  /** Closes the page with nothing sent. */
  back: () => void;
}

/** `buttonId` names the button whose press is refused, which gets focus when the page closes. */
export function useTermsOfService(buttonId: string): TermsOfServiceRequest {
  const navigation = useNavigation();
  const [visit, setVisit] = useState<symbol | null>(null);
  const [agreeing, setAgreeing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  // An answer that comes after the reader has turned back or gone sends nothing.
  const [givenUp] = useState(() => new Set<symbol>());

  const reset = (): void => {
    setVisit(null);
    setAgreeing(false);
    setError(null);
  };

  const close = (then: () => void): void => {
    updateThen(reset, () => {
      focusById(buttonId);
      then();
    });
  };

  return {
    asking: visit !== null,
    agreeing,
    error,
    outdated,
    ask: () => {
      setVisit(Symbol());
    },
    agree: (resend) => {
      if (visit === null || agreeing) {
        return;
      }

      setAgreeing(true);
      setError(null);
      const stopWatching = navigation.addListener("blur", () => {
        givenUp.add(visit);
        reset();
      });
      void (async () => {
        const failure = agreeFailure(await acceptTermsOfService());
        stopWatching();
        if (givenUp.has(visit)) {
          return;
        }
        if (failure === null) {
          close(resend);
          return;
        }

        setAgreeing(false);
        if (failure.type === "outdated") {
          setOutdated(true);
        } else {
          setError(failure.message);
        }
      })();
    },
    refusedAgain: () => {
      setOutdated(true);
    },
    back: () => {
      if (visit !== null) {
        givenUp.add(visit);
        close(() => undefined);
      }
    },
  };
}
