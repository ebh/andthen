import { useRef, useState } from "react";

import { validateDisplayName } from "../../shared/validation";
import type { ApiFailure } from "../api/api";
import {
  nameRefusal,
  nameStep,
  nameToSend,
  type NameProblem,
  type NameStep,
  type UserNameLoad,
} from "../logic/userName";
import { focusAtEnd } from "../platform/platformFocus";

/** The name question on a form: what the user has typed, what is wrong with it and what to send. */
export interface NameEntry {
  step: NameStep;
  /** The name the user already has. */
  known: string | null;
  typed: string;
  type: (text: string) => void;
  /** What the field says is wrong, or null, also when there is no field. */
  problem: NameProblem | null;
  /** Whether the form can be sent as far as the name goes. */
  ready: boolean;
  attachField: (field: unknown) => void;
  focusChanged: (isFocused: boolean) => void;
  /** How often the field has taken focus, which says whether the user has gone to it since. */
  timesFocused: () => number;
  focus: () => void;
  /** What to send, or null once the user has been taken to the name to fix it. */
  forRequest: () => { displayName?: string } | null;
  /**
   * Shows a refusal that is about the name beside the field. False when the form must say it too: it is
   * about something else, or it checks the name again, which can take the field away.
   */
  refused: (failure: ApiFailure) => boolean;
  /** Checks again whether the user has a name. */
  reload: () => void;
}

const NO_NAME: NameProblem = { message: "Enter a name.", offersSignIn: false };

export function useNameEntry(
  { load, reload }: { load: UserNameLoad; reload: () => void },
  isSignedIn: boolean,
): NameEntry {
  const [typed, setTyped] = useState("");
  const [asksForName, setAsksForName] = useState(false);
  const [refusedWith, setRefusedWith] = useState<ApiFailure | null>(null);
  const field = useRef<unknown>(null);
  const hasFocus = useRef(false);
  const focusCount = useRef(0);
  const step = nameStep(load);
  // Worked out anew, because someone can sign in and come back to the same form.
  const refusal = refusedWith === null ? null : nameRefusal(refusedWith, isSignedIn);
  const wrong = asksForName ? NO_NAME : (refusal?.problem ?? null);
  const problem = step === "ask" ? wrong : null;

  const forgetProblem = (): void => {
    setAsksForName(false);
    setRefusedWith(null);
  };

  const focus = (): void => {
    focusAtEnd(field.current);
  };

  return {
    step,
    known: load.type === "loaded" ? load.displayName : null,
    typed,
    type(text) {
      setTyped(text);
      forgetProblem();
    },
    problem,
    ready: step === "known" || (step === "ask" && validateDisplayName(typed).ok),
    attachField(node) {
      field.current = node;
    },
    focusChanged(isFocused) {
      hasFocus.current = isFocused;
      if (isFocused) {
        focusCount.current += 1;
      }
    },
    timesFocused: () => focusCount.current,
    focus,
    forRequest() {
      const toSend = nameToSend(load, typed);
      if (toSend.ok) {
        forgetProblem();

        return toSend.request;
      }

      // Someone who has not reached the field yet is taken there first. A name that is too long
      // already says so under the field.
      if (toSend.problem === "empty" && hasFocus.current) {
        setAsksForName(true);
      }
      focus();

      return null;
    },
    refused(failure) {
      const about = nameRefusal(failure, isSignedIn);
      if (about === null) {
        return false;
      }

      setRefusedWith(failure);
      if (about.isStale) {
        reload();
      } else {
        focus();
      }

      return !about.isStale;
    },
    reload,
  };
}
