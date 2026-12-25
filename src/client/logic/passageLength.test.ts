import { describe, expect, it } from "vitest";

import { lengthAnnouncement, lengthLabel, passageLengthView } from "./passageLength";

describe("passageLengthView", () => {
  it("says how much is left, and fills the line as the passage grows", () => {
    expect(passageLengthView(0)).toEqual({ percent: 0, over: false, label: "280 left" });
    expect(passageLengthView(140)).toEqual({ percent: 50, over: false, label: "140 left" });
  });

  it("is full and not over at exactly the limit", () => {
    expect(passageLengthView(280)).toEqual({ percent: 100, over: false, label: "0 left" });
  });

  it("says how far over, and stops filling, past the limit", () => {
    expect(passageLengthView(292)).toEqual({ percent: 100, over: true, label: "12 over" });
  });
});

describe("lengthLabel", () => {
  it.each([
    [219, true, ""],
    [220, true, "60 left"],
    [220, false, "60 left"],
    [292, true, "12 characters over"],
    [292, false, "12 over"],
  ])("for %i, wordy %s: %j", (length, wordy, label) => {
    expect(lengthLabel(length, wordy)).toBe(label);
  });
});

describe("lengthAnnouncement", () => {
  it.each([
    [259, 260, "20 characters left."],
    [260, 261, null],
    [100, 200, null],
    [280, 281, "Over the limit by 1."],
    [281, 290, null],
    [281, 280, "Back under the limit."],
  ])("from %i to %i says %s", (before, after, said) => {
    expect(lengthAnnouncement(before, after)).toBe(said);
  });
});
