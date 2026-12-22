import { describe, expect, it } from "vitest";

import { composerBelowScreen, showWriteButton } from "./writeButton";

const LONG = { columnHeight: 2000, composerHeight: 300 };

function position(y: number) {
  return { y, viewportHeight: 800 };
}

describe("composerBelowScreen", () => {
  it("is true while more than the composer's height of the page lies below the screen", () => {
    expect(composerBelowScreen(position(0), LONG)).toBe(true);
    expect(composerBelowScreen(position(899), LONG)).toBe(true);
  });

  it("is false once the top of the composer is on screen", () => {
    expect(composerBelowScreen(position(900), LONG)).toBe(false);
    expect(composerBelowScreen(position(1200), LONG)).toBe(false);
  });

  it("is false before the page has been measured", () => {
    expect(composerBelowScreen({ y: 0, viewportHeight: 0 }, LONG)).toBe(false);
  });

  it("is false when the whole page fits the screen", () => {
    expect(composerBelowScreen(position(0), { ...LONG, columnHeight: 600 })).toBe(false);
  });

  // The position and the composer's height are an iPhone 17 Pro's. The page starts at minus the
  // header's height, so 116 points of the 840 it is stretched to lie below the screen, more than
  // the composer's 96. The column is any height that ends above the bottom of the screen.
  it("is false for a short story that iOS starts under the header", () => {
    expect(
      composerBelowScreen(
        { y: -116, viewportHeight: 840 },
        { columnHeight: 500, composerHeight: 96 },
      ),
    ).toBe(false);
  });
});

describe("showWriteButton", () => {
  const phone = { wide: false, composerBelowScreen: true, draft: "" };

  it("shows on a phone with nothing written and the composer below the screen", () => {
    expect(showWriteButton(phone)).toBe(true);
    expect(showWriteButton({ ...phone, draft: "  \n " })).toBe(true);
  });

  it("steps aside for a draft, a visible composer and a wide screen", () => {
    expect(showWriteButton({ ...phone, draft: "Hello" })).toBe(false);
    expect(showWriteButton({ ...phone, composerBelowScreen: false })).toBe(false);
    expect(showWriteButton({ ...phone, wide: true })).toBe(false);
  });
});
