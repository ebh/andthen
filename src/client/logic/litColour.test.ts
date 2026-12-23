import { describe, expect, it } from "vitest";

import { litColour } from "./litColour";

describe("litColour", () => {
  it("scales how strong the colour is and leaves the colour alone", () => {
    expect(litColour("rgba(31, 92, 77, 0.2)", 0.5)).toBe("rgba(31, 92, 77, 0.100)");
    expect(litColour("rgba(31,92,77,0.2)", 0)).toBe("rgba(31, 92, 77, 0.000)");
  });
});
