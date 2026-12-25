import { MAX_PASSAGE_LENGTH } from "../../shared/validation";
import type { ApiFailure } from "../api/api";
import { describeFailure, refusedTextField } from "./messages";
import { lengthLabel } from "./passageLength";
import type { NameStep } from "./userName";

export interface NewStoryForm {
  /** The opening's length in graphemes, without the space around it. */
  length: number;
  nameStep: NameStep;
  nameReady: boolean;
  /** Whether the page has asked for a name yet. It waits until there is an opening to put it to. */
  nameAsked: boolean;
}

/** What is known of a story sent earlier, which the page has stopped waiting for. */
export type EarlierStart = "unanswered" | "started" | null;

/** What a press of the page's button does. */
export type NewStoryPress = "too-long" | "write" | "ask-name" | "wait" | "retry-name" | "send";

export function newStoryPress({ length, nameStep, nameAsked }: NewStoryForm): NewStoryPress {
  if (length > MAX_PASSAGE_LENGTH) {
    return "too-long";
  }
  if (length === 0) {
    return "write";
  }
  if (nameStep === "failed") {
    return "retry-name";
  }
  if (nameStep !== "known" && !nameAsked) {
    return "ask-name";
  }

  return nameStep === "loading" ? "wait" : "send";
}

/** What the button says, and whether it looks ready. */
export function newStoryButton(form: NewStoryForm): { label: string; ready: boolean } {
  const { length, nameStep, nameReady, nameAsked } = form;
  const written = length > 0 && length <= MAX_PASSAGE_LENGTH;
  const asksName = written && !nameAsked && (nameStep === "ask" || nameStep === "failed");

  return {
    label: asksName ? "Add your name" : "Agree and start",
    ready: asksName || (written && nameReady),
  };
}

/** What stands beside the button: how much room is left, or what is missing. */
export function newStoryNote(
  { length, nameStep, nameAsked }: NewStoryForm,
  wordy: boolean,
): string {
  return length === 0 && nameAsked && nameStep !== "known"
    ? "Write the opening first"
    : lengthLabel(length, wordy);
}

/** What is said under the opening when the last try was refused for it, or null. */
export function openingRefusal(failure: ApiFailure | null, earlier: EarlierStart): string | null {
  if (refusedTextField(failure) !== "opening") {
    return null;
  }

  const refused =
    "Couldn’t start the story. Part of the opening breaks the rules. Change it and try again.";

  return earlier === "unanswered"
    ? `${refused} An earlier try may have worked, so check your stories first.`
    : refused;
}

/**
 * What is wrong with the last try to start a story, or null. Never says that one with no answer
 * failed. A refused text is told beside its own field, so it is not told here.
 */
export function startProblem(failure: ApiFailure | null, earlier: EarlierStart): string | null {
  if (refusedTextField(failure) !== undefined) {
    return null;
  }
  if (earlier !== "unanswered") {
    return failure === null ? null : describeFailure(failure);
  }

  return failure === null
    ? "No answer from the server yet. Check your stories before you try again."
    : `${describeFailure(failure)} An earlier try may have started the story, so check your stories first.`;
}
