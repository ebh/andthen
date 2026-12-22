import { describe, expect, it } from "vitest";

import { caretInNewText } from "./caretInNewText";

describe("caretInNewText", () => {
  it.each([
    { title: "stays at the end", caret: 8, draft: "A much longer text.", now: 19 },
    { title: "keeps its distance from the end", caret: 3, draft: "A much longer text.", now: 14 },
    { title: "can land at the start", caret: 3, draft: "short", now: 0 },
    { title: "goes to the end of a text too short to hold it", caret: 0, draft: "No.", now: 3 },
  ])("$title", ({ caret, draft, now }) => {
    expect(caretInNewText({ draft: "The gull", caret }, draft)).toBe(now);
  });
});
