import { describe, expect, it } from "vitest";

import { APPEARANCE_CHOICES, appearanceFrom } from "./appearance";

describe("appearanceFrom", () => {
  it("reads back every choice", () => {
    expect(APPEARANCE_CHOICES.map(({ value }) => appearanceFrom(value))).toEqual([
      "system",
      "light",
      "dark",
    ]);
  });

  // Pins that a device with nothing stored, or with something this version does not know, still opens.
  it("follows the system when nothing it knows is stored", () => {
    expect(appearanceFrom(null)).toBe("system");
    expect(appearanceFrom("sepia")).toBe("system");
  });
});
