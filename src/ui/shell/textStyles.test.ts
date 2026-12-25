import { afterEach, describe, expect, it, vi } from "vitest";

import {
  landingHeadlineStyle,
  pageTitleStyle,
  sectionTitleStyle,
  wordmarkStyle,
} from "./textStyles";

describe("the heading styles", () => {
  // ESLint allows the serif in textStyles.ts, so it can't tell when a title goes back to it.
  it("keep the story's font for the brand, and give the app's titles the interface font", () => {
    expect([wordmarkStyle, landingHeadlineStyle].map(({ fontFamily }) => fontFamily)).toEqual([
      "story",
      "story",
    ]);
    expect([pageTitleStyle, sectionTitleStyle].map(({ fontFamily }) => fontFamily)).toEqual([
      "body",
      "body",
    ]);
  });
});

describe("fixedTextSize", () => {
  afterEach(() => {
    vi.doUnmock("react-native");
    vi.resetModules();
  });

  // A browser warns of the prop, and without it a store app's fixed signs outgrow their buttons.
  it.each([
    ["web", {}],
    ["ios", { allowFontScaling: false }],
  ])("holds the size on %s in the way it understands", async (OS, props) => {
    vi.resetModules();
    vi.doMock("react-native", () => ({ Platform: { OS } }));

    const { fixedTextSize } = await import("./textStyles");

    expect(fixedTextSize).toEqual(props);
  });
});
