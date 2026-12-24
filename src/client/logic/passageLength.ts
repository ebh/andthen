import { MAX_PASSAGE_LENGTH } from "../../shared/validation";

export interface PassageLengthView {
  /** How much of the limit is used, from 0 to 100. It stops at 100 past the limit. */
  percent: number;
  over: boolean;
  /** What the length line says: "268 left", or "12 over" once the passage is past the limit. */
  label: string;
}

const NEAR_LIMIT = 60;
const LAST_WARNING = 20;

/** What the length line shows for a passage of `length` graphemes. */
export function passageLengthView(length: number): PassageLengthView {
  const over = length > MAX_PASSAGE_LENGTH;
  const left = MAX_PASSAGE_LENGTH - length;

  return {
    percent: Math.min(100, (length / MAX_PASSAGE_LENGTH) * 100),
    over,
    label: over ? `${(-left).toString()} over` : `${left.toString()} left`,
  };
}

/**
 * What stands beside a field a passage is written in: nothing until the limit is near. `wordy` spells
 * the unit out, where there is room.
 */
export function lengthLabel(length: number, wordy: boolean): string {
  if (MAX_PASSAGE_LENGTH - length > NEAR_LIMIT) {
    return "";
  }

  const { over, label } = passageLengthView(length);

  return wordy && over ? label.replace("over", "characters over") : label;
}

export function lengthAnnouncement(before: number, after: number): string | null {
  const left = MAX_PASSAGE_LENGTH - after;
  const leftBefore = MAX_PASSAGE_LENGTH - before;
  if (left < 0) {
    return leftBefore >= 0 ? `Over the limit by ${(-left).toString()}.` : null;
  }
  if (leftBefore < 0) {
    return "Back under the limit.";
  }

  return left <= LAST_WARNING && leftBefore > LAST_WARNING
    ? `${left.toString()} characters left.`
    : null;
}
