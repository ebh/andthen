import { describe, expect, it } from "vitest";

import { storyLayout, wordmarkPlace, pageSides, topRoomFor, isDockCrowded } from "./storyLayout";

const at = (width: number, height: number, isWeb: boolean, textScale = 1) =>
  storyLayout({ width, height, isWeb, textScale });

describe("storyLayout", () => {
  it.each([
    ["iPhone", 390, 844, false, "phone"],
    ["iPhone on its side", 844, 390, false, "phone"],
    ["iPad upright", 834, 1194, false, "pad"],
    ["iPad on its side", 1194, 834, false, "pad"],
    ["phone browser", 375, 667, true, "phone"],
    ["narrow browser window", 800, 800, true, "pad"],
    ["smallest window that is a tablet's", 768, 500, true, "pad"],
    ["window a pixel too short for a tablet", 768, 499, true, "phone"],
    ["last width before the left column", 959, 800, true, "pad"],
    ["desktop", 960, 800, true, "desk"],
    ["short desktop window", 1280, 480, true, "desk"],
  ] as const)("lays out an %s", (_name, width, height, isWeb, kind) => {
    expect(at(width, height, isWeb).kind).toBe(kind);
  });

  it("keeps the page centred past its widest", () => {
    expect(at(1400, 900, true).sideRoom).toBe(0);
    expect(at(1920, 900, true).sideRoom).toBe(260);
  });

  it.each([
    [1600, "beside"],
    [1599, "instead"],
    [1272, "instead"],
    [1271, "over"],
  ] as const)("puts the panel at %i px %s the names", (width, panel) => {
    expect(at(width, 900, true).panel).toBe(panel);
  });

  it.each([
    [390, "full"],
    [389, "tight"],
    [375, "tight"],
    [374, "least"],
  ] as const)("gives the writing bar of a %i px screen %s room", (width, barRoom) => {
    expect(at(width, 800, true).barRoom).toBe(barRoom);
  });

  it("knows large text and a narrow phone", () => {
    expect(at(390, 844, false, 1.2).largeText).toBe(false);
    expect(at(390, 844, false, 1.25).largeText).toBe(true);
    expect(at(375, 667, false).narrowPhone).toBe(true);
    expect(at(667, 375, false).narrowPhone).toBe(true);
    expect(at(390, 844, false).narrowPhone).toBe(false);
    expect(at(375, 667, true).narrowPhone).toBe(false);
  });
});

describe("wordmarkPlace", () => {
  it.each([
    ["at the top of the rail on a desktop", 1440, 800, { left: 56, top: 30 }],
    ["further in, with the rail, on a wide desktop", 1728, 1000, { left: 200, top: 30 }],
    ["in the bar of a narrow browser window", 900, 800, { left: 20, top: 8 }],
    ["in the bar of a phone browser", 375, 667, { left: 20, top: 8 }],
  ])("is %s", (_name, width, height, place) => {
    expect(wordmarkPlace(at(width, height, true))).toEqual(place);
  });
});

describe("the room around a page's text", () => {
  // The rail stands at the left of a desk, further in on a window wider than the page.
  it.each([
    ["a desktop", 1440, { left: 312, right: 40 }],
    ["a wide desktop", 1728, { left: 456, right: 184 }],
    ["a narrow window", 900, { left: 20, right: 20 }],
  ])("clears the rail on %s", (_name, width, sides) => {
    expect(pageSides(at(width, 900, true))).toEqual(sides);
  });

  it("clears the bar, and on a desk, which has none, leaves a set height", () => {
    expect(topRoomFor(at(375, 667, true), 64)).toBe(64);
    expect(topRoomFor(at(1440, 900, true), 64)).toBe(40);
  });
});

describe("isDockCrowded", () => {
  // Pins when the words above a docked button move into the page, so that the field stays in view.
  it.each<[string, number, number, boolean, boolean]>([
    ["a tall screen", 800, 1, false, false],
    ["a short screen that still has room", 400, 1, false, false],
    ["a screen with no room left", 399, 1, false, true],
    ["a long error on a screen with room for it", 460, 1, true, false],
    ["a long error on a screen without", 459, 1, true, true],
    ["large text", 800, 1.25, false, true],
  ])("answers for %s", (_screen, roomHeight, textScale, hasLongError, crowded) => {
    const layout = storyLayout({ isWeb: true, width: 375, height: 800, textScale });

    expect(isDockCrowded(layout, roomHeight, hasLongError)).toBe(crowded);
  });
});
