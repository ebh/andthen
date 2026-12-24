import { MAX_PARTICIPANTS } from "../../shared/validation";
import { isolated } from "./turnSummary";

/** The most writers a sentence names one by one. */
const NAMED_ONE_BY_ONE = 3;

/** Who is writing a story, for someone who has not joined it. */
export function writersLine(writerNames: readonly string[]): string {
  if (writerNames.length === 0) {
    return "Nobody is writing this story right now. Join to carry it on.";
  }

  const verb = writerNames.length === 1 ? "is" : "are";

  return `${listed(writerNames)} ${verb} writing this story. Join to add to it when it’s your turn.`;
}

export function isStoryFull(writerNames: readonly string[]): boolean {
  return writerNames.length >= MAX_PARTICIPANTS;
}

function listed(names: readonly string[]): string {
  const [first = "", second = "", third = ""] = names.map(isolated);
  if (names.length > NAMED_ONE_BY_ONE) {
    return `${first}, ${second} and ${(names.length - 2).toString()} others`;
  }
  if (names.length === NAMED_ONE_BY_ONE) {
    return `${first}, ${second} and ${third}`;
  }

  return names.length === 1 ? first : `${first} and ${second}`;
}
