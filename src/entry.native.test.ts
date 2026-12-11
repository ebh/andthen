import { Segmenter as PolyfillSegmenter } from "@formatjs/intl-segmenter";
import { describe, expect, it } from "vitest";

// The store apps count graphemes with the polyfill that entry.native.ts installs; the Worker counts
// them with V8's built-in Intl.Segmenter. If the two split text differently, a passage the app
// accepts could be refused by the Worker, or the reverse. This pins that they agree.
const SAMPLES: [name: string, text: string][] = [
  ["plain text", "And then the door opened."],
  ["a ZWJ family emoji", "👨‍👩‍👧‍👦"],
  ["a flag", "🇦🇺"],
  ["a skin-tone emoji", "👋🏽"],
  ["a keycap", "1️⃣"],
  ["a decomposed accent", "é"],
  ["Hangul jamo", "한국어"],
  ["Devanagari", "नमस्ते"],
  ["Thai", "สวัสดี"],
  ["CRLF", "one\r\ntwo"],
  ["mixed", "Hi 👋🏽 — café 🇦🇺 नमस्ते!"],
];

describe("Intl.Segmenter polyfill for the store apps", () => {
  it.each(SAMPLES)("splits %s into the same graphemes as the Worker", (_name, text) => {
    const polyfill = Array.from(
      new PolyfillSegmenter("en").segment(text),
      ({ segment }) => segment,
    );
    const builtIn = Array.from(new Intl.Segmenter("en").segment(text), ({ segment }) => segment);

    expect(polyfill).toEqual(builtIn);
  });
});
