import { describe, expect, it } from "vitest";

import { keyScroll } from "./keyScroll";

const position = { y: 500, viewportHeight: 800, contentHeight: 3000 };

describe("keyScroll", () => {
  it.each([
    { key: "PageUp", by: -728 },
    { key: "PageDown", by: 728 },
    { key: "Home", by: -500 },
    { key: "End", by: 1700 },
    { key: " ", by: null },
    { key: "a", by: null },
  ])("moves the page $by for '$key'", ({ key, by }) => {
    expect(keyScroll(key, position)).toBe(by);
  });

  it("still moves half of a screen too short to keep the overlap", () => {
    expect(keyScroll("PageDown", { ...position, viewportHeight: 100 })).toBe(50);
  });
});
