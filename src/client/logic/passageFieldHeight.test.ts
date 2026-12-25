import { describe, expect, it } from "vitest";

import { passageFieldLines, passageType, placeholderFontSize } from "./passageFieldHeight";

describe("placeholderFontSize", () => {
  it.each([true, false])("is smaller than the story it sits under (wide: %s)", (isWide) => {
    expect(placeholderFontSize(isWide)).toBeLessThan(passageType(isWide).fontSize);
  });

  it("grows with the story on a wide screen", () => {
    expect(placeholderFontSize(true)).toBeGreaterThan(placeholderFontSize(false));
  });
});

describe("passageFieldLines", () => {
  it("never goes below the minimum, even for an empty field", () => {
    expect(passageFieldLines("", 335, 20, 3)).toBe(3);
  });

  it("grows by a line for each line of text it wraps to, plus a spare", () => {
    // 335 / (20 * 0.55) = 30 characters a line.
    expect(passageFieldLines("x".repeat(30), 335, 20, 1)).toBe(2);
    expect(passageFieldLines("x".repeat(31), 335, 20, 1)).toBe(3);
    expect(passageFieldLines("x".repeat(280), 335, 20, 1)).toBe(11);
  });

  it("counts every line break as a line", () => {
    expect(passageFieldLines("a\n\nb", 335, 20, 1)).toBe(4);
  });

  it("copes with a field that has not been measured yet", () => {
    expect(passageFieldLines("hello", 0, 20, 1)).toBe(6);
  });
});
