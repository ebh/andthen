import { describe, expect, it } from "vitest";

import { isSubmitChord } from "./submitChord";

describe("isSubmitChord", () => {
  it("accepts ⌘↵ and Ctrl+Enter", () => {
    expect(isSubmitChord({ key: "Enter", metaKey: true })).toBe(true);
    expect(isSubmitChord({ key: "Enter", ctrlKey: true })).toBe(true);
  });

  it("leaves a plain Enter, another key and a non-event alone", () => {
    expect(isSubmitChord({ key: "Enter" })).toBe(false);
    expect(isSubmitChord({ key: "a", metaKey: true })).toBe(false);
    expect(isSubmitChord(null)).toBe(false);
    expect(isSubmitChord("Enter")).toBe(false);
  });
});
