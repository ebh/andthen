import { MAX_PASSAGE_LENGTH } from "../../shared/validation";

export interface PassageLengthView {
  /** How much of the limit is used, from 0 to 100. It stops at 100 past the limit. */
  percent: number;
  over: boolean;
  /** What the length line says: "268 left", or "12 over" once the passage is past the limit. */
  label: string;
}

/** What the length line shows for a passage of `length` graphemes. */
export function passageLengthView(length: number): PassageLengthView {
  const over = length > MAX_PASSAGE_LENGTH;

  return {
    percent: Math.min(100, (length / MAX_PASSAGE_LENGTH) * 100),
    over,
    label: over
      ? `${(length - MAX_PASSAGE_LENGTH).toString()} over`
      : `${(MAX_PASSAGE_LENGTH - length).toString()} left`,
  };
}
