import type { StoryView } from "../../shared/api";
import { TURN_WINDOW_MS } from "../../shared/validation";
import { describeTimeLeft } from "./format";
import { turnHolder } from "./storyRules";

export interface TurnWriter {
  id: string;
  userId: string;
  displayName: string;
  initials: string;
  hasTurn: boolean;
  isMe: boolean;
  isNext: boolean;
}

export interface DepartedWriter {
  userId: string;
  displayName: string;
  initials: string;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const graphemes = new Intl.Segmenter("en");

/** "?" for a blank name. */
export function initialsOf(displayName: string): string {
  const words = displayName.split(/\s+/).filter((word) => word !== "");
  const first = words[0];
  const last = words.at(-1);
  if (first === undefined || last === undefined) {
    return "?";
  }

  const letters = words.length > 1 ? [first, last] : [first];

  return letters.map(firstLetter).join("");
}

/** The start of a name that is too long for its place, never cut inside a character. */
export function shortenedName(name: string, longest: number): string {
  const characters = [...graphemes.segment(name)].map(({ segment }) => segment);
  if (characters.length <= longest) {
    return name;
  }
  const start = characters.slice(0, Math.max(1, Math.floor(longest) - 1)).join("");

  return `${start.trimEnd()}…`;
}

export function turnWriters(view: StoryView): TurnWriter[] {
  const holderIndex = view.participants.findIndex(({ id }) => id === view.turn.holderId);
  const start = Math.max(holderIndex, 0);
  const fromHolder = [...view.participants.slice(start), ...view.participants.slice(0, start)];

  return fromHolder.map(({ id, userId, displayName }, index) => ({
    id,
    userId,
    displayName,
    initials: initialsOf(displayName),
    hasTurn: id === view.turn.holderId,
    isMe: id === view.me,
    isNext: holderIndex !== -1 && index === 1,
  }));
}

export function departedWriters(view: StoryView): DepartedWriter[] {
  const present = new Set(view.participants.map(({ userId }) => userId));
  const departed = new Map<string, DepartedWriter>();
  // Someone who deleted their data is not someone who left: nothing of theirs is here to know them by.
  for (const { authorId, authorName, authorDeleted } of view.passages) {
    if (!present.has(authorId) && authorDeleted !== true) {
      departed.set(authorId, {
        userId: authorId,
        displayName: authorName,
        initials: initialsOf(authorName),
      });
    }
  }

  return [...departed.values()];
}

export function whoIsNext(view: StoryView): string {
  const next = turnWriters(view).find(({ isNext }) => isNext);
  if (next === undefined) {
    return "";
  }

  return next.isMe ? "you’re next" : `then ${isolated(next.displayName)}`;
}

export function turnLine(view: StoryView): { now: string; mine: string } | null {
  const holder = turnHolder(view);
  const writers = turnWriters(view);
  const turnsAway = writers.findIndex(({ isMe }) => isMe);
  if (holder === null || turnsAway < 1) {
    return null;
  }

  const now = `It’s ${isolated(holder.displayName)}’s turn.`;
  if (turnsAway === 1) {
    return { now, mine: "You’re next." };
  }
  if (turnsAway === 2) {
    return { now, mine: `Then ${isolated(writers[1]?.displayName ?? "")}’s, then yours.` };
  }

  return { now, mine: `Yours is ${turnsAway.toString()} turns away.` };
}

export function shortTimeLeft(endsAt: number, now: number): string {
  const left = endsAt - now;
  if (left > 0 && left < MINUTE_MS) {
    return "<1m left";
  }
  const hours = Math.floor(left / HOUR_MS);

  return hours > 0 ? `${hours.toString()}h left` : describeTimeLeft(endsAt, now);
}

export function endsSoon(endsAt: number, now: number): boolean {
  return endsAt - now < HOUR_MS;
}

export function timeLeftPercent(endsAt: number, now: number): number {
  const fraction = (endsAt - now) / TURN_WINDOW_MS;

  return Math.round(Math.min(Math.max(fraction, 0), 1) * 100);
}

/**
 * A name to put inside a sentence. A right-to-left name is fenced off, so it does not turn the
 * words after it around.
 */
export function isolated(name: string): string {
  return /[\u0590-\u08FF]/.test(name) ? `\u2068${name}\u2069` : name;
}

function firstLetter(word: string): string {
  const [first] = graphemes.segment(word);

  return first?.segment.toUpperCase() ?? "";
}
