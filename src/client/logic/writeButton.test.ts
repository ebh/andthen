import { describe, expect, it } from "vitest";

import { composerBelowScreen, showWriteButton } from "./writeButton";

const COMPOSER_HEIGHT = 300;

function position(y: number) {
  return { y, viewportHeight: 800, contentHeight: 2000 };
}

describe("composerBelowScreen", () => {
  it("is true while more than the composer's height of the page lies below the screen", () => {
    expect(composerBelowScreen(position(0), COMPOSER_HEIGHT)).toBe(true);
    expect(composerBelowScreen(position(899), COMPOSER_HEIGHT)).toBe(true);
  });

  it("is false once the top of the composer is on screen", () => {
    expect(composerBelowScreen(position(900), COMPOSER_HEIGHT)).toBe(false);
    expect(composerBelowScreen(position(1200), COMPOSER_HEIGHT)).toBe(false);
  });

  it("is false before the page has been measured", () => {
    expect(
      composerBelowScreen({ y: 0, viewportHeight: 0, contentHeight: 2000 }, COMPOSER_HEIGHT),
    ).toBe(false);
  });

  it("is false when the whole page fits the screen", () => {
    expect(
      composerBelowScreen({ y: 0, viewportHeight: 800, contentHeight: 600 }, COMPOSER_HEIGHT),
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
