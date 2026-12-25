import {
  MAX_DISPLAY_NAME_LENGTH,
  displayNameLength,
  validateDisplayName,
  type ValidationFailure,
} from "../../shared/validation";
import type { ApiFailure } from "../api/api";

export type UserNameLoad =
  | { type: "loading" }
  /** `displayName` is null until the user has chosen a name. */
  | { type: "loaded"; displayName: string | null }
  | { type: "failed"; failure: ApiFailure };

export interface NameProblem {
  message: string;
  /** Whether the name may be the user's own, on an account they have not signed in to here. */
  offersSignIn: boolean;
}

/** What a form does about the name field: wait, ask for a name, already have one, or couldn't find out. */
export type NameStep = "loading" | "ask" | "known" | "failed";

export function nameStep(load: UserNameLoad): NameStep {
  if (load.type !== "loaded") {
    return load.type;
  }

  return load.displayName === null ? "ask" : "known";
}

/**
 * What a create or join says when it is refused over the name, or null when the name is not why.
 *
 * `isStale` means the form's view of the user's name was out of date, so it loads the name again and
 * the field comes back or goes away. The Worker answers `bad_request` to a name sent by a user who has
 * one, and `invalid_display_name` to a user with no name who sent none; the form checks a typed name
 * itself before sending.
 */
export function nameRefusal(
  failure: ApiFailure,
  isSignedIn: boolean,
): { problem: NameProblem; isStale: boolean } | null {
  if (failure.type !== "rejected") {
    return null;
  }
  if (failure.code === "name_taken") {
    const message = isSignedIn
      ? "That name is taken. Pick another."
      : "That name is taken. Pick another, or sign in if it’s yours.";

    return { problem: { message, offersSignIn: !isSignedIn }, isStale: false };
  }
  if (failure.code === "text_not_allowed" && failure.field === "displayName") {
    const message = "That name breaks the rules. Pick another.";

    return { problem: { message, offersSignIn: false }, isStale: false };
  }
  if (failure.code === "bad_request" || failure.code === "invalid_display_name") {
    return {
      problem: { message: "Check your name and try again.", offersSignIn: false },
      isStale: true,
    };
  }

  return null;
}

/** The line under a name field: what the name is for, or how far over the limit it is. */
export function nameHint(typed: string): { text: string; isOver: boolean } {
  const over = displayNameLength(typed) - MAX_DISPLAY_NAME_LENGTH;
  if (over > 0) {
    const limit = MAX_DISPLAY_NAME_LENGTH.toString();

    return {
      text: `${over.toString()} over. Names can be at most ${limit} characters.`,
      isOver: true,
    };
  }

  return {
    text: "Others see it next to your passages. It’s the same in every story, and you can’t change it later.",
    isOver: false,
  };
}

export type NameToSend =
  | { ok: true; request: { displayName?: string } }
  | { ok: false; problem: ValidationFailure };

/**
 * What a create or join request carries for the name. The Worker refuses a name from a user who
 * already has one, so a known name sends none. Call it only once the step is `ask` or `known`.
 */
export function nameToSend(load: UserNameLoad, typed: string): NameToSend {
  if (nameStep(load) !== "ask") {
    return { ok: true, request: {} };
  }

  const checked = validateDisplayName(typed);

  return checked.ok
    ? { ok: true, request: { displayName: checked.value } }
    : { ok: false, problem: checked.reason };
}
