import { useRef, useState } from "react";

import type { UseDisplayNameIn } from "../../shared/api";
import { validateDisplayName } from "../../shared/validation";
import type { ApiFailure } from "../api/api";
import {
  nameRefusal,
  nameStep,
  nameToSend,
  setsDefaultName,
  type NameChoices,
  type NameProblem,
  type NameRequest,
  type NameStep,
  type UserNameLoad,
} from "../logic/userName";
import { updateThen } from "../platform/platformCommit";
import { focusAtEnd } from "../platform/platformFocus";
import { keeperForDefaultName } from "../services/ownName";

/** The name question on a form: what the user has typed, what is wrong with it and what to send. */
export interface NameEntry {
  step: NameStep;
  /** The name the user already has, filled in here. */
  known: string | null;
  /** Whether a name that was filled in can't be used here, so that the field asks for another. */
  isChanging: boolean;
  /** Where a name that is being changed goes. */
  choices: NameChoices<UseDisplayNameIn>;
  useDisplayNameIn: UseDisplayNameIn;
  chooseUse: (choice: UseDisplayNameIn) => void;
  /** What the field holds: what was typed, or the name it was filled in with. */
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
  forRequest: () => NameRequest | null;
  /**
   * Shows a refusal that is about the name beside the field, which then asks for another. False
   * when it is about something else, which the form must say.
   */
  refused: (failure: ApiFailure) => boolean;
  /** Notes what a request that worked did to the name filled in next time. */
  accepted: (request: NameRequest) => void;
  /** Checks again whether the user has a name. */
  reload: () => void;
}

interface NameEntryOptions {
  isSignedIn: boolean;
  choices: NameChoices<UseDisplayNameIn>;
  /** Who writes in the story being joined, as they spell their names. */
  writerNames?: readonly string[] | undefined;
  /** Why the name was refused, where that came while the page was closed. */
  refusedEarlier?: ApiFailure | null;
}

const NO_NAME: NameProblem = { message: "Enter a name.", offersSignIn: false };

export function useNameEntry(
  { load, reload }: { load: UserNameLoad; reload: () => void },
  { isSignedIn, choices, writerNames, refusedEarlier = null }: NameEntryOptions,
): NameEntry {
  const [text, setText] = useState<string | null>(null);
  const [asksForName, setAsksForName] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: ApiFailure; tried: string } | null>(null);
  const [wasRefused, setWasRefused] = useState(false);
  const [useDisplayNameIn, setUseDisplayNameIn] = useState(choices[0].value);
  // Whether the last load found no name. It holds while the name is loaded again.
  const [hadNoName, setHadNoName] = useState(false);
  const [outlivedRefusal, setOutlivedRefusal] = useState<ApiFailure | null>(null);
  const field = useRef<unknown>(null);
  // A refusal arrives after a wait, and a store app shows the field it brings some time after that, so
  // the field takes focus as it appears.
  const focusesWhenShown = useRef(false);
  const hasFocus = useRef(false);
  const focusCount = useRef(0);
  const keepSentName = useRef<((displayName: string) => void) | null>(null);
  const step = nameStep(load);
  const known = load.type === "loaded" ? load.displayName : null;
  const typed = text ?? known ?? "";

  // A name that has since arrived, as a sign-in brings one, is not the name that was refused.
  if (load.type === "loaded" && hadNoName !== (known === null)) {
    setHadNoName(known === null);
    if (known !== null) {
      setText(null);
      setAsksForName(false);
      setRefusal(null);
      setWasRefused(false);
      setOutlivedRefusal(refusedEarlier);
    }
  }

  // Worked out anew, because someone can sign in and come back to the same form.
  const problemWith = (failure: ApiFailure, tried: string): NameProblem | null =>
    nameRefusal(failure, {
      tried,
      isKnown: known !== null,
      isSignedIn,
      ...(writerNames !== undefined && { writerNames }),
    });
  const earlier =
    refusedEarlier === null || refusedEarlier === outlivedRefusal
      ? null
      : problemWith(refusedEarlier, typed);
  if (earlier !== null && !wasRefused) {
    setWasRefused(true);
  }

  const isChanging = step === "known" && wasRefused;
  const asks = step === "ask" || isChanging;
  const refused = refusal === null ? earlier : problemWith(refusal.failure, refusal.tried);
  const problem = asks ? (asksForName ? NO_NAME : refused) : null;

  const forgetProblem = (): void => {
    setAsksForName(false);
    setRefusal(null);
  };

  const focus = (): void => {
    focusAtEnd(field.current);
  };

  return {
    step,
    known,
    isChanging,
    choices,
    useDisplayNameIn,
    chooseUse: setUseDisplayNameIn,
    typed,
    type(next) {
      setText(next);
      forgetProblem();
    },
    problem,
    ready: asks ? validateDisplayName(typed).ok : step === "known",
    attachField(node) {
      field.current = node;
      if (node !== null && focusesWhenShown.current) {
        focusesWhenShown.current = false;
        focus();
      }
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
      const toSend = nameToSend(known, asks ? { typed, useDisplayNameIn } : null);
      if (toSend.ok) {
        forgetProblem();
        keepSentName.current = keeperForDefaultName();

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
      const tried = asks ? typed.trim() : (known ?? "");
      if (problemWith(failure, tried) === null) {
        return false;
      }

      const show = (): void => {
        setRefusal({ failure, tried });
        setWasRefused(true);
      };
      if (asks) {
        updateThen(show, focus);
      } else {
        // A name that was filled in had no field until now, and it starts with that name.
        focusesWhenShown.current = true;
        setText(null);
        show();
      }

      return true;
    },
    accepted(request) {
      if (setsDefaultName(known, request)) {
        keepSentName.current?.(request.displayName);
      }
    },
    reload,
  };
}
