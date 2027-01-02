import { TURN_WINDOW_MS } from "../../shared/validation";
import type { PushMessage } from "./push";
import type { Notice } from "./storyEventNotifications";

export interface StoryNotificationInput {
  storyId: string;
  notice: Notice;
  /**
   * The words to quote, in full: the passage the notice is about, or else the story's opening. Null
   * when the notification must not quote them.
   */
  quote: string | null;
  /** The app's origin, such as `https://app.andthen.page`, so the tap opens the story. */
  origin: string;
  now: number;
  /** When the holder's turn expires, in epoch milliseconds, or null while nobody holds it. */
  turnEndsAt: number | null;
}

/** A push service may drop a message with a shorter life before it reaches a sleeping phone. */
export const MIN_PUSH_TTL_SECONDS = 60;

/** The longest quote in a notification, in characters as a reader counts them. */
export const MAX_EXCERPT_LENGTH = 60;

/**
 * The longest quote in UTF-8 bytes. One character can carry any number of accents, and a push
 * service refuses a message of more than about 4 KB.
 */
export const MAX_EXCERPT_BYTES = 1000;

/** The longest name in UTF-8 bytes. A notification can hold four of them as well as a quote. */
export const MAX_NAME_BYTES = 300;

// Same granularity as validation.ts: one user-perceived character, so an emoji counts as 1.
const graphemes = new Intl.Segmenter("en");

const utf8 = new TextEncoder();
const byteLength = (text: string) => utf8.encode(text).length;

/** Writers further away than this are told a number of turns, not who writes before them. */
const MAX_TURNS_NAMED = 3;

/**
 * The message for a story. It stays useful until the turn expires, so it lives that long at the
 * push service. The story's messages share a topic, so the newest replaces the last.
 */
export function storyNotification(input: StoryNotificationInput): PushMessage {
  const { storyId, notice, quote, origin, now, turnEndsAt } = input;
  const topic = `turn-${storyId}`;
  const lifetimeMs = turnEndsAt === null ? TURN_WINDOW_MS : turnEndsAt - now;

  return {
    storyId,
    data: {
      web_push: 8030,
      notification: {
        ...words(notice, quote === null ? null : excerpt(quote)),
        navigate: `${origin}/${storyId}`,
        tag: topic,
      },
    },
    topic,
    ttlSeconds: Math.max(MIN_PUSH_TTL_SECONDS, Math.ceil(lifetimeMs / 1000)),
  };
}

function words(notice: Notice, quoted: string | null): { title: string; body: string } {
  if (notice.kind === "canStart") {
    return { title: "Your turn", body: "You can start now." };
  }
  if (notice.kind === "joined") {
    return { title: `${shortName(notice.name)} joined`, body: quoted ?? "" };
  }
  if (notice.kind === "passage") {
    const sentences = [
      quoted === null ? null : inQuoteMarks(quoted),
      `It’s ${shortName(notice.holderName)}’s turn.`,
      placeWords(notice.between, notice.isPlaceCertain),
    ];

    return {
      title: `${shortName(notice.authorName)} wrote`,
      body: sentences.filter((sentence) => sentence !== null).join(" "),
    };
  }

  return { title: "Your turn", body: quoted ?? "" };
}

const shortName = (name: string) => excerpt(name, MAX_NAME_BYTES);

// Speech inside the quote takes single marks.
function inQuoteMarks(text: string): string {
  return `“${text.replaceAll("“", "‘").replaceAll("”", "’")}”`;
}

// The reader's place, after "It’s Ada’s turn.".
function placeWords(between: readonly string[], isPlaceCertain: boolean): string {
  if (between.length === 0) {
    return isPlaceCertain ? "You’re next." : "You’re next, unless someone joins first.";
  }
  const turnsAway = between.length + 1;
  if (turnsAway > MAX_TURNS_NAMED) {
    return `Yours is ${String(turnsAway)} turns away.`;
  }

  return `Then ${between.map((name) => `${shortName(name)}’s, then `).join("")}yours.`;
}

/**
 * The start of a text, at most MAX_EXCERPT_LENGTH characters and `maxBytes` bytes, cut at a word
 * and ended with an ellipsis when it is shortened. Runs of whitespace, newlines included,
 * become one space.
 */
export function excerpt(text: string, maxBytes = MAX_EXCERPT_BYTES): string {
  const flat = text.trim().replaceAll(/\s+/g, " ");
  const characters = Array.from(graphemes.segment(flat), ({ segment }) => segment);
  if (characters.length <= MAX_EXCERPT_LENGTH && byteLength(flat) <= maxBytes) {
    return flat;
  }

  const kept = charactersThatFit(characters, maxBytes);
  const head = characters.slice(0, kept).join("");
  const endsAtWordBoundary = characters[kept] === " ";
  const lastSpace = head.lastIndexOf(" ");
  const cut = endsAtWordBoundary || lastSpace <= 0 ? head : head.slice(0, lastSpace);

  return `${cut.trimEnd()}…`;
}

// How many characters from the start fit under both limits, with room for the ellipsis.
function charactersThatFit(characters: readonly string[], maxBytes: number): number {
  let bytesLeft = maxBytes - byteLength("…");
  const firstOver = characters.slice(0, MAX_EXCERPT_LENGTH).findIndex((character) => {
    bytesLeft -= byteLength(character);
    return bytesLeft < 0;
  });

  return firstOver === -1 ? Math.min(characters.length, MAX_EXCERPT_LENGTH) : firstOver;
}
