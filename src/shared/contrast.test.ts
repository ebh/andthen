import { describe, expect, it } from "vitest";

import { contrastRatio } from "./contrast";

describe("contrastRatio", () => {
  it.each([
    ["black on white", "#000000", "#ffffff", 21],
    ["a colour on itself", "#7fc4a8", "#7fc4a8", 1],
    ["brand 300 on the dark page", "#7fc4a8", "#171a18", 8.66],
    ["white on brand 300", "#ffffff", "#7fc4a8", 2.03],
  ])("%s", (_name, first, second, expected) => {
    expect(contrastRatio(first, second)).toBeCloseTo(expected, 1);
  });

  it("gives the same ratio whichever colour is the foreground", () => {
    expect(contrastRatio("#1f5c4d", "#f6f1e7")).toBe(contrastRatio("#f6f1e7", "#1f5c4d"));
  });

  it("refuses a colour that is not #rrggbb", () => {
    expect(() => contrastRatio("rgba(0, 0, 0, 0.5)", "#ffffff")).toThrow("#rrggbb");
  });
});
