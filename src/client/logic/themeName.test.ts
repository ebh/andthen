import { describe, expect, it } from "vitest";

import { themeNameFor } from "./themeName";

describe("themeNameFor", () => {
  it("is dark only when the device asks for dark", () => {
    expect(themeNameFor("dark")).toBe("dark");
    expect(themeNameFor("light")).toBe("light");
    expect(themeNameFor(null)).toBe("light");
  });
});
