import type { PlainErrorCode } from "../../shared/api";
import { TERMS_CHANGED } from "../platform/platformTermsChanged";
import { SUSPENDED_MESSAGE } from "./support";
import type { ApiFailure } from "../api/api";

/** Messages for specific error codes in one place; anything not listed gets a generic one. */
export type MessagesByCode = { [code in PlainErrorCode]?: string };

/** The text of a create or a join that the content filter refused, where that is the failure. */
export function refusedTextField(
  failure: ApiFailure | null,
): "opening" | "displayName" | undefined {
  const field = failure?.type === "rejected" ? failure.field : undefined;

  // A passage is refused where it is written, which goes by the code.
  return field === "passage" ? undefined : field;
}

/** Whether a write was refused because the user is suspended, which no retry gets past. */
export function isSuspensionRefusal(failure: ApiFailure | null): boolean {
  return failure?.type === "rejected" && failure.code === "user_suspended";
}

/**
 * Plain-language text for a failed call. `byCode` holds the wording for codes this screen expects, and
 * `otherwise` says what failed when nothing more is known.
 */
export function describeFailure(
  failure: ApiFailure,
  byCode: MessagesByCode = {},
  otherwise = GENERIC_MESSAGE,
): string {
  if (failure.type === "network") {
    return "Can’t reach the server. Check your connection and try again.";
  }
  if (failure.type === "rejected") {
    return byCode[failure.code] ?? MESSAGES[failure.code] ?? otherwise;
  }
  if (failure.type === "client_outdated") {
    return "This version of the app is out of date. Reload the page to update.";
  }

  return otherwise;
}

const MESSAGES: MessagesByCode = {
  invalid_session_token: "Couldn’t check that you’re signed in. Try again.",
  // Shown only where the terms page has already been through, so this build cannot accept them.
  legal_document_acceptance_missing: TERMS_CHANGED,
  user_suspended: SUSPENDED_MESSAGE,
};

const GENERIC_MESSAGE = "That didn’t work. Try again.";
