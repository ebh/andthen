import { describe, expect, it } from "vitest";

import { passageLengthView } from "./passageLength";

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
